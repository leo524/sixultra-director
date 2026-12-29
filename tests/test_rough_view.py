"""The workbench reads snapshots, never mutates or schedules an edit."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from director import save
import rough
import rough_view


class RoughView(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.work = self.folder / "analysis"
        self.work.mkdir()
        self.clip = self.folder / "clip.mov"
        self.clip.write_bytes(b"original")
        self.source = rough.identify(self.clip)
        self.state = dict(engine="chat", stage="editing", seconds=7)
        save([[.3, .7, "说法"], [1, 2, "说法"]], self.work / "words.json")
        save([dict(ids=[0, 1], context=["private"])], self.work / "hints.json")
        self.publish()

    def publish(self):
        save(dict(self.state, source=self.source), self.folder / "job.json")

    def test_does_not_infer_cuts_from_hints(self):
        self.assertEqual(rough_view.source(self.folder, self.state), self.clip)
        result = rough_view.snapshot(self.folder, self.state)
        self.assertEqual(result["pairs"], [[0, 1]])
        self.assertNotIn("cuts", result)
        self.assertNotIn("source", result)
        self.assertNotIn("private", str(result))
        self.assertEqual(len(list(self.work.iterdir())), 2)

    def test_frame_accurate_ranges_and_committed_version(self):
        plan = dict(source=self.source, cuts=[
            dict(start=0, end=.24, enabled=True, reason="停顿"),
            dict(start=.24, end=1.04, enabled=True, reason="重复"),
            dict(start=3, end=4, enabled=False, reason="忽略")])
        save(plan, self.work / "plan.json")
        timeline = dict(source=self.source, fps="25", removedFrames=[[0, 26]],
                        cues=[dict(start=0, end=1, text="校正")])
        save(timeline, self.work / "timeline.json")
        self.state.update(stage="checking", preview="v1")
        self.publish()
        result = rough_view.snapshot(self.folder, self.state)
        self.assertEqual(result["cuts"], [[0, 1.04, "停顿 / 重复"]])
        self.assertEqual(result["cues"], [[0, 1, "校正"]])
        self.assertNotIn("pairs", result)
        self.assertNotIn(str(self.folder), str(result))
        with self.assertRaises(ValueError):
            rough_view.snapshot(self.folder, dict(self.state, preview="v2"))

    def test_block_invalid_assets_and_unbounded_reads(self):
        path = self.work / "audio.f32"
        path.write_bytes(bytes(64))
        for bad in (None, "bytes=0-", "bytes=0-3200000", "bytes=8-4"):
            with self.assertRaises(ValueError):
                rough_view.samples(self.folder, self.state, bad)
        self.assertEqual(rough_view.samples(self.folder, self.state, "bytes=0-63"), path)
        path.unlink()
        path.symlink_to(self.clip)
        with self.assertRaises(ValueError):
            rough_view.samples(self.folder, self.state, "bytes=0-63")
        self.clip.write_bytes(b"changed source file")
        with self.assertRaises(ValueError):
            rough_view.source(self.folder, self.state)

    def test_confirmed_waiting_only_exposes_own_clip(self):
        busy = dict(self.state, stage="chat", relayStatus="queued")
        self.assertEqual(rough_view.source(self.folder, busy), self.clip)
        with self.assertRaises(ValueError):
            rough_view.snapshot(self.folder, busy)
        with self.assertRaises(ValueError):
            rough_view.samples(self.folder, busy, "bytes=0-5")
        with self.assertRaises(ValueError):
            rough_view.source(self.folder, dict(busy, error="stopped"))

    def test_wait_until_data_is_available(self):
        for stage in ("pending", "chat", "error"):
            with self.assertRaises(ValueError):
                rough_view.source(self.folder, dict(self.state, stage=stage))
        busy = dict(self.state, stage="transcribing")
        with self.assertRaises(ValueError):
            rough_view.snapshot(self.folder, busy)
