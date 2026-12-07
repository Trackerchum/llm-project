/** @type {import('jest').Config} */
module.exports = {
	testEnvironment: "node",
	roots: ["<rootDir>/src"],
	testMatch: ["**/*.test.ts"],
	silent: true,
	moduleNameMapper: {
		"^@Shared/(.*)$": "<rootDir>/../shared/src/$1",
	},
	transform: {
		"^.+\\.ts$": ["ts-jest", { tsconfig: { module: "commonjs", esModuleInterop: true }, diagnostics: false }],
	},
};
