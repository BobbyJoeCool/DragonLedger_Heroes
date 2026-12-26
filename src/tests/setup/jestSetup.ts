/**
 * Global Jest setup for the jest-expo suite.
 *
 * `src/db/schema.ts` opens SQLite as soon as it is imported, and the theme
 * context imports the settings store, which imports the database layer. Unit
 * and component tests never touch the database, so expo-sqlite is replaced
 * with a stub whose methods fail loudly if a test does reach them.
 */

/**
 * Builds a function that throws, so a test that reaches the database fails
 * with a clear message instead of hanging or passing by accident.
 *
 * @param name - Method name, for the error message.
 * @returns A function that always throws.
 */
function mockUnavailable(name: string) {
	return () => {
		throw new Error(`expo-sqlite is stubbed in unit tests: ${name}() was called`);
	};
}

jest.mock("expo-sqlite", () => ({
	openDatabaseSync: () => ({
		execSync: mockUnavailable("execSync"),
		execAsync: mockUnavailable("execAsync"),
		runAsync: mockUnavailable("runAsync"),
		getFirstAsync: mockUnavailable("getFirstAsync"),
		getAllAsync: mockUnavailable("getAllAsync"),
		withTransactionAsync: mockUnavailable("withTransactionAsync"),
	}),
}));

// Gesture handler and Reanimated ship their own Jest setups for running without native code.
require("react-native-gesture-handler/jestSetup");
// Connecting gestures to the UI thread needs native code, and the library's own setup leaves it in.
jest.mock("react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings", () => ({
	/** Stands in for connecting gestures to the UI thread, and does nothing. Tests don't check that connection. */
	installUIRuntimeBindings: () => {},
}));
// App.tsx puts GestureHandlerRootView around the whole app. Tests render one screen at a time, without it.
jest.mock("react-native-gesture-handler/lib/module/v3/detectors/useEnsureGestureHandlerRootView", () => ({
	/** Stands in for the check that a GestureHandlerRootView is around the screen, and does nothing. Tests won't notice a missing one. */
	useEnsureGestureHandlerRootView: () => {},
}));
jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"));

// Haptics have no native module in tests; individual tests spy on impactAsync.
jest.mock("expo-haptics", () => ({
	impactAsync: jest.fn(() => Promise.resolve()),
	ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
}));

// Safe area insets: the library's own mock gives zero insets without a native provider.
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);

// Screen orientation has no native module in tests; tests check lockAsync calls.
jest.mock("expo-screen-orientation", () => ({
	lockAsync: jest.fn(() => Promise.resolve()),
	OrientationLock: { PORTRAIT_UP: 2, DEFAULT: 0 },
}));
