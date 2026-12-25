"""Exercise the director's product path locally, with no real projects or chat queue."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import compose
import director as d
import product
import relay


def demo(**values):
    return dict(dict(source="input/source.mp4", land=.75, hold=1, sound="音效"), **values)


def scene(**values):
    return dict(id="hero", start=0, end=2, beats=[[0, "选择"], [.75, "结果出现"]],
                demo=demo(**values), kind="素材包装", description="选择并展示结果",
                image="boards/hero.jpg", assets=[])


def project(**values):
    return dict(dict(category="产品展示", promoVersion=1, video="input/source.mp4",
                     audio=False, fps="30/1", scenes=[scene()], duration=2), **values)


class Product(unittest.TestCase):
    def test_dispatch_is_opt_in(self):
        for task in (*relay.TASKS, "trial"):
            self.assertIn("product.md", product.instruction(project(), task))
        for name in d.SLOTS:
            p = project(category=name, stage="analysis", revision=0)
            self.assertEqual("product.md" in relay.prompt(p), name == "产品展示")
            del p["promoVersion"]
            self.assertNotIn("product.md", relay.prompt(p))

    def test_ideas(self):
        a = dict(route="连续", hook="分镜展开", promise="同一条素材两种设计", anchor="播放头")
        product.check_ideas([dict(promo=a), dict(promo=dict(a, hook="双屏对照"))])
        for bad in [a, {}, dict(a, hook=" ", route="无")]:
            with self.assertRaises(ValueError):
                product.check_ideas([dict(promo=a), dict(promo=bad)])

    def test_hero_validation(self):
        p = project()
        product.check_board(p, str)
        for change in (dict(hold=0), dict(land=.55), dict(land=True), dict(hold=1.3),
                       dict(source="../private"), dict(sound="原声"), dict(hold=float("nan"))):
            with self.assertRaises(ValueError):
                product.check_board(project(scenes=[scene(**change)]), str)
        with self.assertRaises(ValueError):
            product.check_board(project(scenes=[]), str)
        s = dict(scene(source="待补"), need="录屏")
        p = project(scenes=[s])
        product.check_board(p, str)
        with self.assertRaises(ValueError):
            product.check_board(p, str, approving=True)
        s["assets"].append(dict(file="uploads/file.mov"))
        seen = []
        product.check_board(p, seen.append, approving=True)
        self.assertEqual(seen, ["uploads/file.mov"])
        s["demo"]["source"] = "input/product.png"
        p["proposal"] = dict(assets=[dict(kind="image",file="input/product.png")])
        product.check_board(p, str)
        p["proposal"]["assets"][0]["kind"] = "audio"
        with self.assertRaises(ValueError):
            product.check_board(p, str)

    def test_cut_offset_and_sound(self):
        clip = dict(scene(hold=.4), start=1, end=3)
        p = project(duration=3, scenes=[dict(id="a",start=0,end=1),clip])
        self.assertEqual(list(product.frames(p)), [51,52,53,58,63])
        raw = bytes(product.WIDTH*product.HEIGHT*24)
        def run(at, gain=1):
            pl = dict(signature="test", sounds=[dict(sid="hero", peak=at, gain=gain)])
            return product.measure(p, pl, raw)
        self.assertEqual(len(run(1.83)["flags"]), 1)
        self.assertEqual(len(run(1.831)["flags"]), 2)
        self.assertEqual(len(run(1.75,0)["flags"]), 2)
        clip["demo"].update(sound="留白", hold=1)
        self.assertFalse(run(2.0)["flags"])
        self.assertEqual(run(1.75)["demos"][0]["land"], 1.75)

    def test_static_and_busy(self):
        p = project(duration=10, scenes=[dict(scene(sound="留白"), end=10)])
        pl = dict(signature="test", sounds=[])
        black = bytes(product.WIDTH*product.HEIGHT)
        white = b"\xff"*len(black)
        flat = product.measure(p, pl, black*80)
        busy = product.measure(p, pl, (black+white)*40)
        self.assertEqual(flat["motionBySecond"], [0]*10)
        self.assertEqual(busy["motionBySecond"], [1]*10)
        self.assertIn("动效质量", [v["dimension"] for v in flat["flags"]])
        self.assertIn("手机可读性", [v["dimension"] for v in busy["flags"]])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg required")
    def test_workflow(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        p = tmp / "product"
        old = Path.cwd()
        self.addCleanup(os.chdir, old)
        os.chdir(tmp)
        compose.ff("-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=2", "demo.mp4")
        Path("demo.srt").write_text("1\n00:00:00,000 --> 00:00:01,600\n演示\n")
        subprocess.run([sys.executable, d.__file__, "init", p, "demo.mp4", "--category",
                        "产品展示", "--srt", "demo.srt"], capture_output=True, check=True)
        os.chdir(p)
        self.enterContext(d.project_at(p))
        self.assertTrue(product.enabled(d.read()))
        from PIL import Image
        def still(name, i):
            Image.new("RGB", (320,180), (i*16,20,10)).save(name)
            return name
        items = [dict(name=x, design="看选中项", images=[still(f"ideas/{x}{j}.png", i*6+j)
                      for j in range(6)], promo=dict(route="连续", hook=x, promise="两种方向",
                      anchor="选择条")) for i,x in enumerate(("展开","合并"))]
        d.save(items, "ideas.json")
        d.ideas("ideas.json", 0)
        with d.edit(1) as state:
            d.event(state, dict(op="choose", choice=1))
        still("boards/hero.jpg", 2)
        d.save([scene(hold=2)], "board.json")
        with self.assertRaises(ValueError):
            d.board("board.json", 2)
        self.assertEqual(d.read()["stage"], "directed")
        d.save([scene()], "board.json")
        d.board("board.json", 2)
        with d.edit(3) as state:
            d.event(state, dict(op="approve"))
        source = d.read()
        Path("shots/hero").mkdir()
        compose.ff("-i", source["video"], "-c:v", "qtrle", "shots/hero/layer.mov")
        compose.ff("-f", "lavfi", "-i", "sine=frequency=540:duration=0.1", "shots/hero/fx.wav")
        d.save([dict(file="fx.wav",at=.75,gain=.5)], "shots/hero/sounds.json")
        plan = compose.plan(source)
        compose.concat(source, plan)
        compose.proof(source, plan)
        metrics = d.read("proof/product.json")
        self.assertEqual(len(metrics["motionBySecond"]), 2)
        self.assertEqual(metrics["direction"]["hook"], "合并")
        self.assertGreater(metrics["audioDb"][0], metrics["audioDb"][1])
        self.assertEqual(d.read("proof/audit.json")["product"]["demos"], metrics["demos"])
        self.assertEqual(metrics["demos"][0]["nearestPeakMs"], 0)
        self.assertTrue(set(product.frames(source)) <= set(d.read("proof/beats.json")["frames"]))
        self.assertGreater(max(metrics["motionBySecond"]), 0)
        source["scenes"][0]["demo"]["hold"] = .5
        self.assertNotEqual(plan["signature"], compose.plan(source)["signature"])
        self.assertEqual(d.read()["stage"], "production")
