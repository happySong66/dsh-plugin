"""Interactive Codex chat picker for the one-click switch button.

Lists recent Codex chats with titles, asks for an index, then hands off to
codex-dsh-bridge switch-active --index N. Safe to run from Explorer.
"""

import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRIDGE = os.path.join(ROOT, "bin", "codex-dsh-bridge.exe")
LOG = os.path.join(ROOT, "switch-button.log")


def log(message):
    with open(LOG, "a", encoding="utf-8") as handle:
        handle.write(message + "\n")


def fail(message):
    print(message)
    log("ERROR: " + message)
    input("Press Enter to close...")


def main():
    if not os.path.exists(BRIDGE):
        fail("Bridge executable not found: " + BRIDGE)
        return 1

    result = subprocess.run(
        [BRIDGE, "list-chats"], capture_output=True, text=True, encoding="utf-8"
    )
    if result.returncode != 0:
        fail("Failed to list chats: " + result.stderr.strip())
        return 1

    try:
        chats = json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        fail("Cannot parse chat list: " + str(exc))
        return 1

    if not chats:
        fail("No Codex chats found. Open a project in Codex first.")
        return 1

    print("Select the Codex chat to move to DSH:")
    print("-" * 72)
    for number, chat in enumerate(chats, 1):
        title = chat.get("title") or chat.get("id")
        project = chat.get("project", "")
        print(f"  {number:2d}. {title}")
        print(f"      {project}")
    print("-" * 72)

    try:
        raw = input("Enter number (1-%d), or 0 for the most recent: " % len(chats)).strip()
    except EOFError:
        raw = "0"
    index = int(raw) if raw.isdigit() else 0
    if index < 0 or index > len(chats):
        fail("Invalid selection: " + raw)
        return 1

    chosen = chats[index - 1] if index > 0 else chats[0]
    print("Switching: %s (%s)" % (chosen.get("title"), chosen.get("project")))

    result = subprocess.run(
        [BRIDGE, "switch-active", "--index", str(index)],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    log("[index=%d] %s" % (index, result.stdout.strip()))
    if result.returncode != 0:
        fail("Switch failed: " + result.stderr.strip())
        return 1

    print("Done. DSH should open with this chat.")
    try:
        input("Press Enter to close...")
    except EOFError:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
