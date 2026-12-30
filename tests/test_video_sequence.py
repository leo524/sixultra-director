"""Local-only sequence tests. Never enqueue a real job."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import RLock
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import director
import relay
import rough
import rough_studio
import studio
import video_sequence as seq


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "needs FFmpeg")
class Sequences(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.server = SimpleNamespace(projects=self.root, staging=self.root / "staging",
                                      library=self.root / "lib", dest=None)
        self.server.staging.mkdir()
        self.server.library.mkdir()

    def part(self, color, size="160x90", rate=25, voice=True):
        key = uuid.uuid4().hex
        folder = self.server.staging / key
        folder.mkdir()
        src = folder / "clip.mp4"
        cmd = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
               f"color=c={color}:s={size}:r={rate}:d=1"]
        if voice:
            cmd += ["-f", "lavfi", "-i", "sine=duration=1"]
        subprocess.run(cmd + ["-c:v", "libx264", "-pix_fmt", "yuv420p", src], check=True)
        director.save(dict(filename=color+".mp4", **director.info(src)), folder/"video.json")
        return key

    def color(self, video, t):
        return subprocess.check_output(["ffmpeg", "-v", "error", "-ss", str(t), "-i", video,
            "-frames:v", "1", "-vf", "crop=10:10,scale=1:1", "-pix_fmt", "rgb24",
            "-f", "rawvideo", "-"])

    def finished_cut(self):
        key = self.part("red")
        folder = self.root / ("rough-" + key)
        (self.server.staging / key).rename(folder)
        src = folder / "clip.mp4"
        analysis = folder / "analysis"
        analysis.mkdir()
        plan = dict(category="口播", media=director.info(src), source=rough.identify(src),
                    cues=[dict(start=.52, end=.92, text="已校对")],
                    cuts=[dict(start=0, end=.4, enabled=True)])
        director.save(plan, analysis / "plan.json")
        director.save(rough.timeline(plan), analysis / "timeline.json")
        director.save(dict(id=key, title="测试 · 粗剪", stage="ready", duration=.6, captions=1),
                      folder / "job.json")
        return key, folder

    def test_video_mention_keeps_original_after_join_and_staging_cleanup(self):
        red, blue = self.part("red"), self.part("blue")
        proposal = dict(text="第二段 @【红色】", mentions={"@【红色】": red})
        opts = dict(token=blue, tokens=[blue, red], title="顺序", category="口播",
                    proposal=proposal, srt="1\n00:00:00,100 --> 00:00:00,800\n测试\n")
        expected = seq.clip(self.server.staging / red).read_bytes()
        folder = self.root / studio.start(self.server, opts)["url"].split("/")[2]
        data = director.read(folder / "project.json")
        item, = data["proposal"]["assets"]
        self.assertEqual((item["sourceIndex"], item["name"]), (2, "red.mp4"))
        self.assertEqual(data["proposal"]["mentions"]["@【红色】"], item["file"])
        self.assertEqual((folder / item["file"]).read_bytes(), expected)
        self.assertFalse((self.server.staging / red).exists())
        self.assertIn("sourceIndex", relay.prompt(data))

    def test_single_clip_mention_reuses_source_and_rejects_unlisted_clip(self):
        key, other = self.part("red"), self.part("blue")
        opts = dict(token=key, tokens=[key], title="单段", category="口播",
                    proposal=dict(text="@【视频】", mentions={"@【视频】": other}),
                    srt="1\n00:00:00,100 --> 00:00:00,800\n测试\n")
        with self.assertRaisesRegex(ValueError, "重新 @"):
            studio.start(self.server, opts)
        self.assertTrue((self.server.staging / other).is_dir())
        opts["proposal"]["mentions"]["@【视频】"] = key
        folder = self.root / studio.start(self.server, opts)["url"].split("/")[2]
        data = director.read(folder / "project.json")
        self.assertEqual(data["proposal"]["mentions"]["@【视频】"], data["video"])
        self.assertTrue((folder / data["video"]).is_file())

    def test_strategy_persists_through_status_and_prompts(self):
        for name, category in [("智能导演", "智能导演"), ("人物主导", "口播"),
                               ("视觉叙事", "视觉叙事"), ("演示主导", "实操"), ("商业宣传", "产品展示")]:
            with self.subTest(name=name):
                result = studio.start(self.server, dict(token=self.part("blue"), category="口播",
                    strategy=name, title="策略测试", packaging="miniature",
                    srt="1\n00:00:00,100 --> 00:00:00,800\n现场\n"))
                path = self.root / result["url"].split("/")[2]
                data = director.read(path / "project.json")
                status = json.loads(subprocess.check_output(
                    [sys.executable, "-B", director.__file__, "status", path]))
                for p in (data, status):
                    self.assertEqual((p["strategy"], p["category"]), (name, category))
                    self.assertEqual(len(p["slots"]), 6)
                    self.assertEqual(bool(p.get("promoVersion")), name == "商业宣传")
                for stage in ("analysis", "directed", "production"):
                    text = relay.prompt(dict(data, stage=stage))
                    self.assertIn("「" + name + "」", text)
                    self.assertIn("references/strategy.md", text)
                    self.assertIn("references/miniature.md", text)

    def test_strategy_from_cut_only_on_creation(self):
        key, _ = self.finished_cut()
        with patch.object(relay, "notify"):
            first = studio.package_cut(self.server, dict(id=key, strategy="演示主导"))
            again = studio.package_cut(self.server, dict(id=key, strategy="人物主导"))
        self.assertEqual(first["url"], again["url"])
        data = director.read(self.root / first["url"].split("/")[2] / "project.json")
        self.assertEqual((data["strategy"], data["category"]), ("演示主导", "实操"))

    def test_legacy_and_unrecognized_strategy(self):
        for value in ["", "unknown", [], {}, False]:
            with self.assertRaises(ValueError):
                studio.start(None, dict(strategy=value))
        self.assertNotIn("strategy.md", relay.prompt(dict(category="口播", stage="analysis", revision=0)))

    def test_miniature_from_cut_and_upload(self):
        key, _ = self.finished_cut()
        with patch.object(relay, "notify"):
            cut = studio.package_cut(self.server, dict(id=key, packaging="miniature"))
        normal = studio.start(self.server, dict(token=self.part("blue"), category="资讯",
            title="手法测试", packaging="miniature", srt="1\n00:00:00,100 --> 00:00:00,800\n现场\n"))
        for item, typ in [(cut, "口播"), (normal, "资讯")]:
            path = self.root / item["url"].split("/")[2]
            p = director.read(path / "project.json")
            self.assertEqual((p["category"], p["packaging"]), (typ, "miniature"))
            self.assertIn("references/miniature.md", relay.prompt(p))

    def test_package_cut_once_and_reopen_from_desktop(self):
        key, folder = self.finished_cut()
        original = (folder / "job.json").read_bytes()
        self.server.dest = ("stub", "stub")
        with patch.object(relay, "send", return_value="queued") as send:
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(lambda _:studio.package_cut(self.server, {"id":key}), range(2)))
            self.assertEqual(results[0], results[1])
            send.assert_called_once()
            project = next(self.root.glob("film-*"))
            data = director.read(project / "project.json")
            self.assertEqual(data["stage"], "analysis")
            self.assertEqual(data["category"], "口播")
            self.assertFalse(data["autoSrt"])
            self.assertEqual(data["title"], "测试 · 特效包装")
            self.assertAlmostEqual(data["duration"], .6)
            self.assertTrue(data["audio"])
            self.assertEqual(data["cues"],[dict(id=1,start=.12,end=.52,text="已校对")])
            self.assertEqual(studio.cut_project(self.server, director.read(folder/"job.json")), results[0]["url"])
            data.update(stage="ideas", revision=1)
            director.save(data, project / "project.json")
            self.server.desktop = SimpleNamespace(chosen={}, lock=RLock(), submit=self.fail)
            self.assertEqual(studio.package_cut(self.server, {"id":key}), results[0])
            self.assertEqual(director.read(project/"project.json")["revision"], 1)
            self.assertEqual(len(list(self.root.glob("film-*"))), 1)
            self.assertEqual((folder/"job.json").read_bytes(), original)

    def test_package_cut_protects_unfinished_changed_and_failed_jobs(self):
        key, folder = self.finished_cut()
        job = director.read(folder / "job.json")
        with patch.object(relay, "notify") as notify:
            for body in (dict(id="../other"),dict(id=key,preview="old")):
                with self.assertRaises(ValueError):
                    studio.package_cut(self.server,body)
            director.save(dict(job,stage="checking"), folder/"job.json")
            with self.assertRaises(ValueError):
                studio.package_cut(self.server,dict(id=key))
            director.save(job,folder/"job.json")
            with patch.object(rough,"render",side_effect=ValueError("render")):
                with self.assertRaisesRegex(ValueError,"render"):
                    studio.package_cut(self.server,dict(id=key))
            (folder/"clip.mp4").write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError,"原片"):
                studio.package_cut(self.server,dict(id=key))
            notify.assert_not_called()
        self.assertFalse(list(self.root.glob("film-*")))

    def test_mov_metadata_without_codec_name_requires_normalization(self):
        probe = b'{"streams":[{"codec_name":"hevc"},{"codec_name":"pcm_s16le"},{"codec_type":"data","codec_tag_string":"mebx"}]}'
        with patch.object(subprocess, "check_output", return_value=probe):
            self.assertFalse(seq.can_copy([Path("clip.mov")]))

    def test_rough_pending_stale_order_and_single_dispatch(self):
        red, blue = self.part("red"), self.part("blue")
        first = seq.pending(self.server, dict(tokens=[red, blue]), rough_studio.safe_title)
        folder = self.root / ("rough-" + first["id"])
        self.assertFalse(folder.exists())
        body = dict(id=first["id"], revision=first["revision"], confirmed=True)
        updated = seq.pending(self.server, dict(body, tokens=[blue, red]), rough_studio.safe_title)
        with self.assertRaises(ValueError):
            rough_studio.confirm(self.server, body)
        self.assertFalse(folder.exists())
        body.update(revision=updated["revision"], roughBrief="保留第二段的操作过程")
        with patch("relay.destination", return_value="mock"), patch("relay.send", return_value="queued") as send:
            rough_studio.confirm(self.server, body)
            rough_studio.confirm(self.server, body)
            send.assert_called_once()
        src = seq.clip(folder)
        self.assertEqual(rough_studio.status(folder)["roughBrief"], body["roughBrief"])
        self.assertGreater(self.color(src, .5)[2], 230)
        self.assertGreater(self.color(src, 1.5)[0], 230)
        self.assertAlmostEqual(director.info(src)["duration"], 2, places=1)

    def test_style_mixed_formats_full_srt_and_failure_recovery(self):
        a, b = self.part("blue", "90x160", 30, False), self.part("red")
        opts = dict(token=a, tokens=[a,b], category="口播", title="合并测试",
                    srt="1\n00:00:03,000 --> 00:00:04,000\n超时\n")
        with self.assertRaises(ValueError):
            studio.start(self.server, opts)
        for token in [a,b]:
            self.assertTrue(seq.clip(self.server.staging/token).exists())
        opts.update(srt="1\n00:00:01,100 --> 00:00:01,900\n第二段\n")
        result = studio.start(self.server, opts)
        dest = self.root / result["url"].split("/")[2]
        source = dest / "input/source.mp4"
        meta = director.info(source)
        self.assertEqual((meta["width"], meta["height"]), (90,160))
        self.assertTrue(meta["audio"])
        self.assertAlmostEqual(meta["duration"], 2, places=1)
        self.assertGreater(self.color(source, 1.5)[0], 230)
        self.assertEqual(director.read(dest / "project.json")["cues"][0]["text"], "第二段")

    def test_bad_batch_rejected_before_input_is_consumed(self):
        key = self.part("red")
        mute = self.part("blue", voice=False)
        for tokens in ([], ["../"], [key,key], [key,mute]):
            with self.assertRaises(ValueError):
                seq.pending(self.server, dict(tokens=tokens), rough_studio.safe_title)
        self.assertTrue(seq.clip(self.server.staging/key).is_file())
        self.assertFalse(list(self.server.staging.glob("*/pending.json")))
