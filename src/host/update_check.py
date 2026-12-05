"""Is a newer Janus released? For the apps' "Janus X is available" notice.

The newest release is the latest GitHub release of the Janus repository (the
website's Download page links the same one). It is asked at most once a day
(CHECK_EVERY), in the background, and the answer is cached in
~/.cache/janus/latest-release.json, so the apps start with the last known
answer and work offline. Any failure just means "nothing to tell".

The popup is shown once per new version (dismissed versions are remembered in
~/.config/janus/update-notice.json); the apps' smaller lasting hint stays until
Janus is updated.

Environment:
    JANUS_NO_UPDATE_CHECK=1   never ask (and never tell)
    JANUS_RELEASES_URL=<url>  where to ask instead of GitHub's API (tests);
                              it must answer like GitHub: {"tag_name": "v1.2.3", ...}
"""

import json
import os
import time
from pathlib import Path
from typing import Optional

try:
    import version
except ImportError:                    # imported as src.host.update_check
    from . import version

RELEASES_URL = 'https://api.github.com/repos/yliaki/janus/releases/latest'
DOWNLOAD_PAGE = 'https://janus-split-screen.org/download/'
CHECK_EVERY = 24 * 3600
TIMEOUT = 10


def enabled() -> bool:
    return os.environ.get('JANUS_NO_UPDATE_CHECK', '') in ('', '0')


def _releases_url() -> str:
    return os.environ.get('JANUS_RELEASES_URL') or RELEASES_URL


def _cache_path() -> Path:
    base = os.environ.get('XDG_CACHE_HOME') or str(Path.home() / '.cache')
    return Path(base) / 'janus' / 'latest-release.json'


def _notice_path() -> Path:
    base = os.environ.get('XDG_CONFIG_HOME') or str(Path.home() / '.config')
    return Path(base) / 'janus' / 'update-notice.json'


def _read_json(p: Path) -> dict:
    try:
        d = json.loads(p.read_text())
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_json(p: Path, d: dict):
    try:
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix('.tmp')
        tmp.write_text(json.dumps(d))
        tmp.replace(p)
    except OSError:
        pass


def _tag_version(tag) -> Optional[str]:
    """'v1.0.2' -> '1.0.2'; None for anything that isn't a version."""
    v = str(tag or '').strip().lstrip('vV')
    return v if version.parse(v) else None


def cached() -> Optional[str]:
    """The newest release as last fetched, without asking (from this URL)."""
    c = _read_json(_cache_path())
    return c.get('version') if c.get('url') == _releases_url() else None


def fetch() -> Optional[str]:
    """Ask for the newest release now. None when it can't be told."""
    try:
        import hub                       # its HTTP client: proxies, User-Agent
    except ImportError:
        from . import hub
    try:
        status, body = hub._fetch(_releases_url(),
                                  {'Accept': 'application/vnd.github+json',
                                   'User-Agent': hub.USER_AGENT},
                                  TIMEOUT, 1024 * 1024)
        if status != 200:
            return None
        d = json.loads(body)
    except Exception:
        return None
    if not isinstance(d, dict) or d.get('draft') or d.get('prerelease'):
        return None
    return _tag_version(d.get('tag_name'))


def latest(force: bool = False) -> Optional[str]:
    """The newest released Janus: asked at most once per CHECK_EVERY (else
    the cached answer; *force* asks anyway). None when unknown."""
    if not enabled():
        return None
    c = _read_json(_cache_path())
    same = c.get('url') == _releases_url()
    if same and not force and time.time() - float(c.get('time') or 0) < CHECK_EVERY:
        return c.get('version')
    v = fetch()
    if v is None:
        # Unreachable: keep the last answer, and ask again next time (not
        # before CHECK_EVERY if it did answer before).
        return c.get('version') if same else None
    _write_json(_cache_path(), {'url': _releases_url(), 'time': time.time(), 'version': v})
    return v


def newer(latest_version: Optional[str], current: Optional[str] = None) -> bool:
    """Is *latest_version* newer than this Janus (or *current*)?"""
    if not latest_version:
        return False
    have = version.parse(current or version.janus_version())
    want = version.parse(latest_version)
    return bool(have) and bool(want) and want > have


def available(force: bool = False) -> Optional[str]:
    """The newer Janus to tell about, or None."""
    v = latest(force)
    return v if newer(v) else None


def cached_available() -> Optional[str]:
    """available() from the cache only (no network): for the first paint."""
    if not enabled():
        return None
    v = cached()
    return v if newer(v) else None


def should_notify(v: Optional[str]) -> bool:
    """Show the popup for *v*? Once per version."""
    return bool(v) and _read_json(_notice_path()).get('dismissed') != v


def dismiss(v: str):
    """The popup for *v* was shown: don't show it again."""
    _write_json(_notice_path(), {'dismissed': v})


def _current() -> str:
    """This Janus's version without its build suffix ('1.0.1+git…' -> '1.0.1')."""
    return version.janus_version().split('+')[0].split('-')[0]


def message(v: str) -> str:
    return (f'Janus {v} is available (you have {_current()}). '
            f'Download it from {DOWNLOAD_PAGE} and install it over this one: '
            'your settings, profiles, saves and handlers are kept.')


def hint(v: str) -> str:
    """The lasting one-line hint."""
    return f'Janus {v} is available: {DOWNLOAD_PAGE}'
