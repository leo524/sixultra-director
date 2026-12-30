import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import miniature
import relay
import studio


class Miniature(unittest.TestCase):
    example = dict(method="微缩世界", subject="轨道", action="分流", result="留下原稿", camera="跟拍", slot=2)

    def test_default_and_categories(self):
        self.assertEqual(miniature.choice({}), "auto")
        for value in ["arbitrary", "", None, [], {}]:
            with self.assertRaises(ValueError):
                studio.start(None, dict(packaging=value))
        for category in studio.SLOTS:
            p = dict(category=category, stage="analysis", revision=0)
            self.assertNotIn("miniature", relay.prompt(p))
            p["packaging"] = "miniature"
            for stage in ("analysis", "directed", "production"):
                p["stage"] = stage
                self.assertIn("references/miniature.md", relay.prompt(p))
            for stage in ("ideas", "board", "trial", "review"):
                self.assertIn("references/miniature.md", miniature.instruction(p, stage))

    def test_proposals(self):
        x = self.example
        miniature.check_ideas([dict(miniature=x), dict(miniature=dict(x, action="归档"))])
        for other in [x, dict(x, slot=7, action="翻页"), {}, dict(x, method="文字", action="飞入")]:
            with self.assertRaises(ValueError):
                miniature.check_ideas([dict(miniature=x), dict(miniature=other)])

    def test_storyboard(self):
        shot = dict(id="03", kind="原创动画", miniature=self.example, beats=[[0,"分流"],[1,"落幅"]])
        miniature.check_board([dict(kind="纯口播"), shot])
        for change in [dict(kind="口播贴片"), dict(beats=[]), dict(beats=shot["beats"][::-1]),
                       dict(miniature=dict(self.example, camera=""))]:
            with self.assertRaises(ValueError):
                miniature.check_board([dict(shot, **change)])
        with self.assertRaises(ValueError):
            miniature.check_board([dict(kind="纯口播")])
