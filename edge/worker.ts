import { DurableObject } from "cloudflare:workers";

type Bindings = {
  ASSETS: Fetcher;
  REPLAYS: R2Bucket;
  CAPACITY: DurableObjectNamespace<ReplayCapacity>;
  SHARE_WRITES: RateLimit;
  SHARE_READS: RateLimit;
  MAX_REPLAY_BYTES: string;
};

const day = 86400_000;
const retention = 90 * day;
const maxUpload = 5_000_000;
const maxEntries = 2000;
const idPattern = /^[a-f0-9]{64}$/;
const reply = (status: number, message: string) =>
  Response.json(
    { message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    },
  );

export class ReplayCapacity extends DurableObject<Bindings> {
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS reservations (
      id TEXT PRIMARY KEY, bytes INTEGER NOT NULL, expires INTEGER NOT NULL
    )`);
    ctx.storage.sql.exec(
      "CREATE INDEX IF NOT EXISTS by_expiry ON reservations (expires)",
    );
  }

  async put(bytes: ArrayBuffer) {
    if (bytes.byteLength < 29 || bytes.byteLength > maxUpload)
      return { error: "Replay is outside the upload limit.", status: 413 };
    const storage = this.ctx.storage;
    const id =
      crypto.randomUUID().replaceAll("-", "") +
      crypto.randomUUID().replaceAll("-", "");
    const expires = Date.now() + retention;
    const fits = storage.transactionSync(() => {
      const row = storage.sql
        .exec<{ count: number; bytes: number }>(
          "SELECT COUNT(*) AS count, COALESCE(SUM(bytes), 0) AS bytes FROM reservations",
        )
        .one();
      const configured = Number(this.env.MAX_REPLAY_BYTES);
      const ceiling =
        Number.isFinite(configured) && configured > 0
          ? Math.min(configured, 8_000_000_000)
          : 0;
      if (row.count >= maxEntries || row.bytes + bytes.byteLength > ceiling)
        return false;
      storage.sql.exec(
        "INSERT INTO reservations VALUES (?, ?, ?)",
        id,
        bytes.byteLength,
        expires,
      );
      return true;
    });
    if (!fits)
      return {
        error:
          "Private sharing is at capacity. You can still run experiments locally.",
        status: 507,
      };
    try {
      await this.schedule();
      await this.env.REPLAYS.put(id, bytes, {
        customMetadata: { expires: String(expires) },
        httpMetadata: {
          contentType: "application/octet-stream",
          cacheControl: "private, no-store",
        },
      });
      return { id, expires };
    } catch {
      // Keep the reservation until the object can be positively removed.
      try {
        await this.env.REPLAYS.delete(id);
        storage.sql.exec("DELETE FROM reservations WHERE id = ?", id);
      } catch {
        storage.sql.exec(
          "UPDATE reservations SET expires = ? WHERE id = ?",
          Date.now() + 60_000,
          id,
        );
        await this.schedule();
      }
      return { status: 503, error: "Sharing is temporarily unavailable." };
    }
  }

  async schedule() {
    const storage = this.ctx.storage;
    const earliest = storage.sql
      .exec<{ expires: number }>(
        "SELECT expires FROM reservations ORDER BY expires LIMIT 1",
      )
      .toArray()[0]?.expires;
    if (earliest !== undefined) {
      // Re-read the first expiry after queued storage operations complete.
      const current = await storage.getAlarm();
      if (current === null || current > earliest)
        await storage.setAlarm(Math.max(Date.now() + 1_000, earliest));
    }
  }

  async alarm() {
    const storage = this.ctx.storage;
    const rows = storage.sql
      .exec<{ id: string }>(
        "SELECT id FROM reservations WHERE expires <= ? ORDER BY expires LIMIT 100",
        Date.now(),
      )
      .toArray();
    // Schedule a retry before external I/O so transient R2 failures retain capacity.
    await storage.setAlarm(Date.now() + 60_000);
    if (rows.length) {
      await this.env.REPLAYS.delete(rows.map((row) => row.id));
      for (const { id } of rows)
        storage.sql.exec("DELETE FROM reservations WHERE id = ?", id);
    }
    await storage.deleteAlarm();
    await this.schedule();
  }
}

async function limitedBody(request: Request) {
  const size = Number(request.headers.get("content-length"));
  if (
    !Number.isSafeInteger(size) ||
    size < 29 ||
    size > maxUpload ||
    !request.body
  )
    return;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return offset === size ? bytes.buffer : undefined;
      if (offset + value.length > size) {
        await reader.cancel();
        return;
      }
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

export default {
  async fetch(request: Request, env: Bindings) {
    const url = new URL(request.url);
    if (
      url.pathname !== "/api/share" &&
      !url.pathname.startsWith("/api/share/")
    )
      return env.ASSETS.fetch(request);
    const client = request.headers.get("CF-Connecting-IP") ?? "local";
    if (url.pathname === "/api/share" && request.method === "POST") {
      if (
        request.headers.get("Origin") !== url.origin ||
        request.headers.get("Content-Type") !== "application/octet-stream"
      )
        return reply(403, "Use the share form on this site.");
      if (!(await env.SHARE_WRITES.limit({ key: client })).success)
        return reply(429, "Wait a minute before sharing another experiment.");
      const body = await limitedBody(request);
      if (!body) return reply(413, "A shared replay can be up to 5 MB.");
      const capacity = env.CAPACITY.get(env.CAPACITY.idFromName("all-replays"));
      const result = await capacity.put(body);
      if ("error" in result)
        return reply(
          result.status ?? 503,
          result.error ?? "Sharing is temporarily unavailable.",
        );
      return Response.json(result, {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      });
    }
    const id = url.pathname.slice("/api/share/".length);
    if (request.method !== "GET" || !idPattern.test(id))
      return reply(404, "Replay not found.");
    if (!(await env.SHARE_READS.limit({ key: client })).success)
      return reply(429, "Too many replay requests. Try again shortly.");
    const object = await env.REPLAYS.get(id);
    const expires = Number(object?.customMetadata?.expires);
    if (!object || !Number.isFinite(expires) || expires <= Date.now())
      return reply(404, "Replay expired or unavailable.");
    return new Response(object.body, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
} satisfies ExportedHandler<Bindings>;
