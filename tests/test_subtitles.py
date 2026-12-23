"""Isolated board state and real FFmpeg subtitle timing tests. No chat dispatch."""
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import compose
import director as d
import relay
import subtitles


class SubtitleTest(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        before = Path.cwd()
        os.chdir(root)
        self.addCleanup(os.chdir, before)
        self.enterContext(d.project_at(root))
        for name in ("cache", "proof", "reviews", "shots/01"):
            Path(name).mkdir(parents=True)
        Path("board.jpg").write_bytes(b"demo")
        shot = dict(id="01", kind="纯口播", start=0, end=2, locked=False, image="board.jpg")
        shot["proof"] = d.board_proof(shot)
        self.p = dict(stage="board", category="资讯", scenes=[shot], revision=4,
                      active=None, notes=[], versions=[], duration=2, width=360,
                      height=480, fps="30/1", audio=False, video="source.mp4",
                      cues=[dict(start=.25, end=.85, text="第一个示例"),
                            dict(start=1, end=1.75, text="第二个示例")])
        d.save(self.p)

    def test_board_edit_is_persistent_and_does_not_advance(self):
        self.assertNotIn("setSubtitles", relay.ACTIONS)
        with d.edit(4) as p:
            d.event(p, dict(op="setSubtitles", enabled=True))
        p = d.read()
        self.assertEqual((p["stage"], p["revision"], p["burnSubtitles"]), ("board", 5, True))
        self.assertIsNone(relay.task(p))
        self.assertEqual(p["scenes"], self.p["scenes"])
        with self.assertRaises(ValueError), d.edit(4):
            pass
        for extra in [dict(stage="review"), dict(stage="production"),
                      dict(boardSubmission={"revision": 5})]:
            with self.assertRaises(ValueError):
                d.event(dict(p, **extra), dict(op="setSubtitles", enabled=False))
        with self.assertRaises(ValueError):
            d.event(p, dict(op="setSubtitles", enabled="false"))
        d.event(p, dict(op="approve"))
        self.assertIn("已开启生成字幕", relay.prompt(p))
        self.assertIn("未开启生成字幕", relay.prompt(dict(p, burnSubtitles=False)))

    def test_wrap_gaps_and_trial_offset(self):
        class Font:
            getlength = staticmethod(len)
        events = subtitles.events(self.p["cues"], 100, 50, 190, Font, 12)
        self.assertEqual(events, [(0, ("第一个示例",)), (35, ()),
                                  (50, ("第二个示例",)), (125, ())])
        text = "足够长的一句示例，跨过三个不同时段。"*4
        many = subtitles.events([dict(start=0, end=8, text=text)], 30, 0, 240, Font, 10)
        self.assertTrue(all(len(lines)<=2 for _, lines in many))
        self.assertEqual("".join(line for _, lines in many for line in lines), text)
        self.assertIn("5.6", subtitles.lines_for("模型 Opus 5.6", Font, 8)[-1])
        with patch.object(subtitles, "font_path", side_effect=AssertionError):
            with subtitles.track(self.p) as inputs:
                self.assertEqual(inputs, [])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg required")
    def test_render_and_partial_trial(self):
        try:
            subtitles.font_path()
        except ValueError:
            self.skipTest("CJK font required")
        compose.ff("-f", "lavfi", "-i", "color=c=0x334455:s=360x480:r=30:d=2",
                   "-c:v", "libx264", self.p["video"])
        compose.ff("-f", "lavfi", "-i", "sine=frequency=440:duration=0.2",
                   "shots/01/tone.wav")
        d.save([dict(file="tone.wav", at=.3)], "shots/01/sounds.json")
        p = dict(self.p, stage="production")
        without = compose.plan(p)
        p["burnSubtitles"] = True
        d.save(p)
        pl = compose.plan(p)
        self.assertNotEqual(without["signature"], pl["signature"])
        self.assertEqual(without["timeline"], pl["timeline"])
        compose.concat(p, pl)
        # Exercise the real encoder and edition publication in an isolated temporary directory.
        for name in ("qa", "audit", "beats"):
            d.save(dict(signature=pl["signature"]), "proof/"+name+".json")
        with patch.object(compose.audit, "verify"):
            compose.render(p, pl)
        version = d.active(d.read())
        self.assertTrue(version["burnSubtitles"])
        self.assertTrue(d.info(version["file"])["audio"])

        def visible(path):
            raw = compose.ff("-i", path, "-vf", "crop=iw:ih/3:0:2*ih/3,scale=90:40",
                             "-pix_fmt", "gray", "-f", "rawvideo", "-")
            return [max(raw[i:i+3600]) > 130 for i in range(0, len(raw), 3600)]

        full = visible(version["file"])
        self.assertEqual([full[i] for i in (0, 12, 28, 38, 56)], [False, True, False, True, False])
        for enabled in (True, False):
            compose.composite(dict(p, burnSubtitles=enabled), pl, "cache/all.txt", "null",
                              ["-t", 1, "-c:v", "libx264", "excerpt.mp4"], start=.5, duration=1)
            self.assertEqual(visible("excerpt.mp4"), full[15:45] if enabled else [False]*30)
        self.assertFalse(list(Path("cache").glob("captions-*")))
