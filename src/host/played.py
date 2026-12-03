"""When each game was last played, for Big Picture's games screen (most
recent first).

Janus starts games itself, not through Steam, so Steam's own "last played"
misses Janus sessions: `record()` notes every session Janus launches
(LauncherService.launch_config, both GUIs) in
~/.local/share/janus/played.json. For games never played through Janus,
Steam's `LastPlayed` (localconfig.vdf, apps/<appid>/LastPlayed) counts, so a
new user's recently played Steam games come first. The newer of the two wins.
"""

import json
import time
from pathlib import Path

_PATH = Path.home() / '.local' / 'share' / 'janus' / 'played.json'
_steam_cache: dict = {}          # localconfig path -> (mtime, {appid str: time})


def record(key) -> None:
    """A session of game *key* (Steam appid or non-Steam id) starts now."""
    times = janus_times()
    times[str(key)] = int(time.time())
    try:
        _PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp = _PATH.with_suffix('.tmp')
        tmp.write_text(json.dumps(times, indent=1))
        tmp.replace(_PATH)
    except OSError as e:
        print(f'[played] not recorded: {e}', flush=True)


def janus_times() -> dict:
    """{game key as str: Unix time} of the sessions Janus launched."""
    try:
        raw = json.loads(_PATH.read_text())
        return {str(k): int(v) for k, v in raw.items()}
    except (OSError, ValueError, TypeError, AttributeError):
        return {}


def steam_times() -> dict:
    """{appid as str: Unix time} from the owner account's localconfig.vdf
    (re-read only when the file changed)."""
    try:
        import steam_input
    except ImportError:
        from . import steam_input
    try:
        files = steam_input._localconfig_files()
    except Exception:
        return {}
    for f in files:
        try:
            mtime = f.stat().st_mtime
        except OSError:
            continue
        hit = _steam_cache.get(str(f))
        if hit and hit[0] == mtime:
            return hit[1]
        try:
            cfg = steam_input.parse_text_vdf(f.read_text(errors='replace'))
        except OSError:
            continue
        store = cfg.get('UserLocalConfigStore') or {}
        apps = {}
        for path in (('Software', 'Valve', 'Steam', 'apps'), ('apps',)):
            node = store
            for part in path:      # Steam's key case varies between clients
                node = next((v for k, v in node.items()
                             if k.lower() == part.lower() and isinstance(v, dict)), {})
            if any(isinstance(e, dict) and 'LastPlayed' in e for e in node.values()):
                apps = node
                break
        times = {}
        for appid, entry in apps.items():
            try:
                times[str(appid)] = int((entry or {}).get('LastPlayed', 0))
            except (TypeError, ValueError, AttributeError):
                pass
        _steam_cache[str(f)] = (mtime, times)
        return times
    return {}


def last_played() -> dict:
    """{game key as str: Unix time}: the newer of Janus's and Steam's."""
    times = dict(steam_times())
    for k, t in janus_times().items():
        times[k] = max(t, times.get(k, 0))
    return times
