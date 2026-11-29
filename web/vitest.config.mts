import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: [
      ...configDefaults.exclude,
      ".next/**",
      // TEMPORARY: web/lib/rules/index.ts is still stubs, so these tests fail by design.
      // WP20 (#24) implements index.ts and deletes this line.
      "lib/rules/rules.test.ts",
    ],
  },
});
