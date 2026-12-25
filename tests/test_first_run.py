#!/usr/bin/env python3
"""first_run: when it's needed, and what Steam's logs say about a launch."""
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'src' / 'host'))
import first_run  # noqa: E402


def _logs(console='', compat=''):
    d = Path(tempfile.mkdtemp())
    (d / 'console_log.txt').write_text(console)
    (d / 'compat_log.txt').write_text(compat)
    return d


def _append(d, name, text):
    with open(d / name, 'a') as f:
        f.write(text)


def test_old_lines_ignored():
    d = _logs('[t] GameAction [AppID 5, ActionID 1] : LaunchApp changed task to Failed with ""\n',
              '[t] ReleaseSession: appID 5 session x released, 0 left\n')
    w = first_run.SteamLaunchWatch(5, d)
    w.poll(1.0)
    assert w.failed is None and w.released_at is None


def test_failed_with_reason():
    d = _logs()
    w = first_run.SteamLaunchWatch(1623730, d)
    _append(d, 'console_log.txt',
            '[t] GameAction [AppID 1623730, ActionID 2] : LaunchApp changed task to UpdatingAppTicket with ""\n'
            '[t] GameAction [AppID 1623730, ActionID 2] : LaunchApp failed with AppError_18 with ""\n'
            '[t] GameAction [AppID 1623730, ActionID 2] : LaunchApp changed task to Failed with ""\n')
    w.poll(1.0)
    assert w.failed == 'AppError_18'


def test_other_app_ignored():
    d = _logs()
    w = first_run.SteamLaunchWatch(548430, d)
    _append(d, 'console_log.txt',
            '[t] GameAction [AppID 5484300, ActionID 2] : LaunchApp changed task to Failed with ""\n')
    _append(d, 'compat_log.txt', '[t] ReleaseSession: appID 5484300 session x released, 0 left\n')
    w.poll(1.0)
    assert w.failed is None and w.released_at is None


def test_released_then_restarted():
    d = _logs()
    w = first_run.SteamLaunchWatch(548430, d)
    _append(d, 'compat_log.txt',
            '[t] StartSession: appID 548430 session b9d0\n'
            '[t] ReleaseSession: appID 548430 session b9d0 released, 0 left\n')
    w.poll(2.0)
    assert w.released_at == 2.0                 # the launch dialog was cancelled
    _append(d, 'compat_log.txt', '[t] StartSession: appID 548430 session c1e1\n')
    w.poll(3.0)
    assert w.released_at is None                # an install script step, then the game


def test_partial_line_waits():
    d = _logs()
    w = first_run.SteamLaunchWatch(7, d)
    _append(d, 'compat_log.txt', '[t] ReleaseSession: appID 7 session x released, 0 le')
    w.poll(1.0)
    assert w.released_at is None
    _append(d, 'compat_log.txt', 'ft\n')
    w.poll(2.0)
    assert w.released_at == 2.0


def test_no_logs_dir():
    w = first_run.SteamLaunchWatch(7, None)
    w.poll(1.0)
    assert w.failed is None and w.released_at is None


def test_needed_with_own_resolver():
    """onGameResolved doesn't skip the first run of a handler naming a .exe."""
    library = Path(tempfile.mkdtemp())
    game = SimpleNamespace(appid=7, library_path=library, install_dir=library / 'game')
    game.install_dir.mkdir()
    (game.install_dir / 'game.exe').write_bytes(b'MZ')

    def script(non_steam=False, **values):
        return SimpleNamespace(non_steam=non_steam, get=values.get,
                               has_hook=lambda name: name == 'onGameResolved')

    assert first_run.needed(game, script(exeName='game.exe'))
    assert first_run.needed(game, script(launchCommand='"My Game.exe" -x'))
    assert not first_run.needed(game, script(launchCommand='dotnet/dotnet game.dll'))
    assert not first_run.needed(game, script())
    assert not first_run.needed(game, script(non_steam=True, exeName='game.exe'))
    info = first_run.config_info(game)
    info.parent.mkdir(parents=True)
    info.write_text('')
    assert not first_run.needed(game, script(exeName='game.exe'))


if __name__ == '__main__':
    for name, f in list(globals().items()):
        if name.startswith('test_'):
            f()
    print('all passed')
