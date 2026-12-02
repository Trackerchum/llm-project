/** @type {import('jest').Config} */
module.exports = {
	testEnvironment: "node",
	// The harness logs every action as JSON; keep test output readable.
	silent: true,
	roots: ["<rootDir>/src"],
	testMatch: ["**/*.test.ts"],
	transform: {
		"^.+\\.ts$": ["ts-jest", { tsconfig: { module: "commonjs", esModuleInterop: true }, diagnostics: false }],
	},
};
