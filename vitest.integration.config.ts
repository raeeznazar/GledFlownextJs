import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

// DB-backed checks. Require DATABASE_URL pointing at a seeded database (`npm run seed`).
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    include: ["src/**/*.integration.test.ts"],
  },
});
