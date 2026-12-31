#!/usr/bin/env python3
"""
Wayland (KDE Plasma 6 / KWin) session window management for Janus — "Path A".

On a native-Wayland KWin host the X11 tools (xdotool/wmctrl/xprop) can't see or
move gamescope windows, so window management goes through KWin + plasmashell.
This module implements the validated "Path A" split-screen setup:

  1. flip the affected output(s) to **scale 1.0** so logical == physical and
     gamescope's SDL-backend windows render crisp with no KWin upscaling,
  2. hide the Plasma panel (also releases its strut so tiles get full height),
  3. write KWin **window rules** — one per instance, matched by a unique
     ``SDL_VIDEO_WAYLAND_WMCLASS`` — that force position / noborder / above,
  4. **restore everything** (scale, panel, rules) on normal exit, exception,
     Ctrl-C, or SIGTERM.

Per-instance window identity comes from launching each gamescope with
``--backend sdl`` and ``SDL_VIDEO_WAYLAND_WMCLASS=janus-p<N>`` (the wayland
backend hardcodes app_id "gamescope", so rules can't tell instances apart).

"""

import atexit
import json
import os
import re
import signal
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional

try:
    import window_rules
except ImportError:                    # imported as src.host.wayland_session
    from . import window_rules

try:
    import dbus_call
except ImportError:            # imported as src.host.wayland_session
    from . import dbus_call

# The outputs' scale before the session set them to 1.0 (setup() to teardown()).
DESKTOP_SCALE_ENV = 'JANUS_DESKTOP_SCALE'

# Inside Janus's nested KWin (SteamOS Game Mode, nested_kwin.py) KWin has its
# own config dir and D-Bus session; everything here talks to that KWin.
KWINRULES = (Path(os.environ['JANUS_KWIN_CONFIG']) if os.environ.get('JANUS_KWIN_CONFIG')
             else Path.home() / '.config') / 'kwinrulesrc'

# KWin rule "apply" enum: 2=Force, 3=Apply Initially, 4=Remember, 5=Apply Now.
# Remember lets a window that hides and maps again (Proton games' gamescope does
# at startup) keep the size it was last given instead of the tile's.
_FORCE = 2
_REMEMBER = 4          # the other choice of window_rules.mode()
# KWin string-match enum: 0=unimportant, 1=exact, 2=substring, 3=regex.
_EXACT = 1


# ---------------------------------------------------------------------------
# Environment detection
# ---------------------------------------------------------------------------

def is_nested() -> bool:
    """True inside Janus's own nested KWin (see nested_kwin.py)."""
    return os.environ.get('JANUS_NESTED_KWIN') == '1'


def is_wayland() -> bool:
    """True if the host session is Wayland."""
    if is_nested():
        return True
    if os.environ.get('XDG_SESSION_TYPE', '').lower() == 'wayland':
        return True
    return bool(os.environ.get('WAYLAND_DISPLAY'))


def is_kwin() -> bool:
    """True if KWin is the running compositor (KDE Plasma)."""
    if is_nested():
        return True
    if 'KDE' in os.environ.get('XDG_CURRENT_DESKTOP', ''):
        return True
    return dbus_call.has_service('org.kde.KWin')


def is_kwin_wayland() -> bool:
    return is_wayland() and is_kwin()


def session_kind() -> str:
    """Classify the host session: 'kwin-wayland' | 'wayland-other' | 'x11'."""
    if not is_wayland():
        return 'x11'
    return 'kwin-wayland' if is_kwin() else 'wayland-other'


def missing_tools() -> List[str]:
    """Required CLIs for the Wayland ('Path A') flow that aren't on PATH:
    kscreen-doctor, when a screen is scaled (KWin has no D-Bus call for that)."""
    import shutil
    if is_nested() or shutil.which('kscreen-doctor'):
        return []
    return ['kscreen-doctor'] if any(abs(o.scale - 1.0) > 1e-3 for o in get_outputs()) else []


# ---------------------------------------------------------------------------
# Low-level helpers
# ---------------------------------------------------------------------------

def _clean_env() -> dict:
    """Environment for KDE CLI helpers, without an inherited QT_QPA_PLATFORM.

    `kscreen-doctor` is a Qt app; if it inherits e.g. QT_QPA_PLATFORM=offscreen
    (which a GUI/test process may set) it can't see the real display and reports
    a wrong scale (1.0). Dropping it makes it auto-detect the real session.
    """
    env = dict(os.environ)
    env.pop('QT_QPA_PLATFORM', None)
    # Nested KWin: it's on its own private session bus.
    if os.environ.get('JANUS_KWIN_DBUS'):
        env['DBUS_SESSION_BUS_ADDRESS'] = os.environ['JANUS_KWIN_DBUS']
    return env


def _kscreen(*args: str) -> Optional[subprocess.CompletedProcess]:
    """None when kscreen-doctor isn't installed or hangs."""
    try:
        return subprocess.run(['kscreen-doctor', *args],
                              capture_output=True, text=True, timeout=10,
                              env=_clean_env())
    except (OSError, subprocess.TimeoutExpired):
        return None


def _kwin_reconfigure() -> None:
    dbus_call.call('org.kde.KWin', '/KWin', 'org.kde.KWin', 'reconfigure')


def _plasma_eval(script: str) -> str:
    """Run a plasmashell scripting snippet; returns its print() buffer."""
    r = dbus_call.call('org.kde.plasmashell', '/PlasmaShell', 'org.kde.PlasmaShell',
                       'evaluateScript', script, timeout=8)
    return str(r[0]).strip() if r else ''


def _load_and_run(path: str, name: str) -> bool:
    """Load the KWin script *path* as *name* (replacing one of that name) and
    run it. True if KWin took it."""
    kwin_unload_script(name)
    r = dbus_call.call('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting',
                       'loadScript', path, name, timeout=3)
    try:
        num = int(r[0]) if r else -1
    except (TypeError, ValueError):
        num = -1
    if num < 0:
        return False
    dbus_call.call('org.kde.KWin', f'/Scripting/Script{num}', 'org.kde.kwin.Script',
                   'run', timeout=3)
    return True


def kwin_run_script(js: str, name: str = 'janus-oneshot') -> bool:
    """Run a one-shot KWin script (load, run, unload). True if KWin ran it.

    Unloading matters: a loaded script stays registered in KWin until
    unloaded, and loading another under the same plugin name fails."""
    import tempfile
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False) as f:
        f.write(js)
        path = f.name
    try:
        ok = _load_and_run(path, name)
        if ok:
            kwin_unload_script(name)
        return ok
    finally:
        os.unlink(path)


def kwin_load_script(js: str, name: str) -> bool:
    """Load and run a KWin script that STAYS loaded (signal handlers keep
    working) until kwin_unload_script(name)."""
    import tempfile
    d = Path(tempfile.gettempdir()) / f'janus-kwin-{os.getuid()}'
    d.mkdir(exist_ok=True)
    path = d / f'{name}.js'
    path.write_text(js)
    return _load_and_run(str(path), name)


def kwin_unload_script(name: str) -> None:
    dbus_call.call('org.kde.KWin', '/Scripting', 'org.kde.kwin.Scripting',
                   'unloadScript', name, timeout=3)


# Nested KWin (Game Mode): the launcher is a full-screen window, and KWin keeps
# an ACTIVE full-screen window above normal ones, so the tiles opened under it.
# While the session runs, the launcher leaves full screen and is kept below the
# tiles, and it never keeps the focus: whenever it becomes active (at the start,
# when its full-screen change lands, when clicked in a gap between tiles) the
# last active tile is activated again, so keyboard input reaches a game.
# KWin 6.3 refuses to activate another window while the active one is kept
# below or full screen, hence keepBelow is lifted around each activation, and it
# ignores activation of a tile that is still mapping, hence the retries on later
# events. When the games end the restore run lifts keep-below; Main.qml's
# restore() puts the launcher back in full screen and activates it.
_NESTED_SESSION_JS = """\
var launcherPid = %(pid)d;
var running = %(running)s;
var launcher = null;
var lastTile = null;
function isTile(w) { return ("" + w.resourceClass).indexOf("janus-p") === 0; }
function firstTile() {
    var ws = workspace.stackingOrder;
    for (var i = ws.length - 1; i >= 0; i--)
        if (isTile(ws[i])) return ws[i];
    return null;
}
var busy = false;     // activating fires windowActivated: don't re-enter
function focusTile() {
    if (!running || busy) return;
    var act = workspace.activeWindow;
    if (act && isTile(act)) { lastTile = act; return; }
    // Only take the focus away from the launcher. Not from a dialog, and not
    // when nothing is active: that's the instant between two tiles (KWin
    // activating a new tile), and "fixing" it ping-pongs the focus forever.
    if (!act || act !== launcher) return;
    var t = lastTile || firstTile();
    if (!t) return;
    busy = true;
    if (launcher) {
        if (launcher.fullScreen) launcher.fullScreen = false;
        launcher.keepBelow = false;
    }
    workspace.activeWindow = t;
    if (launcher) launcher.keepBelow = true;
    busy = false;
}
function setup(w) {
    if (w.pid === launcherPid && w.normalWindow) {
        launcher = w;
        if (running) {
            w.fullScreen = false;
            w.keepBelow = true;
            w.fullScreenChanged.connect(focusTile);
        } else {
            w.keepBelow = false;
        }
    } else if (running && isTile(w)) {
        w.frameGeometryChanged.connect(focusTile);
        w.captionChanged.connect(focusTile);
    }
}
var ws = workspace.windowList();
for (var i = 0; i < ws.length; i++) setup(ws[i]);
if (running) {
    workspace.windowAdded.connect(function (w) { setup(w); focusTile(); });
    workspace.windowRemoved.connect(function (w) { if (w === lastTile) lastTile = null; });
    workspace.windowActivated.connect(focusTile);
    focusTile();
}
"""


def nested_session_windows(launcher_pid: int, running: bool) -> bool:
    """Nested KWin only: see _NESTED_SESSION_JS. running=False undoes it."""
    if not is_nested():
        return False
    name = 'janus-nested-session'
    if not running:
        kwin_unload_script(name)
        return kwin_run_script(_NESTED_SESSION_JS % dict(
            pid=int(launcher_pid), running='false'), name='janus-nested-restore')
    return kwin_load_script(_NESTED_SESSION_JS % dict(
        pid=int(launcher_pid), running='true'), name)


def activate_pid_window(pid: int) -> bool:
    """Unminimize, raise and focus the normal window of process *pid*.

    A Wayland client can neither unminimize itself nor take focus (KWin's
    focus-stealing prevention), so the GUI asks KWin to do it."""
    return kwin_run_script(f"""\
var ws = workspace.windowList();
for (var i = 0; i < ws.length; i++) {{
    var w = ws[i];
    if (w.pid === {int(pid)} && w.normalWindow) {{
        w.minimized = false;
        workspace.activeWindow = w;
        break;
    }}
}}
""", name='janus-activate')


@dataclass
class Output:
    name: str
    scale: float
    width: int          # current-mode pixel width (physical)
    height: int         # current-mode pixel height (physical)
    pos_x: int
    pos_y: int
    enabled: bool
    primary: bool


def _kwin_outputs(info: str) -> List[Output]:
    """The enabled outputs in KWin's supportInformation text. Its geometry is
    in logical pixels; which screen is primary isn't in it (the first is taken)."""
    outs: List[Output] = []
    for block in re.split(r'(?m)^Screen \d+:\s*$', info)[1:]:
        field = dict(re.findall(r'(?m)^([A-Z][\w ]*): (.*)$', block.split('\n\n')[0]))
        geo = re.match(r'(-?\d+),(-?\d+),(\d+)x(\d+)', field.get('Geometry', ''))
        if not geo or field.get('Enabled', '1').strip() != '1':
            continue
        x, y, w, h = map(int, geo.groups())
        try:
            scale = float(field.get('Scale', '1'))
        except ValueError:
            scale = 1.0
        outs.append(Output(field.get('Name', '').strip(), scale, round(w * scale),
                           round(h * scale), x, y, True, not outs))
    return outs


def get_outputs() -> List[Output]:
    """Enumerate connected/enabled outputs via kscreen-doctor JSON, without it
    from KWin."""
    if is_nested():
        # One virtual output, the size of the Game Mode screen; scale 1.
        try:
            w, h = (int(x) for x in os.environ.get('JANUS_NESTED_SIZE', '').split('x'))
        except ValueError:
            w, h = 1280, 800
        return [Output('Janus', 1.0, w, h, 0, 0, True, True)]
    r = _kscreen('-j')
    if r is None or r.returncode != 0:
        info = dbus_call.call('org.kde.KWin', '/KWin', 'org.kde.KWin', 'supportInformation')
        return _kwin_outputs(str(info[0])) if info else []
    data = json.loads(r.stdout)
    outs: List[Output] = []
    for o in data.get('outputs', []):
        if not o.get('enabled'):
            continue
        modes = {m['id']: m for m in o.get('modes', [])}
        cur = modes.get(o.get('currentModeId'))
        size = (cur or {}).get('size') or o.get('size') or {}
        pos = o.get('pos') or {}
        outs.append(Output(
            name=o['name'],
            scale=float(o.get('scale', 1.0)),
            width=int(size.get('width', 0)),
            height=int(size.get('height', 0)),
            pos_x=int(pos.get('x', 0)),
            pos_y=int(pos.get('y', 0)),
            enabled=True,
            primary=(o.get('priority') == 1),
        ))
    return outs


def set_scale(output: str, scale: float) -> bool:
    """Set an output's scale (e.g. 1.0 for the session, 2.5 to restore)."""
    if is_nested():
        return True
    # kscreen-doctor accepts a dotted form: output.<name>.scale.<value>
    val = ('%g' % scale)
    r = _kscreen(f'output.{output}.scale.{val}')
    return r is not None and r.returncode == 0


# ---------------------------------------------------------------------------
# KWin window rules
# ---------------------------------------------------------------------------

@dataclass
class Tile:
    """One gamescope instance's placement (logical px; == physical at scale 1)."""
    wmclass: str        # unique per instance, e.g. "janus-p1"
    x: int
    y: int
    w: int = 0          # tile size; 0 = no size rule
    h: int = 0


def move_windows(geometry: Dict[str, tuple]) -> bool:
    """Move and resize running tiles: {wmclass: (x, y, w, h)}. gamescope's SDL
    window follows a resize live (new swapchain); the game inside keeps its
    resolution and is scaled into the new size. Rewrite the rules first
    (WaylandSession.update_tiles), or the forced position snaps back."""
    if not geometry:
        return True
    table = ',\n'.join(
        f'    "{c}": {{x: {int(x)}, y: {int(y)}, width: {int(w)}, height: {int(h)}}}'
        for c, (x, y, w, h) in geometry.items())
    return kwin_run_script(f"""\
var geo = {{
{table}
}};
var ws = workspace.windowList();
for (var i = 0; i < ws.length; i++) {{
    var g = geo["" + ws[i].resourceClass];
    if (g) {{
        ws[i].noBorder = true;
        ws[i].frameGeometry = g;
    }}
}}
""", name='janus-reflow')


def _rules_text(tiles: List[Tile], keep_above: bool = False,
                accept_focus: bool = True, disable_fsp: bool = True,
                user_rules: str = '', rule: int = _FORCE) -> str:
    """Render kwinrulesrc for the tiles.

    ``rule`` is how KWin applies them: ``_FORCE`` or ``_REMEMBER``.

    Focus-related knobs:

    * ``keep_above``   — force the tile always-on-top (``above``). Off by
      default: some setups route keyboard oddly when a game tile is kept
      above, so tiles stack normally unless asked.
    * ``accept_focus`` — force ``acceptfocus`` so KWin will give the tile
      keyboard focus at all.
    * ``disable_fsp``  — force focus-stealing-prevention to None (``fsplevel=0``)
      so the tile can activate / grab the keyboard when it maps, instead of the
      keys staying on the launching terminal/desktop. This is the usual fix for
      "the game window won't receive keyboard input" on KWin Wayland.
    """
    lines = []
    for t in tiles:
        block = [
            f'[{t.wmclass}]',
            f'Description=Janus tile {t.wmclass}',
            f'wmclass={t.wmclass}',
            f'wmclassmatch={_EXACT}',
            'wmclasscomplete=false',
            f'position={t.x},{t.y}',
            f'positionrule={rule}',
        ]
        if t.w > 0 and t.h > 0:
            # Without it KWin may keep the window at another size: one that
            # doesn't fit the output's logical size gets shrunk to it (a
            # 1920x540 tile came out 1280x540 on a screen that stayed at
            # 150 %), and some KWin versions keep the size a window had.
            block += [f'size={t.w},{t.h}', f'sizerule={rule}']
        block += [
            'noborder=true',
            f'noborderrule={rule}',
            'skiptaskbar=true',
            f'skiptaskbarrule={rule}',
        ]
        if keep_above:
            block += ['above=true', f'aboverule={rule}']
        if accept_focus:
            block += ['acceptfocus=true', f'acceptfocusrule={rule}']
        if disable_fsp:
            block += ['fsplevel=0', f'fsplevelrule={rule}']
        block.append('')
        lines += block
    return merge_rules(user_rules, [t.wmclass for t in tiles], '\n'.join(lines))


def _sections(text: str) -> List[tuple]:
    """kwinrulesrc as [(group name or '' before any group, [raw lines])]."""
    out = [('', [])]
    for line in text.splitlines():
        st = line.strip()
        if st.startswith('[') and st.endswith(']'):
            out.append((st[1:-1], []))
        else:
            out[-1][1].append(line)
    return out


def _is_janus_group(name: str) -> bool:
    return name.startswith('janus-p')


def merge_rules(user_text: str, names: List[str], janus_groups: str) -> str:
    """The user's own rules (*user_text*, kwinrulesrc as it was) with Janus's
    groups added in front: a session must not wipe the rules people keep
    there (their own size/position fixes, other apps' rules). Janus groups
    left over from an earlier session are dropped."""
    user_names: List[str] = []
    kept: List[str] = []
    for name, body in _sections(user_text or ''):
        if name == 'General':
            for line in body:
                k, _, v = line.partition('=')
                if k.strip() == 'rules':
                    user_names = [n for n in v.strip().split(',')
                                  if n and not _is_janus_group(n)]
            continue
        if name == '' or _is_janus_group(name):
            continue
        kept.append(f'[{name}]')
        kept += body
    while kept and not kept[-1].strip():
        kept.pop()
    all_names = list(names) + [n for n in user_names if n not in names]
    head = ['[General]', f'count={len(all_names)}', f'rules={",".join(all_names)}', '']
    text = '\n'.join(head) + '\n' + janus_groups
    if kept:
        text = text.rstrip('\n') + '\n\n' + '\n'.join(kept) + '\n'
    return text


def strip_janus_rules(text: str) -> Optional[str]:
    """*text* without Janus's groups; None when nothing else is left."""
    merged = merge_rules(text, [], '')
    return None if merged.startswith('[General]\ncount=0\n') else merged


def _read_rules() -> str:
    try:
        return KWINRULES.read_text(errors='replace')
    except OSError:
        return ''


# ---------------------------------------------------------------------------
# Session
# ---------------------------------------------------------------------------

class WaylandSession:
    """
    Context manager that applies Path A window management and guarantees
    restoration (atexit + SIGINT/SIGTERM, idempotent).

        with WaylandSession(tiles, scale_outputs={'HDMI-A-1'}) as s:
            # launch gamescope instances with SDL_VIDEO_WAYLAND_WMCLASS=<tile.wmclass>
            ...
    """

    def __init__(self, tiles: List[Tile],
                 scale_outputs: Optional[List[str]] = None,
                 hide_panel: bool = True,
                 install_signal_handlers: bool = True,
                 keep_above: bool = False,
                 accept_focus: bool = True,
                 disable_fsp: bool = True):
        self.tiles = tiles
        self.scale_outputs = list(scale_outputs or [])
        self.hide_panel = hide_panel
        # KWin window-rule focus knobs (see _rules_text).
        self.keep_above = keep_above
        self.accept_focus = accept_focus
        self.disable_fsp = disable_fsp
        # Read once, so a mid-session re-flow writes the same kind of rules.
        self.rule = _REMEMBER if window_rules.mode() == window_rules.REMEMBER else _FORCE
        # GUI callers run inside a Qt event loop and manage their own teardown;
        # they pass False so we don't clobber Qt's SIGINT/SIGTERM handling.
        self.install_signal_handlers = install_signal_handlers

        self._applied = False
        self._restored = False
        # saved state for restore
        self._saved_scales: Dict[str, float] = {}
        self._prev_desktop_scale: Optional[str] = None
        self._saved_panels: Optional[str] = None    # comma-joined hiding modes
        self._rules_written = False     # our groups are in kwinrulesrc
        self._rules_existed = False     # it existed before the session
        self._prev_sigint = None
        self._prev_sigterm = None

    # -- lifecycle ---------------------------------------------------------

    def setup(self) -> 'WaylandSession':
        if self._applied:
            return self
        self._applied = True

        # Register restore hooks BEFORE mutating anything.
        atexit.register(self.teardown)
        if self.install_signal_handlers:
            self._prev_sigint = signal.signal(signal.SIGINT, self._on_signal)
            self._prev_sigterm = signal.signal(signal.SIGTERM, self._on_signal)

        # 1. Scale -> 1.0 on the chosen outputs (save current first).
        current = {o.name: o.scale for o in get_outputs()}
        # The scale the player is used to, for the game's cursor: gamescope
        # passes it on at its bitmap size, so at scale 1.0 a game's arrow
        # came out a fraction of the desktop's (steam.cursor_size).
        self._prev_desktop_scale = os.environ.get(DESKTOP_SCALE_ENV)
        os.environ[DESKTOP_SCALE_ENV] = '%g' % max(
            [current[n] for n in self.scale_outputs if n in current] or [1.0])
        for name in self.scale_outputs:
            if name in current and abs(current[name] - 1.0) > 1e-3:
                self._saved_scales[name] = current[name]
                set_scale(name, 1.0)
                print(f"[janus] Wayland: {name} scale {current[name]:g} -> 1.0")
        if self._saved_scales:
            self._wait_scale_one()

        # 2. Hide panel (save current hiding modes).
        if self.hide_panel:
            saved = _plasma_eval(
                'var o=[];var ps=panels();'
                'for(var i=0;i<ps.length;i++)o.push(ps[i].hiding);'
                'print(o.join(","))')
            if saved:
                self._saved_panels = saved
                _plasma_eval(
                    'var ps=panels();'
                    'for(var i=0;i<ps.length;i++)ps[i].hiding="autohide";')
                print(f"[janus] Wayland: panel hidden (was: {saved})")

        # 3. Window rules, added to the user's own (removed again at teardown).
        if self.tiles:
            self._write_rules()
            print(f"[janus] Wayland: wrote {len(self.tiles)} window rule(s)")

        # 4. Nested KWin (Game Mode): launcher below the tiles.
        if is_nested():
            nested_session_windows(os.getpid(), True)

        return self

    def teardown(self) -> None:
        if not self._applied or self._restored:
            return
        self._restored = True

        if is_nested():
            try:
                nested_session_windows(os.getpid(), False)
            except Exception as e:
                print(f"[janus] Wayland: nested restore failed: {e}")

        # Rules first: take ours out, keep everything else (including rules
        # the user changed during the session).
        try:
            if self._rules_written:
                rest = strip_janus_rules(_read_rules())
                if rest is None and not self._rules_existed:
                    KWINRULES.unlink(missing_ok=True)
                else:
                    KWINRULES.write_text(rest or '[General]\ncount=0\nrules=\n')
                _kwin_reconfigure()
        except Exception as e:
            print(f"[janus] Wayland: rule restore failed: {e}")

        # Panel.
        try:
            if self._saved_panels is not None:
                modes = self._saved_panels.split(',')
                js = 'var ps=panels();' + ''.join(
                    f'if(ps[{i}])ps[{i}].hiding="{m}";'
                    for i, m in enumerate(modes))
                _plasma_eval(js)
        except Exception as e:
            print(f"[janus] Wayland: panel restore failed: {e}")

        # Scale.
        if self._prev_desktop_scale is None:
            os.environ.pop(DESKTOP_SCALE_ENV, None)
        else:
            os.environ[DESKTOP_SCALE_ENV] = self._prev_desktop_scale
        try:
            for name, scale in self._saved_scales.items():
                set_scale(name, scale)
                print(f"[janus] Wayland: {name} scale restored -> {scale:g}")
        except Exception as e:
            print(f"[janus] Wayland: scale restore failed: {e}")

    def _wait_scale_one(self, timeout: float = 4.0) -> None:
        """Wait until the outputs really are at scale 1.0. A tile window
        mapped before that is sized in the old logical pixels and clamped to
        the screen (at 150 %, a 1920x1080 screen is 1280x720 logical: a
        1920x540 tile came out 1280 wide). Set it again once; then go on."""
        end = time.monotonic() + timeout
        retried = False
        while True:
            now = {o.name: o.scale for o in get_outputs()}
            left = [n for n in self._saved_scales if abs(now.get(n, 1.0) - 1.0) > 1e-3]
            if not left:
                time.sleep(0.3)          # KWin re-lays out the outputs
                return
            if time.monotonic() > end:
                print(f"[janus] Wayland: WARNING: {', '.join(left)} still at scale "
                      f"{', '.join('%g' % now[n] for n in left)}; tiles may be clamped "
                      "to the screen's scaled size")
                return
            if not retried and time.monotonic() > end - timeout / 2:
                retried = True
                for n in left:
                    set_scale(n, 1.0)
            time.sleep(0.1)

    def update_tiles(self, tiles: List[Tile]) -> None:
        """Replace the window rules mid-session (a player joined or left;
        dynamic players). Windows already mapped keep their place until
        move_windows() moves them; a new tile's window gets its rule."""
        if not self._applied or self._restored:
            return
        self.tiles = list(tiles)
        self._write_rules()

    def _write_rules(self):
        if not self._rules_written:
            self._rules_existed = KWINRULES.exists()
            self._rules_written = True
        KWINRULES.parent.mkdir(parents=True, exist_ok=True)
        KWINRULES.write_text(_rules_text(
            self.tiles, keep_above=self.keep_above,
            accept_focus=self.accept_focus, disable_fsp=self.disable_fsp,
            user_rules=_read_rules(), rule=self.rule))
        _kwin_reconfigure()

    # -- internals ---------------------------------------------------------

    def _on_signal(self, signum, frame):
        self.teardown()
        # Chain to a Python handler; otherwise (SIG_DFL — SIGTERM always, SIGINT
        # when it started out ignored, e.g. a backgrounded script) unwind like
        # Ctrl-C. Re-killing ourselves with the default action used to skip the
        # caller's cleanup, leaving every game running on the restored desktop.
        prev = self._prev_sigint if signum == signal.SIGINT else self._prev_sigterm
        if callable(prev):
            prev(signum, frame)
        else:
            raise KeyboardInterrupt

    def __enter__(self):
        return self.setup()

    def __exit__(self, exc_type, exc, tb):
        self.teardown()
        return False


# ---------------------------------------------------------------------------
# Manual self-test:  python3 -m host.wayland_session
# Applies a 50/50 dummy session, waits for Enter, restores. Launch two
# gamescope cubes by hand (SDL_VIDEO_WAYLAND_WMCLASS=janus-p1 / janus-p2) to see
# them snap into place.
# ---------------------------------------------------------------------------

if __name__ == '__main__':
    if not is_kwin_wayland():
        print("Not a KWin Wayland session — nothing to do.")
        raise SystemExit(1)

    outs = get_outputs()
    print("Outputs:")
    for o in outs:
        print(f"  {o.name}: scale={o.scale:g} mode={o.width}x{o.height} "
              f"pos={o.pos_x},{o.pos_y} primary={o.primary}")

    target = next((o for o in outs if o.primary), outs[0])
    half = target.width // 2   # native px (scale will be 1.0)
    tiles = [Tile('janus-p1', 0, 0), Tile('janus-p2', half, 0)]
    print(f"\nApplying 50/50 split on {target.name} "
          f"({target.width}x{target.height} @ scale 1.0): "
          f"janus-p1@0,0  janus-p2@{half},0")

    with WaylandSession(tiles, scale_outputs=[target.name]):
        print("\nLaunch two cubes to test, e.g.:")
        print(f"  SDL_VIDEO_WAYLAND_WMCLASS=janus-p1 gamescope --backend sdl "
              f"-W {half} -H {target.height} -w {half} -h {target.height} "
              f"-r 60 -o 60 -b -- vkcube &")
        print(f"  SDL_VIDEO_WAYLAND_WMCLASS=janus-p2 gamescope --backend sdl "
              f"-W {half} -H {target.height} -w {half} -h {target.height} "
              f"-r 60 -o 60 -b -- vkcube &")
        try:
            input("\nPress Enter to restore... ")
        except (KeyboardInterrupt, EOFError):
            pass
    print("Restored.")
