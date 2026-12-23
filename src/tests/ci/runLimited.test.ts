/**
 * @jest-environment node
 *
 * Tests for scripts/ci/run-limited.sh, which stops a hung Maestro warm-up in
 * CI, and for how run-e2e.sh uses it. They run the real scripts with short
 * limits, and run-e2e.sh with a stand-in for Maestro. Skipped on Windows,
 * which can't run shell scripts directly; CI runs them on Linux.
 */

import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPTS = join(__dirname, "../../../scripts/ci");
const test = process.platform === "win32" ? it.skip : it;

/**
 * Runs run-limited.sh. This only returns once everything holding the output
 * open has ended, so a child process left running shows up as a time-out error.
 *
 * @param args - Its arguments.
 * @returns Its exit status and output, and an error when something was left running.
 */
function runLimited(...args: string[]) {
	const { status, stdout, stderr, error } = spawnSync(join(SCRIPTS, "run-limited.sh"), args, { encoding: "utf8", timeout: 10000 });
	return { status, stdout, stderr, error };
}

test("passes on the output and exit status of a command that finishes in time", () => {
	expect(runLimited("10", "echo", "done")).toEqual({ status: 0, stdout: "done\n", stderr: "", error: undefined });
	expect(runLimited("10", "bash", "-c", "exit 3").status).toBe(3);
});

test("stops a command that hangs, and what it started, even when they ignore a polite request", () => {
	const { status, stderr, error } = runLimited("1", "bash", "-c", "trap '' TERM; sleep 60 & wait; sleep 60");
	expect(error).toBeUndefined();
	expect(status).toBe(124);
	expect(stderr).toContain("Stopped after 1 seconds");
}, 20000);

test("stops what a crashed command left running, and keeps its exit status", () => {
	const { status, error } = runLimited("10", "bash", "-c", "sleep 60 & exit 7");
	expect(error).toBeUndefined();
	expect(status).toBe(7);
}, 20000);

test("runs nothing when the limit isn't a number of seconds or there's no command", () => {
	for (const args of [["14m", "echo", "ran"], ["typo", "echo", "ran"], ["0", "echo", "ran"], ["", "echo", "ran"], ["30"], []]) {
		expect(runLimited(...args)).toMatchObject({ status: 2, stdout: "", stderr: expect.stringContaining("Usage:") });
	}
});

test("run-e2e.sh retries a hung warm-up once, closing the driver's app each time, then still runs the flows", () => {
	const dir = mkdtempSync(join(tmpdir(), "run-e2e-"));
	try {
		// Stand-ins for Maestro and Xcode: both write down how they were called. Maestro hangs on the
		// warm-up, and closing the driver's app fails, as it does when that isn't running.
		writeFileSync(join(dir, "maestro"), '#!/usr/bin/env bash\necho "maestro $2" >> calls\ncase "$2" in *warm-up.yaml) sleep 60 ;; esac\n');
		writeFileSync(join(dir, "xcrun"), '#!/usr/bin/env bash\necho "xcrun $*" >> calls\nexit 1\n');
		for (const name of ["maestro", "xcrun"]) chmodSync(join(dir, name), 0o755);
		const { status, stdout } = spawnSync(join(SCRIPTS, "run-e2e.sh"), {
			cwd: dir,
			encoding: "utf8",
			env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, WARM_UP_LIMIT: "1" },
			timeout: 25000,
		});
		expect(readFileSync(join(dir, "calls"), "utf8").trim().split("\n")).toEqual([
			"maestro .maestro/subflows/warm-up.yaml",
			"xcrun simctl terminate booted dev.mobile.maestro-driver-iosUITests.xctrunner",
			"maestro .maestro/subflows/warm-up.yaml",
			"xcrun simctl terminate booted dev.mobile.maestro-driver-iosUITests.xctrunner",
			"maestro .maestro",
		]);
		expect(stdout).toContain("Warm-up failed");
		expect(status).toBe(0);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 30000);

test("run-e2e.sh stops when it's interrupted during the warm-up", async () => {
	const dir = mkdtempSync(join(tmpdir(), "run-e2e-"));
	try {
		writeFileSync(join(dir, "maestro"), '#!/usr/bin/env bash\necho "maestro $2" >> calls\nsleep 60\n');
		writeFileSync(join(dir, "xcrun"), '#!/usr/bin/env bash\necho "xcrun $*" >> calls\n');
		for (const name of ["maestro", "xcrun"]) chmodSync(join(dir, name), 0o755);
		// A process group of its own, so the signal reaches the scripts as Ctrl-C would, but not Jest.
		const run = spawn(join(SCRIPTS, "run-e2e.sh"), { cwd: dir, detached: true, stdio: "ignore", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, WARM_UP_LIMIT: "20" } });
		const ended = new Promise<number | null>((resolve) => run.on("exit", resolve));
		for (let i = 0; i < 50 && !existsSync(join(dir, "calls")); i++) await new Promise((resolve) => setTimeout(resolve, 100));
		process.kill(-run.pid!, "SIGINT");
		expect(await ended).toBe(143);
		expect(readFileSync(join(dir, "calls"), "utf8")).toBe("maestro .maestro/subflows/warm-up.yaml\n");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 30000);
