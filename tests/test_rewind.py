import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import director as d
import relay
import rewind


class RewindTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.enterContext(d.project_at(self.base))
        for path in ("boards/a.jpg", "ideas/b.jpg", "shots/01/sticker.html",
                     "proof/output.json", "reviews/v.mp4", "input/captions.srt"):
            dest = self.base / path
            dest.parent.mkdir(parents=True)
            dest.write_text(path)
        shot = dict(id="01", locked=True, image="boards/a.jpg", assets=["img"])
        shot["proof"] = d.board_proof(shot)
        d.save(dict(title="demo", revision=9, stage="review", selected=1,
                    ideas=[{}, {}], active="v", versions=[dict(id="v")], scenes=[shot],
                    generateBgm=True, burnSubtitles=False, sfxDensity="low",
                    notes=[dict(id=n, stage=n, handled=n != "review")
                           for n in ["ideas","board","review"]]))

    def act(self, op="rollback", revision=None, **kw):
        state = d.read()
        with d.edit(state["revision"] if revision is None else revision) as p:
            event = {"op":op, "from":state["stage"], "confirmed":True, **kw}
            d.event(p, event)
        return d.read()

    def undo(self):
        return self.act("undoRollback", id=d.read()["stageReturn"]["id"])

    def test_review_to_board_and_reapprove(self):
        original = d.read()
        q = self.act(target="board")
        self.assertEqual(q["scenes"], original["scenes"])
        self.assertEqual(q["notes"], original["notes"][:2])
        self.assertTrue(q["generateBgm"])
        self.assertFalse(q["active"])
        self.assertFalse(q["versions"])
        self.assertIsNone(relay.task(q))
        self.assertEqual(self.act("approve")["stage"], "production")
        self.assertTrue(d.file("reviews/v.mp4").exists())

    def test_direct_to_ideas_preserves_archive_and_isolates_next_shots(self):
        q = self.act(target="ideas")
        archive = rewind.archive_path(q["stageReturn"]["id"])
        self.assertIsNone(q["selected"])
        self.assertFalse(q["scenes"])
        self.assertEqual(q["stageReturn"]["choice"], 1)
        self.assertEqual(len(q["notes"]), 1)
        self.assertTrue((archive/"boards/a.jpg").exists())
        self.assertTrue(d.file("input/captions.srt").exists())
        self.assertEqual(self.act("choose", choice=0)["stage"], "directed")
        self.assertFalse((self.base/"shots/01/sticker.html").exists())
        self.assertTrue((archive/"shots/01/sticker.html").exists())
        self.assertTrue((archive/"proof/output.json").exists())

    def test_chain_and_undo(self):
        saved = d.read()
        self.act(target="board")
        self.assertEqual(self.act(target="ideas")["stage"], "ideas")
        self.assertEqual(self.undo()["stage"], "board")
        self.assertEqual(self.undo(), dict(saved, revision=13))
        self.assertFalse({"rollback","undoRollback"} & relay.ACTIONS)

    def test_old_or_unconfirmed_or_forward_request_rejected(self):
        for params in [{"confirmed":False}, {"revision":5}, {"from":"board"}]:
            with self.assertRaises(ValueError):
                self.act(target="ideas", **params)
        self.assertEqual(d.read()["revision"], 9)
        q = self.act(target="board")
        with self.assertRaises(ValueError):
            self.act(target="review")
        with self.assertRaises(ValueError):
            self.act("undoRollback",id="wrong")
        self.act("setBgm",enabled=False)
        self.assertNotIn("stageReturn",d.read())
        with self.assertRaises(ValueError):
            self.act("undoRollback",id=q["stageReturn"]["id"])

    def test_submitted_and_running(self):
        p = d.read()
        d.save(dict(p, reviewSubmission={"revision":9}))
        with self.assertRaises(ValueError):
            self.act(target="ideas")
        d.save(p)
        with patch("cover.history",return_value=[{"stage":"sampling"}]):
            with self.assertRaises(ValueError):
                self.act(target="ideas")
        d.save(dict(p,stage="directed",selected=1,active=None,versions=[],scenes=[]))
        for status in ["queued","sending","unknown"]:
            d.save(dict(stage="directed",revision=9,status=status),relay.RECEIPT)
            with self.assertRaises(ValueError):
                self.act(target="ideas")
        d.save(dict(stage="directed",revision=9,status="offline"),relay.RECEIPT)
        self.assertEqual(self.act(target="ideas")["stage"], "ideas")

    def test_failed_snapshot_does_not_change_state(self):
        original = d.read()
        with patch("rewind.shutil.copytree",side_effect=OSError("full")):
            with self.assertRaises(OSError):
                self.act(target="ideas")
        self.assertEqual(d.read(),original)
