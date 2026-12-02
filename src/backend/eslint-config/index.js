// Shared ESLint flat config for the backend servers. Each server's
// eslint.config.js re-exports this so every backend project is linted the same way.
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
	{
		ignores: ["build/**", "node_modules/**", "coverage/**"],
	},
	{
		files: ["**/*.ts"],
		extends: [js.configs.recommended, ...tseslint.configs.recommended],
		languageOptions: {
			ecmaVersion: 2022,
			sourceType: "module",
			globals: { ...globals.node },
			parserOptions: {
				// Type-aware rules: each file uses the nearest tsconfig.json.
				projectService: true,
			},
		},
		linterOptions: {
			reportUnusedDisableDirectives: true,
		},
		rules: {
			"no-debugger": "error",
			// Prettier owns formatting, and it aligns union object types with tabs + spaces.
			"no-mixed-spaces-and-tabs": "off",
			// An un-awaited promise in a request handler or shutdown path loses its
			// error (or crashes the process on an unhandled rejection).
			"@typescript-eslint/no-floating-promises": "error",
			"@typescript-eslint/no-misused-promises": "error",
			"@typescript-eslint/await-thenable": "error",
			"@typescript-eslint/no-unused-vars": [
				"error",
				{ argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
			],
		},
	},
	{
		files: ["**/*.test.ts"],
		languageOptions: {
			globals: { ...globals.jest },
		},
		rules: {
			// Tests cast parsed JSON and mocks freely.
			"@typescript-eslint/no-explicit-any": "off",
		},
	},
);
