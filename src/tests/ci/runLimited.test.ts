/**
 * @jest-environment node
 *
 * Tests for scripts/ci/run-limited.sh, which stops a hung Maestro warm-up in
 * CI. They run the real script with short limits.
 */

import { spawnSync } from "node:child_process";
import { join } from "node:path";

const SCRIPT = join(__dirname, "../../../scripts/ci/run-limited.sh");

/**
 * Runs a shell command through the script.
 *
 * @param seconds - The limit.
 * @param command - The command, for `bash -c`.
 * @returns Its exit status and output.
 */
function runLimited(seconds: number, command: string) {
	const { status, stdout, stderr } = spawnSync(SCRIPT, [String(seconds), "bash", "-c", command], { encoding: "utf8", timeout: 15000 });
	return { status, stdout, stderr };
}

/**
 * Whether a process is still running.
 *
 * @param pid - Its id.
 * @returns True when it is.
 */
function isRunning(pid: number): boolean {
	try {
		// Signal 0 only checks that the process exists.
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

it("passes on the output and exit status of a command that finishes in time", () => {
	expect(runLimited(10, "echo done")).toEqual({ status: 0, stdout: "done\n", stderr: "" });
	expect(runLimited(10, "exit 3").status).toBe(3);
});

it("stops a command that hangs, and what it started, even when they ignore a polite request", async () => {
	const { status, stdout, stderr } = runLimited(1, "trap '' TERM; sleep 60 & echo $!; wait; sleep 60");
	expect(status).toBe(124);
	expect(stderr).toContain("Stopped after 1 seconds");
	const child = Number(stdout.trim());
	expect(child).toBeGreaterThan(0);
	// A killed process stays listed until the system clears it away, usually within a moment.
	for (let i = 0; i < 50 && isRunning(child); i++) await new Promise((resolve) => setTimeout(resolve, 100));
	expect(isRunning(child)).toBe(false);
}, 20000);
