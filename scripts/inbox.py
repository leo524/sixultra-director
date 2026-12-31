"""Pull one confirmed Web action from the current agent's dedicated workspace."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import time
import uuid

from director import project_at, read, require, save
import relay


class Inbox:
    """The existing atomic receipts are the queue. No chat credentials or shell commands."""
    local = True

    def submit(self, folder, message):
        return dict(status="local", ticket=uuid.uuid4().hex)


def pending(root):
    library = Path(os.getenv("SIXULTRA_LIBRARY", root / ".inspiration")).expanduser().resolve()
    for base, pattern in ((root, "rough-*/job.json"), (root, "*/" + relay.RECEIPT),
                          (root, "*/covers/*/request.json"), (root, "*/cache/.trial-*.json"),
                          (library, "*/.study-*.json")):
        for path in base.glob(pattern):
            try:
                if path.resolve() != path or not path.is_file():
                    continue
                doc = read(path)
                receipt = doc.get("dispatch", doc)
                if receipt.get("status") != "local" or not re.fullmatch("[a-f0-9]{32}", receipt["ticket"]):
                    continue
                message = current(path, doc)
                if message:
                    yield path, receipt["ticket"], message
            except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError):
                continue


def current(path, doc):
    """Rebuild instructions from live state. Never read a saved prompt from an upload."""
    parent = path.parent
    if path.name == "job.json":
        import rough_studio
        if (doc["stage"] == "chat" and doc["engine"] == "chat"
                and re.fullmatch(rough_studio.ID, doc["request"])
                and rough_studio.status(parent, details=False)["stage"] == "chat"):
            return rough_studio.chat_prompt(parent, doc["request"], has_brief=bool(doc.get("roughBrief")))
    elif path.name == relay.RECEIPT:
        with project_at(parent):
            p = read()
            if relay.receipt_for(p) == doc:
                return relay.prompt(p)
    elif path.name == "request.json":
        import cover
        with project_at(parent.parent.parent):
            if doc["stage"] == "queued" and cover.checked(parent.name)[0] == doc:
                b = doc["brief"]
                return cover.prompt(parent.name, b["focus"], custom=bool(b.get("idea") or any(b.get(g) for g in cover.GROUPS)))
    elif path.name.startswith(".trial-"):
        import preview
        with project_at(parent.parent):
            key = path.stem[7:]
            if not preview.ready(key)["url"]:
                return preview.trial_prompt(read(), key)
    elif path.name.startswith(".study-"):
        import inspiration
        import studio
        item = inspiration.lookup(parent.parent, parent.name)
        if path.stem == ".study-" + str(item["revision"]) and item["id"] == parent.name:
            return studio.study_prompt(parent.parent, item)


def receive(root, ticket=None, listing=False):
    rows = list(pending(root))
    if ticket:
        rows = [r for r in rows if r[1] == ticket]
    if not rows:
        return {"status": "empty"}
    if listing or len(rows) != 1:
        return {"status": "choose", "tasks": [
            {"ticket": t, "receipt": str(p)} for p, t, _ in rows]}
    path, token, message = rows[0]
    lock = {"job.json": ".library.lock", "request.json": ".update.lock"}.get(path.name, ".request.lock")
    directory = path.parents[2] if path.name == "request.json" else path.parent
    with (directory / lock).open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        doc = read(path)
        r = doc.get("dispatch", doc)
        require(r.get("status") == "local" and r.get("ticket") == token
                and current(path, doc) == message, "已领取、撤回或换版，请勿执行")
        r.update(status="queued", claimed=time.time())
        save(doc, path)
    return dict(status="claimed", ticket=token, instruction=message)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("next", "list"))
    parser.add_argument("root", type=Path)
    parser.add_argument("--ticket")
    parser.add_argument("--wait", type=int, default=0, choices=range(301), metavar="0-300")
    args = parser.parse_args()
    root = args.root.expanduser().resolve()
    if not root.is_dir():
        parser.error("请指定工作台启动时的项目父目录")
    if args.action == "next":
        # A second foreground waiter must never silently steal the first one's task.
        guard = os.open(root / ".sixultra-listener.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        try:
            fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(json.dumps(dict(status="busy", message="已有助手在等待此工作区，勿重复接手"), ensure_ascii=False))
            raise SystemExit(0)
    deadline = time.monotonic() + args.wait
    while True:
        try:
            result = receive(root, args.ticket, args.action == "list")
        except (OSError, ValueError, KeyError) as exc:
            result = dict(status="changed", message=str(exc))
        if result["status"] != "empty" or args.ticket or time.monotonic() >= deadline:
            break
        time.sleep(1)
    print(json.dumps(result, ensure_ascii=False))
