import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

const productionTypeScript = ["apps/*/src/**/*.ts", "packages/*/src/**/*.ts"];

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/coverage/**",
      "brain/**",
      "logs/**",
      "secrets/**",
      "workspaces/**",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: productionTypeScript,
  })),
  {
    files: productionTypeScript,
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/require-await": "off",
    },
  },
);
