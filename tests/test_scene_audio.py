import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import compose
import soundtrack
import style_history


class DirectionTests(unittest.TestCase):
    def test_recent_is_deduplicated_same_category_and_anonymous(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for n, (category, title) in enumerate([("口播","秘密1"),("口播","秘密1"),("资讯","秘密2"),("口播","秘密3")]):
            folder = root / f"film-{n:016x}"
            folder.mkdir()
            ideas = [dict(name=title, design="红笔改稿"),dict(name="另一套", design="信号分流")]
            (folder/"project.json").write_text(json.dumps(dict(category=category, ideas=ideas)))
        self.assertEqual(style_history.frequent(root,"口播"), {"纸张批注":2,"信号与声波":2})
        self.assertEqual(style_history.frequent(root,"资讯"), {})

    def test_segments_ignore_empty_voice(self):
        data = np.zeros((8000*12,2), dtype="<f4")
        data[:8000*5,0] = .2
        data[:,1] = .02
        report = soundtrack.compare_music(data.tobytes())
        self.assertAlmostEqual(report["medianDb"],-20)
        self.assertEqual(len(report["windows"]),1)
        self.assertEqual(soundtrack.compare_music(bytes(64000)), {})


@unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg required")
class MixTests(unittest.TestCase):
    def setUp(self):
        folder=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.addCleanup(os.chdir,Path.cwd())
        os.chdir(folder)
        for name,level,hz in [("speech",1,410),("quiet",.08,160),("loud",2,160)]:
            compose.ff("-f","lavfi","-i",f"sine=f={hz}:d=5:r=48000","-af",f"volume={level}",name+".wav")
        self.p = dict(audio=True, video="speech.wav", duration=5, generateBgm=True)

    def test_post_duck_mix_brings_both_levels_into_audible_range(self):
        for name in ["quiet","loud"]:
            music=dict(file=name+".wav",duration=5)
            soundtrack.balance(self.p,[],music)
            args,graph,_=compose.mix(self.p,dict(sounds=[],music=music),1,monitor=True)
            raw=compose.ff("-i","speech.wav",*args,"-filter_complex",";".join(graph),
                           "-map","[a]","-ar","8000","-f","f32le","-")
            delta=soundtrack.compare_music(raw)["medianDb"]
            self.assertTrue(-19 < delta < -10,delta)

    def test_stereo_position_space_and_mono_fold(self):
        def render(pan,space):
            cue=dict(file="speech.wav",time=0,gain=.3,pan=pan,space=space)
            args,graph,_=compose.mix(dict(duration=5,audio=False),dict(sounds=[cue]),0,master=False)
            raw=compose.ff(*args,"-filter_complex",";".join(graph),"-map","[a]","-f","f32le","-")
            return np.frombuffer(raw,"<f4").reshape(-1,2)
        a=render(-.42,False)
        self.assertGreater(a[:,0].std(),a[:,1].std())
        b=render(0,True)
        self.assertGreater((b[:,0]-b[:,1]).std(),.0001)
        self.assertLess(abs(soundtrack.db(b.mean(axis=1))-soundtrack.db(render(0,False).mean(axis=1))),2)

    def test_respect_manual_and_muted_effects(self):
        cue=dict(file="quiet.wav",gain=.2,time=0,offset=.2,peak=.2)
        cues=[cue,dict(cue,autoLevel=False),dict(cue,gain=0)]
        soundtrack.balance(self.p,cues,None)
        self.assertGreater(cue["trimDb"],0)
        self.assertNotIn("trimDb",cues[1])
        self.assertNotIn("trimDb",cues[2])
        self.assertTrue(list(soundtrack.warnings(dict(sounds=[cue]*5))))
