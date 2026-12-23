/**
 * @jest-environment node
 *
 * Tests for scripts/ci/run-limited.sh, which stops a hung Maestro warm-up in
 * CI, and for how run-e2e.sh uses it. They run the real scripts with short
 * limits, and run-e2e.sh with a stand-in for Maestro. Skipped on Windows,
 * which can't run shell scripts directly; CI runs them on Linux.
 */

import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPTS = join(__dirname, "../../../scripts/ci");
const test = process.platform === "win32" ? it.skip : it;

/**
 * Runs a shell command through run-limited.sh.
 *
 * @param seconds - The limit.
 * @param command - The command, for `bash -c`.
 * @returns Its exit status and output.
 */
function runLimited(seconds: number, command: string) {
	const { status, stdout, stderr } = spawnSync(join(SCRIPTS, "run-limited.sh"), [String(seconds), "bash", "-c", command], { encoding: "utf8", timeout: 15000 });
	return { status, stdout, stderr };
}

/**
 * Waits up to 5 seconds for a process to stop. A killed process can stay
 * listed as a zombie (state Z) until the system clears it away; it no longer
 * runs, so it counts as stopped.
 *
 * @param pid - Its id.
 * @returns True once it has stopped, false when it's still running after the wait.
 */
async function stops(pid: number): Promise<boolean> {
	for (let i = 0; i < 50; i++) {
		const state = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
		if (state === "" || state.startsWith("Z")) return true;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	return false;
}

test("passes on the output and exit status of a command that finishes in time", () => {
	expect(runLimited(10, "echo done")).toEqual({ status: 0, stdout: "done\n", stderr: "" });
	expect(runLimited(10, "exit 3").status).toBe(3);
});

test("stops a command that hangs, and what it started, even when they ignore a polite request", async () => {
	const { status, stdout, stderr } = runLimited(1, "trap '' TERM; sleep 60 & echo $!; wait; sleep 60");
	expect(status).toBe(124);
	expect(stderr).toContain("Stopped after 1 seconds");
	expect(Number(stdout)).toBeGreaterThan(0);
	expect(await stops(Number(stdout))).toBe(true);
}, 20000);

test("stops what a crashed command left running, and keeps its exit status", async () => {
	const { status, stdout } = runLimited(10, "sleep 60 > /dev/null 2>&1 & echo $!; exit 7");
	expect(status).toBe(7);
	expect(Number(stdout)).toBeGreaterThan(0);
	expect(await stops(Number(stdout))).toBe(true);
}, 20000);

test("run-e2e.sh retries a hung warm-up once, then still runs the flows", () => {
	const dir = mkdtempSync(join(tmpdir(), "run-e2e-"));
	try {
		// Stands in for Maestro: writes down how it was called, and hangs on the warm-up.
		writeFileSync(join(dir, "maestro"), `#!/usr/bin/env bash\necho "$2" >> "${dir}/calls"\ncase "$2" in *warm-up.yaml) sleep 60 ;; esac\n`);
		chmodSync(join(dir, "maestro"), 0o755);
		const { status, stdout } = spawnSync(join(SCRIPTS, "run-e2e.sh"), {
			cwd: dir,
			encoding: "utf8",
			env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, WARM_UP_LIMIT: "1" },
			timeout: 25000,
		});
		expect(readFileSync(join(dir, "calls"), "utf8").trim().split("\n")).toEqual([".maestro/subflows/warm-up.yaml", ".maestro/subflows/warm-up.yaml", ".maestro"]);
		expect(stdout).toContain("Warm-up failed");
		expect(status).toBe(0);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 30000);
