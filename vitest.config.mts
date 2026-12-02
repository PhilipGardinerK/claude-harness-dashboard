import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // .env.local tells the tests where the harness code is (HARNESS_SCRIPTS).
    env: loadEnv("test", process.cwd(), ""),
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
