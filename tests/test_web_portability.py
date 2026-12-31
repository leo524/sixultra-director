"""All projects, clips, native folders and messages stay inside a temporary workspace."""
import os
import json
import time
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import cover
import director
import inbox
import jianying
import relay
import rough_chat
import rough_studio
import speech
import studio
from director import project_at, read, save


def build_review(root):
    staging = root / ".sixultra-uploads"
    upload = staging / "upload"
    upload.mkdir(parents=True)
    server = SimpleNamespace(projects=root, staging=staging, dest=inbox.Inbox())
    src = upload / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=blue:s=320x240:r=30:d=6",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:v", "libx264",
                    "-c:a", "aac", str(src)], check=True)
    media = director.info(src)
    item = rough_studio.prepare(server, src, "test.mp4", media)
    key = item["id"]
    folder = root / ("rough-" + key)
    response = rough_studio.confirm(server, dict(id=key, confirmed=True, title="剪辑测试"))
    assert response["relayStatus"] == "local"
    token = read(folder / "job.json")["request"]
    try:
        rough_chat.execute(folder, token, "analyze")
    except ValueError:
        pass
    else:
        raise AssertionError("unclaimed task")
    assert token in inbox.receive(root)["instruction"]
    assert inbox.receive(root)["status"] == "empty"
    phrase = "现在我们来介绍一个简单的剪辑方法"
    words = [[i*.2+.1+(i>=8), i*.2+.25+(i>=8), c] for i,c in enumerate(phrase)]
    result = ([[.1,1.7],[2.7,4.3]],words,np.sin(np.arange(96000)*.17).astype("<f4")*.1)
    with patch.object(speech,"recognize",return_value=result):
        rough_chat.execute(folder,token,"analyze")
    save(dict(cuts=[], fixes=[], flags=[[.5, "核对这个词"]]), folder / "analysis/decisions.json")
    view = rough_chat.execute(folder, token, "preview", manual=True)
    return server, folder, token, view


class WebHandoff(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.native = self.root / "drafts"
        self.native.mkdir()
        self.enterContext(patch.dict(os.environ, SIXULTRA_JIANYING_DIR=str(self.native),
                                     SIXULTRA_LIBRARY=str(self.root / ".inspiration")))
        self.dest = inbox.Inbox()

    def test_stale_withdrawn_and_concurrent(self):
        for name in ("one", "two", "stale"):
            project = self.root / name
            project.mkdir()
            with project_at(project):
                p = dict(stage="analysis", revision=0, category="口播")
                save(p)
                relay.notify(p, self.dest)
                if name == "stale":
                    save(dict(p, revision=1))
        rows = inbox.receive(self.root)
        self.assertEqual(rows["status"], "choose")
        self.assertEqual(len(rows["tasks"]), 2)
        def claim(_):
            try:
                return inbox.receive(self.root, rows["tasks"][0]["ticket"])["status"]
            except ValueError:
                return "lost"
        with ThreadPoolExecutor(max_workers=3) as pool:
            self.assertEqual(list(pool.map(claim,range(3))).count("claimed"), 1)
        self.assertEqual(inbox.receive(self.root)["status"], "claimed")
        self.assertEqual(inbox.receive(self.root)["status"], "empty")

    def test_foreground_wait_and_withdrawal(self):
        project = self.root / "film-demo"
        project.mkdir()
        command = [sys.executable, "-B", str(Path(inbox.__file__)), "next", str(self.root)]
        with project_at(project):
            note = dict(id="n", handled=False, stage="ideas", choice=0, scope="global", text="private feedback")
            save(dict(stage="ideas", revision=5, ideas=[{}, {}], notes=[note], scenes=[]))
            with director.edit(5) as p:
                director.event(p, dict(op="submitIdeas"))
            relay.notify(read(), self.dest)
            with director.edit(read()["revision"]) as p:
                director.event(p, dict(op="reopenIdeas"))
            self.assertEqual(inbox.receive(self.root)["status"], "empty")
            with subprocess.Popen(command+["--wait","6"], stdout=subprocess.PIPE, text=True) as proc:
                for _ in range(100):
                    if (self.root / ".sixultra-listener.lock").exists():
                        break
                    time.sleep(.02)
                self.assertEqual(json.loads(subprocess.check_output(command))["status"], "busy")
                with director.edit(read()["revision"]) as p:
                    director.event(p, dict(op="submitIdeas"))
                relay.notify(read(), self.dest)
                row = json.loads(proc.communicate(timeout=8)[0])
                self.assertEqual(row["status"], "claimed")
                self.assertIn("ideaSubmission", row["instruction"])
                self.assertNotIn("private feedback", row["instruction"])
                self.assertEqual(inbox.receive(self.root)["status"], "empty")

    def test_cover_recheck(self):
        project = self.root / "film-test"
        project.mkdir()
        with project_at(project):
            p = dict(stage="review",revision=8,active="v1",versions=[dict(id="v1",file="film.mp4")],
                     duration=4,video="film.mp4")
            save(p)
            (project / "film.mp4").write_bytes(b"clip")
            r = cover.request(dict(confirm=True,version="v1",ratio="3:4",title="test"),self.dest)
            self.assertEqual(r["status"],"local")
            save(dict(p,active="v2"))
            self.assertEqual(inbox.receive(self.root)["status"],"empty")
            save(p)
            self.assertIn(r["id"],inbox.receive(self.root)["instruction"])

    def test_manual_and_compatible(self):
        native = self.native / "user"
        native.mkdir()
        (native/"draft_info.json").write_bytes(b"non-json")
        self.assertEqual(jianying.compatibility()["state"],"different")
        server, folder, token, v = build_review(self.root)
        self.assertTrue(v["joins"])
        body = dict(id=v["id"], preview=v["preview"], token=v["manualReview"], confirmed=True)
        with self.assertRaises(ValueError):
            rough_chat.execute(folder,token,"finish",v["preview"],"no")
        with self.assertRaises(ValueError):
            rough_chat.approve(server,dict(body,confirmed=False))
        latest = rough_chat.execute(folder,token,"preview",manual=True)
        with self.assertRaises(ValueError):
            rough_chat.approve(server,body)
        body.update(token=latest["manualReview"],preview=latest["preview"])
        done = rough_chat.approve(server,body)
        self.assertEqual(done["reviewMode"],"user")
        self.assertIsNone(done["installedName"])
        self.assertTrue((folder/"draft.zip").is_file())
        self.assertTrue((folder/"粗剪字幕.srt").is_file())
        self.assertEqual(list(self.native.iterdir()), [native])
        with self.assertRaises(ValueError):
            rough_chat.approve(server,body)
        self.assertTrue(studio.compatible_cut(server,body)["ready"])
        self.assertTrue((folder/"rough.mp4").is_file())
        with patch("rough.render",side_effect=AssertionError):
            studio.compatible_cut(server,body)
        with self.assertRaises(ValueError):
            studio.compatible_cut(server,dict(body,preview="stale"))
        self.assertEqual((native/"draft_info.json").read_bytes(), b"non-json")
        self.assertFalse(list(self.root.glob("film-*")))
