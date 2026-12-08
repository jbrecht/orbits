import { configDefaults, defineConfig } from "vitest/config";

// Tests run in node. Component tests opt in to a DOM per file with `// @vitest-environment happy-dom`.
// The browser suite in e2e/ is Playwright's (`npm run test:e2e`).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { exclude: [...configDefaults.exclude, "e2e/**"] },
});
