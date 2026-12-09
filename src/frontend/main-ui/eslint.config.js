// ESLint flat config for the frontend. It stands in for Create React App's react-app config: the Rules of Hooks,
// accessibility checks on JSX, and TypeScript's recommended rules.
import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
	{
		ignores: ["build/**", "node_modules/**", "coverage/**"],
	},
	{
		files: ["**/*.{ts,tsx}"],
		extends: [js.configs.recommended, ...tseslint.configs.recommended, jsxA11y.flatConfigs.recommended],
		plugins: { "react-hooks": reactHooks },
		languageOptions: {
			ecmaVersion: 2022,
			sourceType: "module",
			globals: { ...globals.browser },
		},
		linterOptions: {
			reportUnusedDisableDirectives: true,
		},
		rules: {
			"react-hooks/rules-of-hooks": "error",
			"react-hooks/exhaustive-deps": "warn",
			// A scrollable region (such as the conversation) takes focus so it can be scrolled with the keyboard.
			"jsx-a11y/no-noninteractive-tabindex": [
				"error",
				{ roles: ["tabpanel", "region"], allowExpressionValues: true },
			],
			"no-debugger": "error",
			"no-console": ["warn", { allow: ["warn", "error"] }],
			// Prettier owns formatting, and it aligns union object types with tabs + spaces.
			"no-mixed-spaces-and-tabs": "off",
			"@typescript-eslint/no-unused-vars": [
				"error",
				{ argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
			],
		},
	},
);
