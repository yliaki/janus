"""How Janus's KWin window rules apply to the game tiles: an app-wide setting.

``force`` (default): KWin holds each tile's place, size and properties.
``remember``: KWin applies them when the window appears and lets it change
afterwards (Janus's behaviour before 1.0.6).

Kept in ~/.config/janus/window-rules.json, shared by the apps and the CLI.
"""

import json
from pathlib import Path

FORCE, REMEMBER = 'force', 'remember'
LABELS = {FORCE: 'Force', REMEMBER: 'Remember'}
DESCRIPTION = (
    'How KWin holds the game windows in their tiles (Wayland). Force (default): '
    'a tile keeps its place and size. Remember: they are set when the window '
    'appears and it can change them afterwards; try it if a game misbehaves '
    'under Force, but a tile may end up at the wrong size. For every game, from '
    'the next launch.')


def _path() -> Path:
    return Path.home() / '.config' / 'janus' / 'window-rules.json'


def mode() -> str:
    try:
        d = json.loads(_path().read_text())
        return REMEMBER if d.get('mode') == REMEMBER else FORCE
    except (OSError, ValueError, AttributeError):
        return FORCE


def set_mode(value: str) -> None:
    p = _path()
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix('.tmp')
        tmp.write_text(json.dumps({'mode': REMEMBER if value == REMEMBER else FORCE}))
        tmp.replace(p)
    except OSError:
        pass
