/**
 * @jest-environment node
 *
 * Tests for scripts/ci/startup_failures.py, which decides which failed Maestro
 * flows CI runs again. They run the real script on a report and command files
 * shaped like Maestro's. Skipped on Windows, like the other CI script tests.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(__dirname, "../../../scripts/ci/startup_failures.py");
const test = process.platform === "win32" ? it.skip : it;

const OPEN_APP = { runFlowCommand: { commands: [{ openLinkCommand: { link: "exp://127.0.0.1:8081" } }] } };
const SETTINGS = { applyConfigurationCommand: { config: { name: "Flow" } } };
/** Settings of a flow whose cleanup opens the app again: Maestro lists the cleanup's commands inside them. */
const SETTINGS_WITH_CLEANUP = { applyConfigurationCommand: { config: { name: "Flow", onFlowComplete: { commands: [OPEN_APP] } } } };
const TAP = { tapOnElement: { selector: { idRegex: "home-create-new" } } };

/**
 * Runs the script for one failed flow.
 *
 * @param commands - The flow's top-level commands with how each ended, or null when Maestro recorded none.
 * @returns What the script printed.
 */
function classify(commands: [object, "COMPLETED" | "FAILED"][] | null): string {
	const dir = mkdtempSync(join(tmpdir(), "startup-failures-"));
	try {
		const report = join(dir, "report.xml");
		writeFileSync(report, '<testsuites><testsuite><testcase name="Passed" file="passed.yaml"/><testcase name="Flow" file="flow.yaml"><failure>Not found</failure></testcase></testsuite></testsuites>');
		if (commands) {
			mkdirSync(join(dir, "tests/2026-12-26_120000/Flow"), { recursive: true });
			const entries = commands.map(([command, status]) => ({ command, metadata: { status, depth: 0 } }));
			writeFileSync(join(dir, "tests/2026-12-26_120000/Flow/commands.json"), JSON.stringify(entries));
		}
		const { stdout, stderr } = spawnSync("python3", ["-I", SCRIPT, report, join(dir, "tests")], { encoding: "utf8" });
		expect(stderr).toBe("");
		return stdout;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("a flow with a cleanup that fails while the app is opening is a startup failure", () => {
	// The cleanup runs after the failure, and can open the app fine.
	expect(classify([[SETTINGS_WITH_CLEANUP, "COMPLETED"], [OPEN_APP, "FAILED"], [OPEN_APP, "COMPLETED"]])).toBe("startup\tflow.yaml\n");
});

test("a flow with a cleanup that fails after the app opened is a real failure", () => {
	expect(classify([[SETTINGS_WITH_CLEANUP, "COMPLETED"], [OPEN_APP, "COMPLETED"], [TAP, "FAILED"], [OPEN_APP, "COMPLETED"]])).toBe("real\tflow.yaml\tNot found\n");
});

test("flows without a cleanup are sorted the same way", () => {
	expect(classify([[SETTINGS, "COMPLETED"], [OPEN_APP, "FAILED"]])).toBe("startup\tflow.yaml\n");
	expect(classify([[SETTINGS, "COMPLETED"], [OPEN_APP, "COMPLETED"], [TAP, "FAILED"]])).toBe("real\tflow.yaml\tNot found\n");
});

test("a flow Maestro recorded nothing for is a startup failure", () => {
	expect(classify(null)).toBe("startup\tflow.yaml\n");
});
