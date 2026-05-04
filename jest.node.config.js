/**
 * Jest config for pure-Node tests (no React Native / expo-sqlite).
 * Used for schema SQL validation and other Node-native test utilities.
 * Run with: npm run test:node
 */

/** @type {import('jest').Config} */
module.exports = {
	testEnvironment: "node",
	testMatch: ["<rootDir>/src/tests/db/**/*.test.ts"],
	transform: {
		"\\.[jt]sx?$": ["ts-jest", { tsconfig: "src/tests/tsconfig.json" }],
	},
	moduleNameMapper: {
		"^@db/(.*)$": "<rootDir>/src/db/$1",
		"^@types/(.*)$": "<rootDir>/src/types/$1",
	},
};
