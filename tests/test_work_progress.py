"""A meter observes only the selected job, and never publishes it."""
import os
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from director import project_at, save
import work_progress as meter


class WorkProgress(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.enterContext(project_at(self.root))
        self.p = dict(stage="production", revision=3, duration=10, fps="30/1",
                      scenes=[dict(id="01", end=4, kind="口播贴片"),
                              dict(id="02", end=10, kind="素材包装")])

    def record(self, **changes):
        record = dict(phase="layers", revision=3, pid=os.getpid(),
                      project=self.root.name, sid="02", done=120, total=200)
        record.update(changes)
        save(record, meter.marker(self.p))
        return meter.progress(self.p)

    def test_project_revision_and_shot_isolation(self):
        for bad in (dict(project="other"), dict(revision=2), dict(sid="03"),
                    dict(done=202), dict(total=0)):
            self.assertEqual(self.record(**bad)["percent"], 0)
        self.assertEqual(self.record()["percent"], 40)
        self.assertEqual(self.record()["sid"], "02")
        self.assertEqual(self.record(phase="proof")["percent"], 50)
        self.assertEqual(self.record(phase="proofed")["percent"], 63)
        self.assertIsNone(self.record(phase="failed")["percent"])

    def test_only_existing_sources_in_this_project(self):
        shots = self.root / "shots"
        (shots / "01").mkdir(parents=True)
        (shots / "01/index.html").write_text("layer")
        (shots / "02").symlink_to(shots / "01")
        self.assertEqual(meter.progress(self.p)["percent"], 12)
        self.assertEqual(meter.progress(self.p)["percent"], 12)
        (shots / "02").unlink()
        (shots / "02").mkdir()
        (shots / "02/layer.mov").write_bytes(b"layer")
        self.assertEqual(meter.progress(self.p)["percent"], 25)

    def test_encoding_reports_only_complete_lines_and_waits_for_publish(self):
        with meter.encode_meter(self.p) as flags:
            log = Path(flags[1])
            log.write_text("frame=150\nprogress=continue\nframe=23")
            self.assertEqual(meter.progress(self.p)["percent"], 87)
            self.assertEqual(meter.progress(self.p)["sid"], "02")
            log.write_text("frame=300\nprogress=end\n")
            self.assertEqual(meter.progress(self.p)["percent"], 99)
        self.assertFalse(log.exists())
        self.assertEqual(meter.progress(self.p)["percent"], 99)
        self.assertFalse((self.root / "project.json").exists())

    def test_review_does_not_pollute_production(self):
        with meter.encode_meter(dict(self.p, stage="review")) as flags:
            self.assertEqual(flags, [])
        self.assertFalse(meter.marker(self.p).exists())


class WaitingProgress(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.enterContext(project_at(self.root))
        self.receipt = dict(started=1000,status="queued")

    def touch(self, name, at=1100):
        f = self.root/name
        f.parent.mkdir(exist_ok=True,parents=True)
        f.write_text("x")
        os.utime(f,(at,at))

    def stage(self, name):
        return meter.task(dict(stage=name), self.receipt)

    def test_framing_counts_and_old_files(self):
        self.touch("boards/old.jpg",999)
        self.touch("board.json",998)
        self.assertEqual(self.stage("directed")["percent"],5)
        for n in range(3):
            self.touch(f"boards/ar-abc-01-0123456789ab-{n}.jpg")
        progress=self.stage("directed")
        self.assertIn("1 镜", progress["label"])
        self.assertTrue(progress["estimated"])
        self.touch("boards/abc-01.png")
        self.assertGreater(self.stage("directed")["percent"],progress["percent"])
        self.touch("work/v4-manifest.json")
        self.assertEqual(self.stage("directed")["percent"],95)
        self.receipt["started"]=1200
        self.assertEqual(self.stage("directed")["percent"],5)

    def test_proposals_and_revisions_never_publish_by_prediction(self):
        self.touch("work/prep.py")
        for n in range(13):
            self.touch(f"ideas/{n}.jpg")
        for phase in ["analysis","ideas","board","review"]:
            self.assertLess(self.stage(phase)["percent"],100)
        self.touch("shots/01/index.html")
        self.assertEqual(self.stage("review")["percent"],45)
        self.touch("proof/qa.json")
        self.assertEqual(self.stage("review")["percent"],70)
        self.touch("reviews/one.mp4")
        self.assertEqual(self.stage("review")["percent"],90)
        self.receipt["status"]="waiting"
        self.assertEqual(self.stage("review")["percent"],0)

    def test_rough_and_cover(self):
        for engine in ["chat","other"]:
            nums=[meter.cut_percent(dict(engine=engine,stage=s,autoInstall=True,percent=45))
                  for s in ["chat","transcribing","drafting","installing","ready"]]
            self.assertEqual(sorted(set(nums)),nums)
            self.assertEqual(nums[-1],100)
        self.assertEqual([meter.cover_percent(k) for k in ("queued","sampling","choosing","designing","ready")],
                         [0,15,35,60,100])

    def test_trial_counts_selected_only(self):
        p=dict(scenes=[dict(id=s,kind="动效") for s in ["a","b","c"]])
        self.touch("shots/a/index.html")
        self.touch("shots/b/index.html")
        self.touch("shots/c/index.html",999)
        self.assertEqual(meter.trial_progress(p,dict(first=1,last=2),1000)["percent"],40)
