#!/usr/bin/env python3
"""Stage the web game for the APK and downscale the largest textures.

The web project keeps 2048px assets. The APK uses smaller copies to keep
WebView/GPU memory and the APK download below a safe mobile budget.
"""
from PIL import Image
import os, shutil, sys

AND = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(AND)
OUT = os.path.join(AND, 'build', 'assets')
SRC_ASSETS = os.path.join(ROOT, 'assets')

# name -> (width, height)
RESIZE = {
    'meadow_albedo.png': (1024, 1024),
    'meadow_normal.png': (1024, 1024),
    'meadow_rough.png': (512, 512),
    'dirt_albedo.png': (512, 512),
    'dirt_normal.png': (512, 512),
    'dirt_rough.png': (512, 512),
    'sky_golden.png': (1024, 512),
    'foliage_atlas.png': (512, 512),
}

def main():
    shutil.rmtree(OUT, ignore_errors=True)
    os.makedirs(os.path.join(OUT, 'assets'), exist_ok=True)
    shutil.copy2(os.path.join(ROOT, 'mobile.html'), os.path.join(OUT, 'mobile.html'))
    shutil.copytree(os.path.join(ROOT, 'js'), os.path.join(OUT, 'js'))
    for name in sorted(os.listdir(SRC_ASSETS)):
        src = os.path.join(SRC_ASSETS, name)
        if not os.path.isfile(src):
            continue
        if name.lower().endswith(('.md',)):
            continue
        dst = os.path.join(OUT, 'assets', name)
        if name in RESIZE and name.lower().endswith('.png'):
            im = Image.open(src)
            mode = im.mode
            target = RESIZE[name]
            im = im.resize(target, Image.Resampling.LANCZOS)
            if mode in ('RGBA', 'LA'):
                im.save(dst, optimize=True)
            elif mode == 'L':
                im.save(dst, optimize=True)
            else:
                im.convert('RGB').save(dst, optimize=True)
        else:
            shutil.copy2(src, dst)
    # Never ship the procedural fallbacks in the mobile APK.
    print('APK assets:', sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(OUT) for f in fs)//(1024*1024), 'MB')

if __name__ == '__main__':
    main()
