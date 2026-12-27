"""Decides which failed Maestro flows failed during app startup, so CI can retry only those.

A flow failed at startup when its startup subflow (the first top-level runFlow that opens the
app with openLink) never completed, or when Maestro recorded no commands for it at all. Any
failure after the app reached Home, crashes included, is a real failure and is never retried.

Usage: python3 -I startup_failures.py <junit-report> <maestro-tests-dir>
Prints one line per failed flow: "startup<TAB>file" or "real<TAB>file<TAB>message".
Side effects: none (reads the report and Maestro's commands.json files).
"""

# Lets Python 3.9, which comes with Xcode, read type hints like "list | None".
from __future__ import annotations

import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def opens_app(command: dict) -> bool:
    """Says whether a command, or any command nested in it, opens a link (launches the app).

    The flow's own settings don't count: they list the commands of its onFlowComplete cleanup, which
    can open the app too, but Maestro marks the settings as completed before the flow has opened anything.

    Args:
        command: One Maestro command object, e.g. {"runFlowCommand": {...}}.

    Returns:
        True when an openLinkCommand is inside it and it isn't the flow's settings.
    """
    if "applyConfigurationCommand" in command:
        return False
    text = json.dumps(command)
    return '"openLinkCommand"' in text


def startup_finished(commands: list) -> bool:
    """Says whether a flow got past its startup subflow.

    Args:
        commands: The flow's commands.json entries ({"command": ..., "metadata": ...}).

    Returns:
        True when the first top-level command that opens the app completed. A flow with no
        such command counts as started once any top-level command completed.
    """
    top = [c for c in commands if c.get("metadata", {}).get("depth") == 0]
    for entry in top:
        if opens_app(entry.get("command", {})):
            return entry["metadata"].get("status") == "COMPLETED"
    return any(c["metadata"].get("status") == "COMPLETED" for c in top)


def commands_for(tests_dir: Path, flow_name: str) -> list | None:
    """Reads a flow's commands.json from the newest Maestro run that has it.

    Args:
        tests_dir: Maestro's tests folder (~/.maestro/tests), one timestamped folder per run.
        flow_name: The flow's name (the JUnit testcase name).

    Returns:
        The entries, or None when no run recorded the flow or the file can't be read.
    """
    for run in sorted((p for p in tests_dir.iterdir() if p.is_dir()), reverse=True) if tests_dir.is_dir() else []:
        path = run / flow_name / "commands.json"
        if path.is_file():
            try:
                return json.loads(path.read_text())
            except (OSError, ValueError):
                return None
    return None


def main() -> int:
    """Prints each failed flow's classification.

    Returns:
        Exit status 0 (the classification is in the output).
    """
    report, tests_dir = sys.argv[1], Path(sys.argv[2]).expanduser()
    for case in ET.parse(report).getroot().iter("testcase"):
        failure = case.find("failure")
        if failure is None:
            continue
        commands = commands_for(tests_dir, case.get("name", ""))
        message = " ".join((failure.text or failure.get("message") or "").split())
        if commands is None or not startup_finished(commands):
            print(f"startup\t{case.get('file')}")
        else:
            print(f"real\t{case.get('file')}\t{message}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
