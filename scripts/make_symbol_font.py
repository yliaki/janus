#!/usr/bin/env python3
"""Build Big Picture's symbol fonts (vendor/fonts/, committed).

Big Picture draws arrows and marks (◀ ▶ ▲ ▼ ✓ ✕ …) that the usual UI fonts
lack, so Qt borrows them from whatever font has them: DejaVu Sans on one
system, a colour-emoji font on another (▶ becomes an emoji button). These
small fonts carry exactly those symbols and come first in the app font's
family list (src/bigpicture/main.py), so they look the same everywhere.

  JanusSymbols-Regular.ttf / -Bold.ttf   from DejaVu Sans (Bitstream Vera
                                         licence + public domain changes:
                                         modified copies must not be named
                                         "Bitstream" or "Vera")
  JanusSymbolsExtra.otf                  ⤓ from GNU FreeSerif (GPL-3.0+
                                         with the font exception)

Needs the system fonts (Debian: fonts-dejavu-core, fonts-freefont-otf) and
python3-fonttools. Add a symbol: put it in SYMBOLS, run this, commit the
fonts.
"""

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'vendor' / 'fonts'

# Every symbol Big Picture's QML uses that a UI font may not have.
SYMBOLS = '◀▶▲▼▾→⇧✓✕✚'
EXTRA = '⤓'

DEJAVU = Path('/usr/share/fonts/truetype/dejavu')
FREESERIF = Path('/usr/share/fonts/opentype/freefont/FreeSerif.otf')


def build(src: Path, dst: Path, chars: str, family: str, style: str):
    font = TTFont(str(src))
    cmap = font.getBestCmap()
    missing = [c for c in chars if ord(c) not in cmap]
    if missing:
        sys.exit(f'{src.name} has no {"".join(missing)}')
    opts = subset.Options()
    opts.name_IDs = []                 # names rewritten below
    opts.notdef_outline = True
    opts.layout_features = []
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=[ord(c) for c in chars])
    sub.subset(font)
    name = font['name']
    name.names = []
    full = f'{family} {style}' if style != 'Regular' else family
    for nid, text in ((0, f'Glyphs from {src.stem}; see LICENSES/README.md'),
                      (1, family), (2, style), (3, f'{family.replace(" ", "")}-{style}'),
                      (4, full), (5, 'Version 1.0'), (6, f'{family.replace(" ", "")}-{style}')):
        name.setName(text, nid, 3, 1, 0x409)
        name.setName(text, nid, 1, 0, 0)
    if 'CFF ' in font:                 # an OpenType/CFF font names itself there too
        cff = font['CFF '].cff
        cff.fontNames = [f'{family.replace(" ", "")}-{style}']
    dst.parent.mkdir(parents=True, exist_ok=True)
    font.save(str(dst))
    print(f'{dst.relative_to(ROOT)}  {dst.stat().st_size} bytes  {chars}')


def main():
    build(DEJAVU / 'DejaVuSans.ttf', OUT / 'JanusSymbols-Regular.ttf',
          SYMBOLS, 'Janus Symbols', 'Regular')
    build(DEJAVU / 'DejaVuSans-Bold.ttf', OUT / 'JanusSymbols-Bold.ttf',
          SYMBOLS, 'Janus Symbols', 'Bold')
    build(FREESERIF, OUT / 'JanusSymbolsExtra.otf', EXTRA, 'Janus Symbols Extra', 'Regular')


if __name__ == '__main__':
    main()
