"""Start on a playing controller brings the game tiles back.

When another window has taken the screen or the keyboard (an accidental
Alt+Tab, a notification, the launcher), pressing Start on any controller of
the session raises every game tile again and gives the keyboard focus to the
presser's tile, so nobody needs the keyboard to get back. While a tile is the
active window, Start does nothing here (it is only the game's Start).

The session's pads are read through evdev without grabbing them: in Janus
input each player's virtual Xbox pad (padd.py), in Steam Input mode the
physical pad. The press still reaches the game (usually its pause menu).

The same watcher reports Start+Select held together (on_combo), which the
launcher turns into "hold to quit the games" (quit_overlay.py), and the buttons
that answer a message (on_button): in Janus input the physical pads are
grabbed, so Big Picture itself doesn't see them during a session.
"""

import os
import select
import struct
import threading
import time
from typing import Callable, Dict, Optional

BTN_SELECT = 0x13a
BTN_START = 0x13b
_COMBO = {BTN_START, BTN_SELECT}
EV_KEY = 1
EV_ABS = 3
_HAT_Y = 0x11
_BUTTONS = {0x130: 'a', 0x131: 'b', 0x133: 'x', 0x134: 'y', BTN_START: 'start'}
_EVENT = struct.Struct('llHHi')

# One-shot KWin script: if the active window isn't a tile, un-minimize and
# raise every tile (activating raises), the presser's tile last so it gets
# the keyboard.
_REFOCUS_JS = """\
function isTile(w) { return ("" + w.resourceClass).indexOf("janus-p") === 0; }
var act = workspace.activeWindow;
if (!(act && isTile(act))) {
    var tiles = [], mine = null;
    var ws = workspace.stackingOrder;
    for (var i = 0; i < ws.length; i++) {
        if (!isTile(ws[i])) continue;
        if (("" + ws[i].resourceClass) === "%(mine)s") mine = ws[i];
        else tiles.push(ws[i]);
    }
    if (mine) tiles.push(mine);
    // Activating alone doesn't raise a window above the one that had the
    // focus (seen with a terminal over a tile): raise explicitly as well.
    for (var j = 0; j < tiles.length; j++) {
        tiles[j].minimized = false;
        workspace.raiseWindow(tiles[j]);
        workspace.activeWindow = tiles[j];
    }
    print("janus: Start pressed, " + tiles.length + " tile(s) brought back");
}
"""


def refocus_tiles(wmclass: str) -> bool:
    """Bring the tiles back (see _REFOCUS_JS); *wmclass* = the presser's."""
    import wayland_session as ws
    return ws.kwin_run_script(_REFOCUS_JS % {'mine': wmclass}, name='janus-refocus')


class StartWatcher:
    """Watches the session's pads for Start; calls on_start(key) for the pad
    registered under *key*, and on_combo(key, down) when that pad starts or
    stops holding Start+Select together. Pads come and go with
    set_pad()/remove_pad()."""

    def __init__(self, on_start: Callable[[object], None],
                 on_combo: Optional[Callable[[object, bool], None]] = None,
                 on_button: Optional[Callable[[str], None]] = None):
        self.on_start = on_start
        self.on_button = on_button           # name as in gamepad.py
        self.on_combo = on_combo
        self._held: Dict[int, set] = {}          # fd -> held combo buttons
        self._pads: Dict[object, str] = {}       # key -> /dev/input/eventN
        self._fds: Dict[int, object] = {}        # open fd -> key
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._last = 0.0
        self._thread = threading.Thread(target=self._run, daemon=True, name='start-watch')
        self._thread.start()

    def set_pad(self, key, node: str):
        with self._lock:
            self._pads[key] = node

    def remove_pad(self, key):
        with self._lock:
            self._pads.pop(key, None)

    def stop(self):
        self._stop.set()

    def _sync(self):
        """Open the pads that aren't open yet, close the ones removed."""
        with self._lock:
            want = dict(self._pads)
        for fd, key in list(self._fds.items()):
            if want.get(key) is None:
                self._drop(fd)
        open_keys = set(self._fds.values())
        for key, node in want.items():
            if key in open_keys or not node:
                continue
            try:
                fd = os.open(node, os.O_RDONLY | os.O_NONBLOCK)
            except OSError:
                continue                  # not there yet / no access: next time
            self._fds[fd] = key

    def _drop(self, fd: int):
        """Close *fd*; a combo it was holding ends."""
        self._set_held(fd, set())
        self._held.pop(fd, None)
        try:
            os.close(fd)
        except OSError:
            pass
        self._fds.pop(fd, None)

    def _combo_event(self, fd: int, code: int, down: bool):
        held = set(self._held.get(fd, ()))
        (held.add if down else held.discard)(code)
        self._set_held(fd, held)

    def _set_held(self, fd: int, held: set):
        was = self._held.get(fd, set()) >= _COMBO
        self._held[fd] = held
        now = held >= _COMBO
        if was != now and self.on_combo is not None:
            try:
                self.on_combo(self._fds.get(fd), now)
            except Exception as e:  # noqa: BLE001
                print(f'[janus] Start+Select watcher: {e}', flush=True)

    def _run(self):
        next_sync = 0.0
        while not self._stop.is_set():
            if time.monotonic() >= next_sync:
                self._sync()
                next_sync = time.monotonic() + 1.0
            if not self._fds:
                self._stop.wait(0.5)
                continue
            try:
                ready, _, _ = select.select(list(self._fds), [], [], 0.5)
            except (OSError, ValueError):
                next_sync = 0.0
                continue
            for fd in ready:
                try:
                    data = os.read(fd, _EVENT.size * 32)
                except BlockingIOError:
                    continue
                except OSError:               # pad gone: reopened by _sync if it's back
                    self._drop(fd)
                    continue
                for off in range(0, len(data) - _EVENT.size + 1, _EVENT.size):
                    _, _, t, code, val = _EVENT.unpack_from(data, off)
                    name = (_BUTTONS.get(code) if t == EV_KEY and val == 1 else
                            {-1: 'up', 1: 'down'}.get(val) if t == EV_ABS and code == _HAT_Y
                            else None)
                    if name and self.on_button is not None:
                        try:
                            self.on_button(name)
                        except Exception as e:  # noqa: BLE001
                            print(f'[janus] button watcher: {e}', flush=True)
                    if t == EV_KEY and code in _COMBO and val in (0, 1):
                        self._combo_event(fd, code, val == 1)
                    if t == EV_KEY and code == BTN_START and val == 1:
                        now = time.monotonic()
                        if now - self._last > 1.0:
                            self._last = now
                            try:
                                self.on_start(self._fds.get(fd))
                            except Exception as e:  # noqa: BLE001
                                print(f'[janus] Start watcher: {e}', flush=True)
        for fd in list(self._fds):
            self._drop(fd)
