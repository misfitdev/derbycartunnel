import { defineConfig } from "@playwright/test";
export default defineConfig({
  workers: 1,
  use: {
    baseURL: process.env.TUNNEL_URL ?? "http://127.0.0.1:5173",
    launchOptions: {
      executablePath: process.env.PW_EXE,
      args: ["--enable-unsafe-swiftshader"],
    },
  },
});
