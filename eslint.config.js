import eslint from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    // Unlike prettier, eslint does not read .gitignore, so local scratch and
    // editor history directories have to be excluded here too or it lints
    // untracked files left there.
    ignores: ["coverage/**", "dist/**", ".history/**", ".ai/**"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Build scripts run in Node rather than the browser. Declared inline to
    // keep the `globals` package out of the dev dependencies for two names.
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: { console: "readonly", process: "readonly" },
    },
  },
  eslintConfigPrettier,
);
