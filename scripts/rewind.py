"""Back to a published decision, in-place, under director.edit's project lock."""
import os
import re
import shutil
import tempfile
import uuid
from pathlib import Path

from director import active, file, read, require, root, save

TARGETS = {
    "directed": ("ideas",),
    "board": ("ideas",),
    "production": ("board", "ideas"),
    "review": ("board", "ideas"),
}


def archive_path(key):
    parent = root() / ".stage-history"
    require(isinstance(key, str) and re.fullmatch("[a-f0-9]{32}", key)
            and not parent.is_symlink() and not (parent / key).is_symlink(), "回退记录无效")
    return parent / key


def snapshot(p):
    # Raw inputs, uploads, covers and edition movies are already addressed by
    # stable project paths. Only the editable artwork may reuse a filename.
    key = uuid.uuid4().hex
    dest = archive_path(key)
    dest.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as temp:
        folder = Path(temp)
        save(p, folder / "state.json")
        for name in ("ideas", "boards"):
            src = root() / name
            if src.is_dir() and not src.is_symlink():
                shutil.copytree(src, folder / name, symlinks=True)
        os.replace(folder, dest)
    return key


def check_idle(p):
    import relay
    require(not any(p.get(field) for field in relay.BATCH.values()),
            "修改已提交，请等待完成或先重新编辑本轮意见。")
    if p["stage"] in ("production", "directed"):
        require(relay.status(relay.receipt_for(p)) in ("failed", "offline"),
                "任务正在处理或发送状态待确认，请等待任务结束。")
    if p["stage"] == "review":
        import cover
        require(active(p), "找不到当前审阅版")
        for job in cover.history(p["active"]):
            require(job["stage"] in ("ready", "failed") or
                    (job["stage"] == "queued" and job["status"] in ("offline", "failed")),
                    "本版封面正在处理，请完成后再回退。")


def change(p, action):
    stage, revision = p["stage"], p["revision"]
    require(action.get("confirmed") is True and action.get("from") == stage,
            "请核对当前阶段并确认回退操作")
    check_idle(p)
    if action["op"] == "undoRollback":
        point = p.get("stageReturn")
        require(point and point["revision"] == revision and action.get("id") == point["id"],
                "项目已经变更，不能再撤销这次回退")
        saved = read(file(archive_path(point["id"]).relative_to(root()) / "state.json"))
        require(saved["stage"] == point["stage"] and saved["title"] == p["title"]
                and stage in TARGETS.get(saved["stage"], ()), "回退记录与当前项目不匹配")
        # Never reuse a revision or dispatch an earlier task.
        saved["revision"] = revision
        if saved.get("stageReturn"):
            saved["stageReturn"]["revision"] = revision + 1
        p.clear()
        p.update(saved)
        return
    target = action.get("target")
    require(target in TARGETS.get(stage, ()), "只能回退到更早的确认阶段")
    require(len(p["ideas"]) == 2, "此项目没有可恢复的创意提案")
    if target == "board":
        require(p["scenes"] and p.get("selected") in (0, 1), "此项目没有可恢复的分镜")
    key = snapshot(p)
    # Keep accepted feedback at or before the destination. Later notes, even
    # pending notes, belong only to the old branch and must not be re-sent.
    keep = ("ideas", "board") if target == "board" else ("ideas",)
    p["notes"] = [n for n in p["notes"] if n.get("stage") in keep and n.get("handled")]
    p.update(stage=target, active=None, versions=[],
             stageReturn=dict(id=key, stage=stage, choice=p.get("selected"), revision=revision+1))
    p.pop("lastDelivery", None)
    if target == "ideas":
        p.update(selected=None, scenes=[], replanFrom=key)


def start_direction(p):
    # A fresh storyboard may reuse scene ids. Do not let old sticker.html,
    # camera overrides or QA proofs silently become part of the new film.
    key = p.pop("replanFrom", None)
    if not key:
        return
    folder = archive_path(key)
    require(folder.is_dir(), "找不到上一轮分镜记录")
    for name in ("shots", "proof"):
        src = root() / name
        if src.exists() and not (folder / name).exists():
            require(src.is_dir() and not src.is_symlink(), "原分镜目录无效")
            src.rename(folder / name)
