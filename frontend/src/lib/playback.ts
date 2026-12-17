type Draw = (time: number, seeking: boolean) => void;

export class Playback {
  time = 0;
  duration = 0;
  rate = 1;
  private frame = 0;
  private previous: number | undefined;
  private listeners = new Set<Draw>();

  subscribe(draw: Draw) {
    this.listeners.add(draw);
    draw(this.time, true);
    return () => {
      this.listeners.delete(draw);
    };
  }

  seek(time: number) {
    this.publish(time, true);
  }

  private publish(time: number, seeking: boolean) {
    this.time = Math.max(0, Math.min(time, this.duration));
    this.listeners.forEach((draw) => draw(this.time, seeking));
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.previous = undefined;
  }

  play(onEnd: () => void, loop?: readonly [number, number]) {
    this.stop();
    const tick = (now: number) => {
      const elapsed =
        this.previous === undefined ? 0 : (now - this.previous) / 1000;
      this.previous = now;
      let next = this.time + Math.min(elapsed, 0.1) * this.rate;
      if (loop && next >= loop[1]) {
        // Preserve the fractional frame on wrap, including at fast playback.
        next = loop[0] + ((next - loop[0]) % (loop[1] - loop[0]));
      }
      this.publish(next, false);
      if (this.time < this.duration) this.frame = requestAnimationFrame(tick);
      else {
        this.stop();
        onEnd();
      }
    };
    this.frame = requestAnimationFrame(tick);
  }
}
