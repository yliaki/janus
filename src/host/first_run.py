"""A Proton game Steam has never started: start it once through Steam.

Steam creates a Proton game's prefix (compatdata/<appid>, with its
config_info naming the Proton build) and runs its install scripts
(redistributables, sometimes the game's own setup) the first time the game
is played from Steam. Janus needs both: without config_info a Windows build
isn't recognised as a Proton game at all ("no Wine prefix", "No executable
found"). So when a launch finds a Windows build without it, Janus starts the
game once through Steam (steam://rungameid), waits for Steam to set it up and
the game to run, closes it again, and carries on with the launch.

The wait ends early when the player cancels it (the GUIs' Cancel), when Steam
fails the launch (console_log.txt: "LaunchApp changed task to Failed"), when
the launch is cancelled in Steam (a dialog such as the launch options: Steam
logs nothing in console_log, but compat_log.txt releases the app's Proton
session, "ReleaseSession: appID <id> ... 0 left", with no game running), or
when the game quits before Steam set it up.
"""

import os
import re
import signal
import subprocess
import time
from pathlib import Path
from typing import Callable, List, Optional

try:
    import prereqs
    import steam
except ImportError:                    # imported as src.host.first_run
    from . import prereqs, steam


def config_info(game) -> Path:
    return Path(game.library_path) / 'compatdata' / str(game.appid) / 'config_info'


def needed(game, script=None) -> bool:
    """True for a Steam game whose Windows build is installed but which Steam
    has never started (no Proton prefix yet). Never for non-Steam games. A
    handler that resolves the game itself (Game.onGameResolved) needs it only
    if it names a .exe, which takes Proton whatever the hook does."""
    if script is not None:
        if getattr(script, 'non_steam', False):
            return False
        if script.has_hook('onGameResolved') and not _names_exe(script):
            return False
    try:
        if config_info(game).exists():
            return False
        return prereqs.installed_build(game.install_dir) == prereqs.WINDOWS
    except (OSError, AttributeError):
        return False


def _names_exe(script) -> bool:
    """True if the handler's launch command, else its executable, is a .exe."""
    command = script.get('launchCommand')
    if command:
        try:
            command = steam._launch_command_parts(command)[0]
        except (ValueError, IndexError):
            return False
    return (command or script.get('exeName') or '').lower().endswith('.exe')


def message(game) -> str:
    name = game.name or f'app {game.appid}'
    return (f'{name} has never been started from Steam, so Steam hasn\'t set it up '
            f'yet (its Proton prefix, its installers). Janus starts it once through '
            f'Steam now and closes it again; then the session starts.')


def _steam_game_pids(appid: int):
    """Processes Steam started for *appid* (SteamAppId in their environment,
    or Steam's reaper "SteamLaunch AppId=<appid>"), never Janus's own."""
    me = os.getpid()
    env_mark = f'SteamAppId={appid}\0'.encode()
    arg_mark = f'AppId={appid}'.encode()
    pids = []
    for entry in os.listdir('/proc'):
        if not entry.isdigit() or int(entry) == me:
            continue
        try:
            with open(f'/proc/{entry}/cmdline', 'rb') as f:
                cmd = f.read()
            with open(f'/proc/{entry}/environ', 'rb') as f:
                env = f.read()
        except OSError:
            continue
        if b'libjanus' in env:
            continue                          # a Janus session's process
        if arg_mark + b'\0' in cmd + b'\0' or env_mark in env:
            pids.append(int(entry))
    return pids


CANCELLED = 'Cancelled.'
# How long Steam may sit with the launch gone (session released, nothing
# running) before Janus stops waiting: Steam releases the session of an install
# script step too, and starts the game's own one right after.
GIVE_UP_AFTER = 10.0


class _LogTail:
    """New lines of one of Steam's logs since the launch was asked for."""

    def __init__(self, path: Optional[Path]):
        self.path = path
        self.pos = self._size()

    def _size(self) -> int:
        try:
            return self.path.stat().st_size if self.path else 0
        except OSError:
            return 0

    def lines(self) -> List[str]:
        if self.path is None:
            return []
        size = self._size()
        if size < self.pos:                  # rotated (Steam keeps *.previous.txt)
            self.pos = 0
        if size == self.pos:
            return []
        try:
            with open(self.path, 'rb') as f:
                f.seek(self.pos)
                data = f.read(size - self.pos)
        except OSError:
            return []
        cut = data.rfind(b'\n') + 1          # only whole lines; the rest next time
        self.pos += cut
        return data[:cut].decode('utf-8', 'replace').splitlines()


class SteamLaunchWatch:
    """What Steam's logs say about the launch of *appid*: failed (the reason,
    else None) and whether its Proton session is currently released."""

    def __init__(self, appid: int, logs_dir: Optional[Path]):
        self.appid = int(appid)
        self.console = _LogTail(logs_dir / 'console_log.txt' if logs_dir else None)
        self.compat = _LogTail(logs_dir / 'compat_log.txt' if logs_dir else None)
        self.failed: Optional[str] = None
        self.released_at: Optional[float] = None
        a = self.appid
        self._fail_reason = re.compile(rf'GameAction \[AppID {a}, ActionID \d+\] : \w+ failed with (\S+)')
        self._failed = re.compile(rf'GameAction \[AppID {a}, ActionID \d+\] : \w+ changed task to Failed')
        self._start = re.compile(rf'StartSession: appID {a} ')
        self._release = re.compile(rf'ReleaseSession: appID {a} .*\b0 left')

    def poll(self, now: float):
        reason = None
        for line in self.console.lines():
            m = self._fail_reason.search(line)
            if m:
                reason = m.group(1)
            if self._failed.search(line):
                self.failed = reason or 'unknown error'
        for line in self.compat.lines():
            if self._start.search(line):
                self.released_at = None
            elif self._release.search(line):
                self.released_at = now


def _steam_logs_dir() -> Optional[Path]:
    try:
        d = steam.find_steam_root() / 'logs'
    except Exception:
        return None
    return d if d.is_dir() else None


def run(game, progress: Callable[[str], None] = print, timeout: float = 900,
        cancelled: Optional[Callable[[], bool]] = None) -> Optional[str]:
    """Start *game* once through Steam and close it when it runs. Returns
    None when the prefix exists afterwards, CANCELLED when *cancelled()*
    turned true, else why not."""
    name = game.name or f'app {game.appid}'
    if not prereqs.steam_running():
        return f'Steam is not running: start Steam, then launch {name} again.'
    progress(f'Starting {name} once through Steam…')
    watch = SteamLaunchWatch(game.appid, _steam_logs_dir())
    try:
        subprocess.Popen(['steam', f'steam://rungameid/{game.appid}'],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError as e:
        return f"Couldn't ask Steam to start {name}: {e}"
    start = time.monotonic()
    seen = None                                  # when the game was first seen running
    gone = None                                  # since when it no longer runs
    told = False
    while time.monotonic() - start < timeout:
        time.sleep(1)
        now = time.monotonic()
        if cancelled is not None and cancelled():
            progress(f'Cancelling: closing {name}…')
            _close(game.appid)
            return CANCELLED
        running = _steam_game_pids(game.appid)
        watch.poll(now)
        if running and seen is None:
            seen = now
            progress(f'Steam is setting {name} up…')
        gone = None if running else (gone or now)
        if not told and seen is None and now - start > 20:
            told = True
            progress(f'Waiting for Steam to start {name} (answer any Steam dialog)…')
        # Running for a while with its prefix in place: Steam's part is done
        # (install scripts run before the game itself starts). A game that
        # quit by itself after that is done too.
        quiet = not running and gone is not None and now - gone > GIVE_UP_AFTER
        if seen is not None and config_info(game).exists() \
                and (now - seen > 15 or quiet):
            break
        if running:
            continue
        if watch.failed:
            return (f'Steam couldn\'t start {name} ({watch.failed}). Start it once '
                    f'from Steam yourself, then launch it again.')
        if watch.released_at is not None and now - watch.released_at > GIVE_UP_AFTER:
            return (f'{name} was not started: the launch was cancelled in Steam. '
                    f'Launch it again to let Steam set it up.')
        if seen is not None and quiet:
            return (f'{name} quit before Steam finished setting it up. Start it '
                    f'once from Steam yourself, then launch it again.')
    else:
        _close(game.appid)
        return (f'Steam didn\'t start {name} within {int(timeout / 60)} minutes. '
                f'Start it once from Steam yourself, then launch it again.')
    progress(f'Closing {name} again…')
    _close(game.appid)
    return None if config_info(game).exists() else \
        f'Steam started {name} but made no Proton prefix for it.'


def _close(appid: int):
    for sig, wait in ((signal.SIGTERM, 5), (signal.SIGKILL, 5)):
        pids = _steam_game_pids(appid)
        if not pids:
            break
        for pid in pids:
            try:
                os.kill(pid, sig)
            except OSError:
                pass
        end = time.monotonic() + wait
        while time.monotonic() < end and _steam_game_pids(appid):
            time.sleep(0.5)
    time.sleep(3)          # let Steam notice the game stopped before the session starts
