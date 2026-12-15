import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "tsup.config.ts",
      "vitest.config.ts",
      "tests/fixtures/**",
      "tests/golden/fixtures/**",
      "tests/golden/logs/**",
    ],
  },
);
