"""Exercise the actual local upload, project and FFmpeg paths without contacting an agent."""
import io
import os
import shutil
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import compose
import director as d
import relay
import studio


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg required")
class Narration(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.server = SimpleNamespace(projects=self.root, staging=self.root / "staging",
                                      library=self.root / "lib", dest=None)
        self.server.staging.mkdir()
        self.server.library.mkdir()
        self.opts = dict(category="口播", title="test", srt="1\n00:00:00,000 --> 00:00:00,800\nHello everyone!\n")

    def voice(self, ext="wav", length=1):
        src = self.root / ("private-name." + ext)
        compose.ff("-f", "lavfi", "-i", f"sine=frequency=880:duration={length}", src)
        return studio.post(SimpleNamespace(rfile=io.BytesIO(src.read_bytes()),server=self.server),
                           "/stage-audio", src.stat().st_size, urlencode({"file":src.name}))["token"]

    def video(self):
        key = uuid.uuid4().hex
        folder = self.server.staging / key
        folder.mkdir()
        compose.ff("-f","lavfi","-i","color=c=red:s=160x90:r=30:d=1.5","-f","lavfi",
                   "-i","sine=frequency=440:duration=1.5","-c:v","libx264","-c:a","aac",folder/"clip.mp4")
        return key

    def create(self, **options):
        opts = dict(self.opts, **options)
        location = studio.start(self.server, opts)
        self.assertEqual(studio.start(self.server, opts), location)
        return self.root / location["url"].split("/")[2]

    def test_audio_only(self):
        key = self.voice()
        with self.assertRaisesRegex(ValueError,"画幅"):
            self.create(token=key, voiceToken=key, tokens=[], ratio="bad")
        path = self.create(token=key, voiceToken=key, tokens=[], ratio="3:4")
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(path)
        p = d.read()
        self.assertEqual((p["width"],p["height"]),(1080,1440))
        self.assertTrue(p["audioOnly"] and p["audio"])
        self.assertEqual(d.file(p["narration"]["file"]).read_bytes(), (self.root/"private-name.wav").read_bytes())
        self.assertNotIn("private-name",relay.prompt(p))
        self.assertIn("纯音频",relay.prompt(p))
        self.assertEqual(p["cues"][0]["text"],"Hello everyone!")
        p.update(stage="directed", width=240, height=320)
        d.save(p)
        shot = dict(id="01",kind="纯口播",start=0,end=p["duration"],description="test")
        d.save([shot],"board.json")
        with self.assertRaisesRegex(ValueError,"纯音频"):
            d.board("board.json")
        compose.ff("-f","lavfi","-i","color=c=red:s=240x320:r=30:d=1","-frames:v",1,"boards/01.jpg")
        d.save([dict(shot,kind="原创动画",image="boards/01.jpg")],"board.json")
        d.board("board.json")
        p=d.read()
        p.update(stage="production",burnSubtitles=True)
        d.save(p)
        Path("shots/01").mkdir()
        compose.ff("-f","lavfi","-i","color=c=red:s=240x320:r=30:d=1",
                   "-c:v","qtrle","-pix_fmt","argb","shots/01/layer.mov")
        pl=compose.plan(p)
        compose.concat(p,pl)
        compose.proof(p,pl)
        self.assertTrue(compose.composite(p,pl,"cache/all.txt","null",["-t",1,"out.mp4"]))
        self.assertTrue(d.info("out.mp4")["audio"])
        self.assertAlmostEqual(d.info("out.mp4")["duration"],1,delta=.05)
        self.assertTrue(compose.composite(p,pl,"cache/all.txt","null",["-t",.5,"trial.mp4"],
                                          start=.25,duration=.5,sounds=[]))
        self.assertAlmostEqual(d.info("trial.mp4")["duration"],.5,delta=.05)

    def test_replace_mix_and_duplicates(self):
        import numpy as np
        for keep in (False,True):
            video,voice=self.video(),self.voice("mp3")
            path=self.create(token=video,tokens=[video],voiceToken=voice,keepOriginal=keep)
            project=d.read(path/"project.json")
            self.assertEqual(project["narration"]["keepOriginal"],keep)
            self.assertNotIn("audioOnly",project)
            src=path/project["video"]
            self.assertAlmostEqual(d.info(src)["duration"],1.5,delta=.05)
            samples=compose.ff("-i",src,"-t",.8,"-ac",1,"-ar",48000,"-f","f32le","-")
            bins=abs(np.fft.rfft(np.frombuffer(samples,dtype="<f4")))
            self.assertGreater(bins[704],500)
            self.assertEqual(bins[352]>50,keep)

    def test_formats_and_rejection(self):
        for ext in ("ogg","aac","m4a","flac"):
            meta,_=studio.reference(self.server.staging,self.voice(ext))
            self.assertAlmostEqual(meta["duration"],1,delta=.09)
        key,voice=self.video(),self.voice(length=3)
        with self.assertRaisesRegex(ValueError,"超过"):
            self.create(token=key,tokens=[key],voiceToken=voice)
        self.assertTrue((self.server.staging/key/"clip.mp4").is_file())
        self.assertTrue(studio.reference(self.server.staging,voice))
        with self.assertRaises(ValueError):
            self.create(token=key,tokens=[key],voiceToken="../")
        with self.assertRaises(ValueError):
            studio.stage_reference(SimpleNamespace(rfile=io.BytesIO(b"not audio"),server=self.server),
                                   9,"test.mp3",voice=True)
