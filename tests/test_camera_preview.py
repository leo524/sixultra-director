"""Board framing must work in a workspace without Node or a browser."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import camera


def spec(mode,box,**options):
    return camera.aperture(dict(label="测试",window=dict(
        mode=mode,box=box,paper="#456789",**options)), 31, 30)


class StaticWindowTests(unittest.TestCase):
    def test_inset_and_timing(self):
        w=spec("inset",[.25,.25,.5,.5],enter=[0,1],radius=.3)
        start,middle,end=(camera.window_mask(w,100,100,i) for i in [0,15,30])
        self.assertEqual(start.getchannel("A").getextrema(), (0,0))
        self.assertEqual(middle.getpixel((18,50))[3], 0)
        self.assertEqual(end.getpixel((18,50)), (69,103,137,255))
        self.assertEqual(end.getpixel((25,25))[3], 255)
        self.assertEqual(end.getpixel((50,50))[3], 0)

    def test_stack_with_source_padding(self):
        w=spec("stack",[.1,.55,.8,.4],scale=.8,originBox=[0,.1,1,.8],enter=[0,1])
        img=camera.window_mask(w,160,120,0)
        self.assertEqual(img.getpixel((80,3))[3],255)
        self.assertEqual(img.getpixel((80,13))[3],0)
        end=camera.window_mask(w,160,120,30)
        self.assertEqual(end.getpixel((80,35))[3],255)
        self.assertEqual(end.getpixel((80,80))[3],0)

    def test_softness(self):
        single=spec("feather",[0,0,1,.6],soft=[0,0,0,.2])
        m=camera.window_mask(single,101,101,0)
        self.assertLessEqual(abs(m.getpixel((20,50))[3]-128),1)
        self.assertEqual(m.getpixel((20,0))[3],0)
        self.assertEqual(m.getpixel((20,80))[3],255)
        all_edges=spec("surround",[.1,.1,.8,.8],scale=.85,soft=[.1]*4,leave=[0,1])
        m=camera.window_mask(all_edges,101,101,0)
        self.assertEqual(m.getpixel((50,50))[3],0)
        self.assertEqual(m.getpixel((0,0))[3],255)
        self.assertEqual(camera.window_mask(all_edges,101,101,30).getchannel("A").getextrema(), (0,0))

    def test_preview_cache_without_browser(self):
        calls=[]
        scene=dict(id="01",start=0,end=1,camera=dict(label="test",window=dict(
            mode="inset",box=[.2,.2,.6,.6],enter=[0,.4])))
        def fake(p,i,pose,frame,size,mask):
            with Image.open(mask) as img:
                self.assertEqual(img.size,(160,90))
            calls.append(i)
            frame.touch()
        with tempfile.TemporaryDirectory() as root:
            old=Path.cwd()
            try:
                os.chdir(root)
                Path("boards").mkdir()
                with patch.object(camera, "capture", fake), patch("subprocess.run",side_effect=AssertionError):
                    for _ in range(2):
                        camera.storyboard(dict(width=160,height=90,fps="30/1"),scene)
                self.assertEqual(calls,[0,6,12,15,29])
            finally:
                os.chdir(old)
