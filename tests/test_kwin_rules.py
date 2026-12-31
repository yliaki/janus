#!/usr/bin/env python3
"""KWin window rules: Janus's tiles are added to the user's own rules and
taken out again, never replacing them (wayland_session.merge_rules)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'src' / 'host'))
import wayland_session as ws  # noqa: E402

fails = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        fails.append(what)


USER = """[General]
count=2
rules=abc123,janus-p9

[abc123]
Description=My rule
wmclass=firefox
size=800,600
sizerule=4

[janus-p9]
wmclass=janus-p9
"""

text = ws._rules_text([ws.Tile('janus-p1', 0, 0, 1920, 540), ws.Tile('janus-p2', 0, 540, 1920, 540)],
                      user_rules=USER)
check('rules=janus-p1,janus-p2,abc123' in text and 'count=3' in text,
      'Janus tiles listed first, the user\'s rule kept')
check('[abc123]' in text and 'wmclass=firefox' in text, 'the user\'s rule group kept as it was')
check('janus-p9' not in text, 'a Janus tile left over from an earlier session is dropped')
check(text.count('sizerule=2') == 2 and text.count('sizerule=4') == 1 and 'size=1920,540' in text,
      'tiles get a forced size (2 = Force), the user\'s own rule untouched')
old = ws._rules_text([ws.Tile('janus-p1', 0, 0, 1920, 540)], rule=ws._REMEMBER)
check('sizerule=4' in old and 'positionrule=4' in old and 'rule=2' not in old,
      'the Remember setting applies to every tile rule')
check('size=' not in ws._rules_text([ws.Tile('janus-p1', 0, 0)]), 'no size rule without a size')
rest = ws.strip_janus_rules(text)
check(rest is not None and 'janus-p' not in rest and 'rules=abc123' in rest and 'count=1' in rest,
      'teardown takes only Janus\'s rules out')
check(ws.strip_janus_rules(ws._rules_text([ws.Tile('janus-p1', 0, 0)])) is None,
      'nothing left but Janus\'s rules: None')

# Outputs without kscreen-doctor, from KWin's supportInformation.
INFO = """Screens
=======
Number of Screens: 3

Screen 0:
---------
Name: DP-1
Enabled: 1
Geometry: 0,0,1280x720
Physical size: 598x336mm
Scale: 1.5
Refresh Rate: 100000

Screen 1:
---------
Name: HDMI-A-1
Enabled: 1
Geometry: 1280,0,1920x1080
Scale: 1

Screen 2:
---------
Name: DP-2
Enabled: 0
Geometry: 0,0,800x600
Scale: 1

Compositing
===========
"""
outs = ws._kwin_outputs(INFO)
check([(o.name, o.width, o.height, o.pos_x, o.scale, o.primary) for o in outs]
      == [('DP-1', 1920, 1080, 0, 1.5, True), ('HDMI-A-1', 1920, 1080, 1280, 1.0, False)],
      'outputs read from KWin: physical size, scale, disabled ones left out')
check(ws._kwin_outputs('nothing') == [], 'no outputs in other text')

print(f'\n{len(fails)} failure(s)' if fails else '\nall passed')
sys.exit(1 if fails else 0)
