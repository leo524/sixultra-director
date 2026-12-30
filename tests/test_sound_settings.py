"""Sound settings, independent tracks and trial offsets. No chat or music service calls."""
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import compose
import director as d
import preview
import relay


class SoundSettings(unittest.TestCase):
    def setUp(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(folder)
        self.enterContext(d.project_at(folder))
        for name in ("cache", "audio", "shots/01", "reviews", "proof"):
            Path(name).mkdir(parents=True)
        Path("board.jpg").write_bytes(b"test")
        shot = dict(id="01", start=0, end=3, kind="纯口播", locked=False, image="board.jpg")
        shot["proof"] = d.board_proof(shot)
        self.p = dict(stage="board", revision=2, active=None, category="资讯",
                      notes=[], versions=[], scenes=[shot], duration=3, fps="30/1",
                      width=360, height=240, video="source.mp4", audio=False, cues=[])

    def test_board_controls(self):
        p = self.p
        spec = dict(mode="opening", revision=2)
        before = preview.select(p, spec)
        for op in ("setBgm", "setSfxDensity"):
            self.assertNotIn(op, relay.ACTIONS)
            for extra in (dict(stage="production"), dict(stage="review"), dict(boardSubmission={"revision":2})):
                with self.assertRaises(ValueError):
                    d.event(dict(p, **extra), dict(op=op, enabled=True, density="high"))
        for action in (dict(op="setBgm", enabled="false"), dict(op="setSfxDensity", density="loud")):
            with self.assertRaises(ValueError):
                d.event(p, action)
        d.event(p, dict(op="setBgm", enabled=True))
        d.event(p, dict(op="setSfxDensity", density="high"))
        self.assertEqual(p["stage"], "board")
        self.assertIsNone(relay.task(p))
        self.assertNotEqual(preview.key_for(before), preview.key_for(preview.select(p, spec)))
        d.event(p, dict(op="approve"))
        self.assertIn("高频", relay.prompt(p))
        self.assertIn("audio/bgm.wav", relay.prompt(p))
        self.assertIn("正常", relay.prompt(dict(p, sfxDensity="normal")))
        self.assertIn("不新增背景音乐", relay.prompt(dict(p, generateBgm=False)))
        with self.assertRaisesRegex(ValueError, "bgm.wav"):
            compose.plan(p)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg required")
    def test_desktop_proof_reuses_the_exact_mix_for_review(self):
        p=dict(self.p,stage="production",audio=True,generateBgm=True)
        compose.ff("-f","lavfi","-i","color=s=360x240:r=30:d=3",
                   "-f","lavfi","-i","sine=frequency=480:duration=3","-c:v","libx264","-c:a","aac",p["video"])
        compose.ff("-f","lavfi","-i","sine=frequency=120:duration=3","audio/bgm.wav")
        compose.ff("-f","lavfi","-i","sine=frequency=800:duration=0.1","shots/01/fx.wav")
        d.save([dict(file="fx.wav",at=.5)],"shots/01/sounds.json")
        pl=compose.plan(p)
        compose.concat(p,pl)
        with patch.dict(os.environ,SIXULTRA_MIX_RECORD=str(Path.cwd()/"record"),SIXULTRA_RENDER_PROJECT="test"):
            compose.proof(p,pl)
            master=compose.desktop_master(p,pl)
            before=master.stat().st_ino
            heard=d.digest(["proof/listen.wav"])
            compose.proof(p,pl)
            self.assertEqual(master.stat().st_ino,before)
            self.assertEqual(d.digest(["proof/listen.wav"]),heard)
            with patch.object(compose,"ff",wraps=compose.ff) as ff:
                self.assertTrue(compose.composite(p,pl,"cache/all.txt","null",["-t",3,"review.mp4"]))
                self.assertIn(str(master),list(map(str,ff.call_args.args)))
                self.assertNotIn("sidechaincompress",str(ff.call_args.args))
            self.assertTrue(d.info("review.mp4")["audio"])
            for f in (Path(p["video"]),Path("audio/bgm.wav"),Path(pl["sounds"][0]["file"]),master):
                data=f.read_bytes()
                f.write_bytes(data+b"x")
                with self.assertRaises(ValueError):
                    compose.desktop_master(p,pl)
                f.write_bytes(data)
            pl["sounds"][0]["gain"]+=.01
            with self.assertRaises(ValueError):
                compose.desktop_master(p,pl)
            compose.proof(p,pl)
            self.assertNotEqual(heard,d.digest(["proof/listen.wav"]))

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg required")
    def test_sound_layers_and_mix(self):
        p = dict(self.p, stage="production")
        compose.ff("-f", "lavfi", "-i", "color=c=0x375086:s=360x240:r=30:d=3",
                   "-f", "lavfi", "-i", "anoisesrc=duration=3:amplitude=0.1",
                   "-c:v", "libx264", "-c:a", "aac", p["video"])
        compose.ff("-f", "lavfi", "-i", "anoisesrc=duration=0.1:amplitude=0.1", "shots/01/fx.wav")
        d.save([dict(file="fx.wav", at=at, **tier) for at,tier in
                [(.2,{}),(.6,dict(tier="key")),(1,dict(tier="main")),(1.8,dict(tier="detail"))]],
               "shots/01/sounds.json")
        plans = [compose.plan(dict(p, sfxDensity=v)) for v in ["low","normal","high"]]
        self.assertEqual([len(a["sounds"]) for a in plans], [2,3,4])
        self.assertEqual(len(set(a["signature"] for a in plans)), 3)
        compose.ff("-f", "lavfi", "-i", "anoisesrc=duration=0.9:amplitude=0.1", "-ac", 2, "audio/bgm.wav")
        self.assertIsNone(compose.plan(p)["music"])
        p.update(generateBgm=True, sfxDensity="normal")
        pl = compose.plan(p)
        self.assertNotEqual(pl["signature"], plans[1]["signature"])
        compose.concat(p, pl)
        self.assertTrue(compose.composite(p,pl,"cache/all.txt","null",["-t",1,"partial.mp4"],
                                          start=1.5,duration=1,sounds=[]))
        self.assertAlmostEqual(d.info("partial.mp4")["duration"],1,delta=.1)
        raw = compose.ff("-i","partial.mp4","-f","s16le","-")
        self.assertTrue(any(raw))
        p.update(audio=True)
        d.save(p)
        for name in ["qa","audit","beats"]:
            d.save(dict(signature=pl["signature"]), "proof/"+name+".json")
        with patch.object(compose.audit,"verify"):
            compose.render(p,pl)
        v = d.active(d.read())
        self.assertTrue(v["generateBgm"])
        self.assertTrue(d.info(v["file"])["audio"])
        self.assertEqual(v["sfxDensity"],"normal")
