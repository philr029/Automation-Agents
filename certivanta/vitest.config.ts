import path from "node:path";
import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: { alias: { "@": path.resolve("src"), "server-only": path.resolve("tests/empty.ts") } },
  test: { include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"], globalSetup: ["tests/setup-db.ts"], testTimeout: 20000, fileParallelism: false },
});
