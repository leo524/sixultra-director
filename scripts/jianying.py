"""Install only verified local timelines. Jianying owns its index and any later edits."""

import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
import time

from director import read, require, save


def destination():
    configured = os.getenv("SIXULTRA_JIANYING_DIR")
    if configured is None:
        if sys.platform != "darwin":
            return None
        configured = "~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft"
    path = Path(configured).expanduser()
    if configured and path.is_absolute() and path.is_dir():
        return path.resolve()


def app_version():
    import plistlib
    for base in (Path("/Applications"), Path.home() / "Applications"):
        for name in ("JianyingPro", "剪映专业版", "剪映"):
            try:
                with (base / (name + ".app") / "Contents/Info.plist").open("rb") as f:
                    return str(plistlib.load(f)["CFBundleShortVersionString"])[:32]
            except (OSError, ValueError, KeyError, plistlib.InvalidFileException):
                continue
    return None


def compatibility():
    """Bounded read-only check. A native file format cannot prove importer support."""
    root = destination()
    result = dict(version=app_version(), state="unknown" if root else "missing")
    if not root:
        return result
    try:
        from itertools import islice
        for entry in islice(root.iterdir(), 80):
            if entry.name.startswith(".") or entry.is_symlink() or not entry.is_dir():
                continue
            info = entry / "draft_info.json"
            if not info.is_file() or info.is_symlink():
                continue
            with info.open("rb") as f:
                header = f.read(128).removeprefix(b"\xef\xbb\xbf").lstrip()
            if header.startswith(b"{"):
                result["state"] = "json"
            elif header:
                result.update(state="different", warning="检测到本机草稿格式与生成的 JSON 不同，自动写入已暂停。可先导入 MP4 和 SRT，或手动尝试写入草稿。")
                break
    except OSError:
        result.update(state="unreadable", warning="无法检查本机草稿目录，已暂停自动写入。")
    return result


def leaf(name):
    require(
        name
        and Path(name).name == name
        and not name.startswith(".")
        and "\\" not in name,
        "草稿名称不合法",
    )
    return name


def source(folder, state):
    directory = folder / leaf(state["filename"].removesuffix(".zip"))
    require(directory.is_dir() and not directory.is_symlink(), "粗剪草稿不可用")
    for item in (
        "draft_content.json",
        "draft_meta_info.json",
        "draft_info.json",
        "draft_cover.jpg",
    ):
        require(
            (directory / item).is_file() and not (directory / item).is_symlink(),
            "草稿文件不完整",
        )
    return directory


def matches(path, content):
    # Jianying rewrites the metadata and native ID when first opening a draft.
    # It keeps the compatible draft_content.json. Never overwrite native files.
    try:
        f = path / "draft_content.json"
        return (
            not path.is_symlink()
            and not f.is_symlink()
            and f.is_file()
            and f.stat().st_size == len(content)
            and f.read_bytes() == content
            and (path / "draft_info.json").is_file()
            and (path / "draft_meta_info.json").is_file()
        )
    except OSError:
        return False


def find(root, original, content):
    if matches(root / original, content):
        return root / original
    for path in root.iterdir():
        if (
            not path.name.startswith(".")
            and path.name != original
            and matches(path, content)
        ):
            return path


def installed(folder, state):
    root = destination()
    if not root or not (folder / "jianying.json").is_file():
        return None
    try:
        record = read(folder / "jianying.json")
        path = root / leaf(record["name"])
        if matches(path, (source(folder, state) / "draft_content.json").read_bytes()):
            return path
    except (ValueError, KeyError, OSError, TypeError):
        pass
    return None


def install(folder, state):
    root = destination()
    require(root, "未找到本机剪映草稿目录，请先打开剪映或下载 ZIP。")
    with (folder / ".install.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        src = source(folder, state)
        content = (src / "draft_content.json").read_bytes()
        timeline = json.loads(content)
        material = timeline["materials"]["videos"]
        require(
            len(material) == 1 and (src / "draft_info.json").read_bytes() == content,
            "请检查草稿内容",
        )
        video = Path(material[0]["path"])
        require(
            video.parent == folder
            and video.stem == "clip"
            and video.is_file()
            and not video.is_symlink(),
            "工作台的原片副本不可用",
        )
        name = leaf(state.get("importName") or src.name)
        dest = find(root, name, content)
        if dest is None:
            # Another draft, even with the same name, must stay untouched.
            dest = root / name
            i = 1
            while dest.exists() or dest.is_symlink():
                i += 1
                dest = root / (name + " (" + str(i) + ")")
            meta = read(src / "draft_meta_info.json")
            now = time.time_ns() // 1000
            meta.update(
                draft_name=dest.name,
                draft_fold_path=str(dest),
                draft_root_path=str(root),
                tm_draft_create=now,
                tm_draft_modified=now,
                draft_need_rename_folder=False,
            )
            with tempfile.TemporaryDirectory(
                dir=root.parent, prefix=".sixultra-"
            ) as tmp:
                stage = Path(tmp) / dest.name
                stage.mkdir()
                for f in ("draft_content.json", "draft_info.json", "draft_cover.jpg"):
                    shutil.copyfile(src / f, stage / f)
                save(meta, stage / "draft_meta_info.json")
                require(
                    not dest.exists() and not dest.is_symlink(),
                    "同名草稿已存在，请重试",
                )
                stage.rename(dest)
        require(matches(dest, content), "剪映草稿校验未通过，已保留下载包")
        save(dict(name=dest.name), folder / "jianying.json")
        return dest


def action(server, body):
    import rough_studio

    require(
        body.get("action") == "install",
        "仅支持导入草稿，请刷新工作台后在剪映首页手动打开。",
    )
    key = body["id"]
    require(re.fullmatch(rough_studio.ID, key), "粗剪编号无效")
    folder = server.projects / ("rough-" + key)
    state = rough_studio.status(folder)
    require(state["stage"] == "ready", "请先完成粗剪")
    try:
        install(folder, state)
    except OSError:
        raise ValueError("写入剪映目录失败，请检查权限或下载 ZIP。")
    return rough_studio.status(folder)
