import { defineConfig } from "vitest/config";

// Tests run in node. Component tests opt in to a DOM per file with `// @vitest-environment happy-dom`.
export default defineConfig({
  resolve: { tsconfigPaths: true },
});
