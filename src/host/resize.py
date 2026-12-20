"""Resizing a running game to its tile (dynamic players' re-flow).

gamescope's own screen (-w/-h) can't change while it runs, but gamescope
shows the game's *window* at its own size, scaled to fit the tile. So a game
whose handler says it can be resized (``Game.resizeGame``) is launched with
a monitor-sized gamescope screen and a window the size of its tile; when the
tiles re-flow, the window is resized to the new tile:

  "window"  Janus resizes the game's X window inside gamescope (on the
            nested display). Native games that follow a resized window
            (SDL/FNA: Terraria).
  "unity"   the JanusUiScale BepInEx plugin calls Screen.SetResolution with
            the size in $JANUS_SIZE_FILE (Proton Unity Mono games; Wine
            ignores resizes from outside).
  "unreal"  the JanusUiFit UE4SS Lua mod runs "r.SetRes WxHw" (Proton
            Unreal games; UE4SS installed even without the UI fit).
  "file"    only $JANUS_SIZE_FILE: the handler's own mod reads it.

$JANUS_SIZE_FILE (every instance has one, run/<game>/i<N>.size) holds
"WxH", the size the game should render at. NOTES.md "Dynamic players".
"""

import os
import re
import subprocess
from pathlib import Path
from typing import Optional

RUN_ROOT = Path.home() / '.local' / 'share' / 'janus' / 'run'
MODES = ('window', 'unity', 'unreal', 'file')


def mode(script) -> Optional[str]:
    """The handler's Game.resizeGame, or None (the game keeps its size and
    is scaled into its new tile)."""
    if script is None:
        return None
    m = script.get('resizeGame')
    return m if m in MODES else None


def size_file(game_key, instance: int) -> Path:
    return RUN_ROOT / str(game_key) / f'i{int(instance)}.size'


def write_size(game_key, instance: int, w: int, h: int) -> None:
    p = size_file(game_key, instance)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix('.tmp')
    tmp.write_text(f'{int(w)}x{int(h)}\n')
    os.replace(tmp, p)


def nested_display(wmclass: str) -> Optional[str]:
    """The X display inside the instance's gamescope (':N'): the DISPLAY of a
    process of that instance (environment marks: the hook preload and
    SDL_VIDEO_X11_WMCLASS=<wmclass>) other than the host's."""
    tile = f'SDL_VIDEO_X11_WMCLASS={wmclass}\0'.encode()
    host = os.environ.get('DISPLAY', '')
    for entry in os.listdir('/proc'):
        if not entry.isdigit():
            continue
        try:
            with open(f'/proc/{entry}/environ', 'rb') as f:
                env = f.read()
        except OSError:
            continue
        if b'libjanus' not in env or tile not in env:
            continue
        m = re.search(rb'(?:^|\0)DISPLAY=([^\0]*)', env)
        if m and m.group(1).decode() not in ('', host):
            return m.group(1).decode()
    return None


def _instance_env(wmclass: str, key: str, accept) -> Optional[str]:
    """*key* from the environment of a process of the instance (marks: the
    hook preload and SDL_VIDEO_X11_WMCLASS=<wmclass>) whose value *accept*s."""
    tile = f'SDL_VIDEO_X11_WMCLASS={wmclass}\0'.encode()
    pat = re.compile(rb'(?:^|\0)' + re.escape(key.encode()) + rb'=([^\0]*)')
    for entry in os.listdir('/proc'):
        if not entry.isdigit():
            continue
        try:
            with open(f'/proc/{entry}/environ', 'rb') as f:
                env = f.read()
        except OSError:
            continue
        if b'libjanus' not in env or tile not in env:
            continue
        m = pat.search(env)
        if m and accept(m.group(1).decode()):
            return m.group(1).decode()
    return None


def gamescope_socket(wmclass: str) -> Optional[str]:
    """The instance's gamescope Wayland socket name ('gamescope-N', in
    $XDG_RUNTIME_DIR): its libei input socket is '<name>-ei', and
    gamescopectl reaches it with GAMESCOPE_WAYLAND_DISPLAY=<name>. Read on
    the host side (inside the runtime container it's a path)."""
    return _instance_env(wmclass, 'GAMESCOPE_WAYLAND_DISPLAY',
                         lambda v: bool(v) and '/' not in v)


def _x11(display: str, *args) -> Optional[str]:
    """Run this file's X11 helper (_helper_main) on *display*: its output, or
    None when it failed. A process of its own, because Xlib ends the process
    when the display goes away (the game was closed)."""
    import sys
    try:
        r = subprocess.run([sys.executable, '-I', '-S', os.path.abspath(__file__), *map(str, args)],
                           env=dict(os.environ, DISPLAY=display),
                           capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout if r.returncode == 0 else None


def _top_windows(display: str):
    """[(id, w, h)] of the mapped top-level windows on *display*; None when
    the display can't be read."""
    out = _x11(display, 'list')
    if out is None:
        return None
    return [tuple(int(v) for v in line.split()) for line in out.splitlines()]


def resize_window(display: str, w: int, h: int) -> bool:
    """Resize the game's window (the biggest mapped top-level window) on the
    nested *display* to w x h. False when there is none."""
    wins = _top_windows(display)
    if not wins:
        return False
    wid = max(wins, key=lambda t: t[1] * t[2])[0]
    return _x11(display, 'resize', wid, int(w), int(h)) is not None


def _helper_main(argv) -> int:
    """`resize.py list` prints "id width height" per mapped top-level window
    of $DISPLAY; `resize.py resize ID W H` resizes one and moves it to 0,0.
    Plain libX11 (gamescope needs it too), so no xdotool or xwininfo."""
    import ctypes as c

    class Attributes(c.Structure):      # XWindowAttributes
        _fields_ = [('x', c.c_int), ('y', c.c_int), ('width', c.c_int), ('height', c.c_int),
                    ('border_width', c.c_int), ('depth', c.c_int), ('visual', c.c_void_p),
                    ('root', c.c_ulong), ('c_class', c.c_int), ('bit_gravity', c.c_int),
                    ('win_gravity', c.c_int), ('backing_store', c.c_int),
                    ('backing_planes', c.c_ulong), ('backing_pixel', c.c_ulong),
                    ('save_under', c.c_int), ('colormap', c.c_ulong),
                    ('map_installed', c.c_int), ('map_state', c.c_int),
                    ('all_event_masks', c.c_long), ('your_event_mask', c.c_long),
                    ('do_not_propagate_mask', c.c_long), ('override_redirect', c.c_int),
                    ('screen', c.c_void_p)]

    class ClientMessage(c.Structure):   # XClientMessageEvent, padded to an XEvent
        _fields_ = [('type', c.c_int), ('serial', c.c_ulong), ('send_event', c.c_int),
                    ('display', c.c_void_p), ('window', c.c_ulong), ('message_type', c.c_ulong),
                    ('format', c.c_int), ('data', c.c_long * 5), ('pad', c.c_long * 12)]
    x = c.CDLL('libX11.so.6')
    x.XOpenDisplay.restype = c.c_void_p
    x.XOpenDisplay.argtypes = [c.c_char_p]
    x.XDefaultRootWindow.restype = c.c_ulong
    x.XDefaultRootWindow.argtypes = [c.c_void_p]
    x.XQueryTree.argtypes = [c.c_void_p, c.c_ulong, c.POINTER(c.c_ulong), c.POINTER(c.c_ulong),
                             c.POINTER(c.POINTER(c.c_ulong)), c.POINTER(c.c_uint)]
    x.XGetWindowAttributes.argtypes = [c.c_void_p, c.c_ulong, c.POINTER(Attributes)]
    x.XMoveResizeWindow.argtypes = [c.c_void_p, c.c_ulong, c.c_int, c.c_int, c.c_uint, c.c_uint]
    x.XSync.argtypes = [c.c_void_p, c.c_int]
    x.XInternAtom.restype = c.c_ulong
    x.XInternAtom.argtypes = [c.c_void_p, c.c_char_p, c.c_int]
    x.XSendEvent.argtypes = [c.c_void_p, c.c_ulong, c.c_int, c.c_long, c.c_void_p]
    # A window may close between two calls: go on instead of exiting.
    failed = []
    handler = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p)(lambda d, e: failed.append(1) or 0)
    x.XSetErrorHandler.argtypes = [c.c_void_p]
    x.XSetErrorHandler.restype = c.c_void_p
    x.XSetErrorHandler(c.cast(handler, c.c_void_p))
    d = x.XOpenDisplay(None)
    if not d:
        return 1
    if argv[0] == 'resize':
        wid, w, h = (int(v) for v in argv[1:4])
        # gamescope puts a full-screen window back to its screen's size: ask it
        # to take the window out of full screen first (no effect on others).
        event = ClientMessage(type=33, window=wid, format=32,
                              message_type=x.XInternAtom(d, b'_NET_WM_STATE', 0))
        event.data[1] = x.XInternAtom(d, b'_NET_WM_STATE_FULLSCREEN', 0)   # data[0] = 0: remove
        x.XSendEvent(d, x.XDefaultRootWindow(d), 0, 0x180000, c.byref(event))   # SubstructureRedirect|Notify
        x.XSync(d, 0)
        x.XMoveResizeWindow(d, wid, 0, 0, w, h)
        x.XSync(d, 0)
        return 1 if failed else 0
    root, parent, n = c.c_ulong(), c.c_ulong(), c.c_uint()
    children = c.POINTER(c.c_ulong)()
    if not x.XQueryTree(d, x.XDefaultRootWindow(d), c.byref(root), c.byref(parent),
                        c.byref(children), c.byref(n)):
        return 1
    for i in range(n.value):
        a = Attributes()
        if (x.XGetWindowAttributes(d, children[i], c.byref(a))
                and a.map_state == 2 and a.width > 1 and a.height > 1):     # IsViewable
            print(children[i], a.width, a.height)
    return 0


def read_size(game_key, instance: int):
    """(w, h) from the instance's size file, or None."""
    try:
        w, h = size_file(game_key, instance).read_text().strip().split('x')
        return int(w), int(h)
    except (OSError, ValueError):
        return None


class WindowKeeper:
    """Game.resizeGame = "window": keeps one instance's game window at the
    size in its size file, for as long as the instance runs. Checked every
    2 s, so a game that starts slowly (Necesse, Java) or opens its window at
    the screen's size is caught too; 5 tries per size, then it is left alone
    (a game with a minimum size: Terraria won't go below 800 wide)."""

    def __init__(self, game_key, instance: int, wmclass: str, log=print):
        import threading
        self.key, self.instance, self.wmclass, self.log = game_key, instance, wmclass, log
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True,
                                        name=f'resize-{wmclass}')
        self._thread.start()

    def stop(self):
        self._stop.set()

    def _run(self):
        display, target, tries = None, None, 0
        unreadable = 0
        while not self._stop.wait(2.0):
            want = read_size(self.key, self.instance)
            if want is None:
                continue
            if want != target:
                target, tries = want, 0
            if tries >= 5:
                continue
            display = display or nested_display(self.wmclass)
            if not display:
                continue
            wins = _top_windows(display)
            # A game that is closing looks the same: only after a few times.
            unreadable = unreadable + 1 if wins is None else 0
            if unreadable == 3:
                self.log(f'[launcher] P{self.instance}: WARNING: can\'t read the windows on '
                         f'display {display}; the game may not fill its tile')
            if not wins:
                continue
            _, w, h = max(wins, key=lambda t: t[1] * t[2])
            if (w, h) == target:
                tries = 0
                continue
            tries += 1
            if resize_window(display, *target):
                self.log(f'[launcher] P{self.instance}: window {w}x{h} -> '
                         f'{target[0]}x{target[1]} (display {display})')


if __name__ == '__main__':
    import sys
    sys.exit(_helper_main(sys.argv[1:]))
