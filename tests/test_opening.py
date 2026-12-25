"""Opening reminders cover the whole five seconds without grading the edit."""
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import audit
import compose


class OpeningTest(unittest.TestCase):
    empty = bytes(64 * 36 * 4)
    visible = b"\xff" * len(empty)

    def report(self, raw, sounds=(), cuts=(0, 2, 6), levels=()):
        scenes = [
            dict(id=str(i), start=a, end=b, kind="口播贴片", proof="ok")
            for i, (a, b) in enumerate(zip(cuts, cuts[1:]), 1)
        ]
        p = dict(duration=cuts[-1], fps="30/1", category="实操", scenes=scenes)
        parts = [dict(frames=round((s["end"] - s["start"]) * 30)) for s in scenes]
        cues = [dict(peak=t, gain=g) for t, g in sounds]
        pl = dict(signature="example", timeline=parts, sounds=cues)
        return audit.audit(p, pl, [], [], raw, levels)

    def test_masked_opening_even_with_loud_later_hit(self):
        raw = (self.empty + self.visible) * 10
        sounds = [(.2, .9), (.53, .63), (2.33, .8)]
        for second, warn in [(-14.6, True), (-14, True), (-5, False), (None, False)]:
            levels = [dict(at=t, deltaDb=db) for (t, _), db in zip(sounds, [-18.7, second, -4])]
            r = self.report(raw, sounds, levels=levels)
            self.assertEqual(r["opening"]["sfxVsSource"], levels)
            self.assertEqual([f["dimension"] for f in r["flags"]], ["声音同步"] if warn else [])
            self.assertNotIn("scores", r)

    def test_first_hit_after_two_seconds_prompts_listening(self):
        r = self.report((self.empty + self.visible) * 10, [(2, 1)])
        self.assertIn("首两秒", r["flags"][0]["message"])

    def test_no_source_or_muted_effect_removes_stale_comparison(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "opening-ab.wav"
            for audio, gain in [(False, 1), (True, 0)]:
                target.touch()
                pl = dict(sounds=[dict(time=0, gain=gain)])
                self.assertEqual(compose.opening_sound(dict(duration=1, audio=audio), pl, target), [])
                self.assertFalse(target.exists())

    def test_early_hit_then_static_across_cut(self):
        r = self.report(self.empty * 2 + self.visible * 18, [(0.5, .4)])
        self.assertEqual(r["dimensions"][0], "前五秒吸引力")
        self.assertEqual(len(r["dimensions"]), 8)
        self.assertEqual([(w["sid"], w["at"]) for w in r["flags"]], [("2", 2)])
        self.assertEqual(r["opening"]["sfxPeaks"], [0.5])
        self.assertNotIn("scores", r)

    def test_muted_peak_or_later_sound_does_not_count(self):
        r = self.report((self.empty + self.visible) * 10, [(0.3, 0), (5, .6)])
        self.assertEqual(r["opening"]["sfxPeaks"], [])
        self.assertEqual([f["dimension"] for f in r["flags"]], ["声音同步"])

    def test_short_video_has_no_invented_second_segment(self):
        r = self.report(self.empty * 2 + self.visible * 4, [(1.2, .5)], (0, 1.5))
        self.assertIsNone(r["opening"]["next3Change"])
        self.assertFalse(r["flags"])

    def test_five_seconds_remain_one_of_eight_required_checks(self):
        r = self.report((self.empty + self.visible) * 10, [(0.3, .4)])
        qa = dict(signature="example", notes="试听已完成", scores=[8] * 8,
                  evidence=list(r["dimensions"]))
        audit.verify(qa, r)
        qa["scores"][0] = 7.9
        with self.assertRaises(ValueError):
            audit.verify(qa, r)
