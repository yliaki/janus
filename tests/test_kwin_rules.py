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
check(text.count('sizerule=4') == 3 and 'size=1920,540' in text, 'tiles get a forced size')
check('size=' not in ws._rules_text([ws.Tile('janus-p1', 0, 0)]), 'no size rule without a size')
rest = ws.strip_janus_rules(text)
check(rest is not None and 'janus-p' not in rest and 'rules=abc123' in rest and 'count=1' in rest,
      'teardown takes only Janus\'s rules out')
check(ws.strip_janus_rules(ws._rules_text([ws.Tile('janus-p1', 0, 0)])) is None,
      'nothing left but Janus\'s rules: None')

print(f'\n{len(fails)} failure(s)' if fails else '\nall passed')
sys.exit(1 if fails else 0)
