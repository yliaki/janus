"""Shader caches: list them with their sizes and clear them.

Janus points every game's shader caches (NVIDIA GL, Mesa, DXVK, Fossilize/
vkd3d) at Steam's own `steamapps/shadercache/<appid>/` of the game's library
(perf.apply_shader_cache), like a Steam launch. Those folders are the bulk:
tens of GB on a big library, also for games long uninstalled. Smaller ones
sit in Janus's isolated homes (`profiles/<id>/<appid>/home/.cache/nvidia`,
mesa_shader_cache...).

Everything here is a cache: a game rebuilds it on its next start (with some
stutter at first), and Steam downloads its pre-compiled shaders again when
Shader Pre-Caching is on. Caches of games that are running are left alone.
"""

import os
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Set

import profiles as _profiles
import steam
from save_info import dir_stats, human_size

# Shader caches inside an isolated home's ~/.cache.
HOME_CACHE_NAMES = ('nvidia', 'mesa_shader_cache', 'mesa_shader_cache_db',
                    'radv_builtin_shaders', 'radv_builtin_shaders64')


@dataclass
class GameCache:
    appid: int
    name: str
    paths: List[Path] = field(default_factory=list)
    size: int = 0
    running: bool = False


def _names(dirs: List[Path]) -> Dict[int, str]:
    names = {}
    for d in dirs:
        for m in d.glob('appmanifest_*.acf'):
            st = steam.parse_vdf(m).get('AppState', {})
            if str(st.get('appid', '')).isdigit() and st.get('name'):
                names.setdefault(int(st['appid']), st['name'])
    return names


def running_appids() -> Set[int]:
    """Appids whose caches are in use: running games (SteamAppId in a
    process's environment: set by Steam and by Janus for every game it
    starts) and Steam's background shader processing (fossilize_replay with
    .../shadercache/<appid>/... on its command line)."""
    found = set()
    try:
        pids = [p for p in os.listdir('/proc') if p.isdigit()]
    except OSError:
        return found
    for pid in pids:
        try:
            with open(f'/proc/{pid}/environ', 'rb') as fh:
                env = fh.read()
        except OSError:
            continue
        m = re.search(rb'(?:^|\0)SteamAppId=(\d+)', env)
        if m and m.group(1) != b'0':
            found.add(int(m.group(1)))
        try:
            with open(f'/proc/{pid}/cmdline', 'rb') as fh:
                cmd = fh.read()
        except OSError:
            continue
        found.update(int(x) for x in re.findall(rb'/shadercache/(\d+)', cmd))
    return found


def _updating(dirs: List[Path]) -> Set[int]:
    """Appids Steam is installing or updating (StateFlags other than 4,
    "fully installed"): it may be writing their shader caches."""
    found = set()
    for d in dirs:
        for m in d.glob('appmanifest_*.acf'):
            st = steam.parse_vdf(m).get('AppState', {})
            if str(st.get('appid', '')).isdigit() and str(st.get('StateFlags', '4')) != '4':
                found.add(int(st['appid']))
    return found


def scan(steamapps_dirs: Optional[List[Path]] = None,
         profiles_dir: Optional[Path] = None) -> List[GameCache]:
    """Every game's shader caches, biggest first."""
    dirs = steam.all_steamapps_dirs() if steamapps_dirs is None else steamapps_dirs
    profiles_dir = Path(profiles_dir or _profiles.DATA_DIR)
    names = _names(dirs)
    running = running_appids() | _updating(dirs)
    games: Dict[int, GameCache] = {}

    def add(appid: int, path: Path):
        st = dir_stats(path)
        if not st or not st[0]:
            return
        g = games.setdefault(appid, GameCache(
            appid, names.get(appid, f'App {appid}'), running=appid in running))
        g.paths.append(path)
        g.size += st[0]

    for d in dirs:
        sc = d / 'shadercache'
        try:
            entries = list(os.scandir(sc))
        except OSError:
            continue
        for e in entries:
            if e.name.isdigit() and e.is_dir(follow_symlinks=False):
                add(int(e.name), Path(e.path))
    for home_cache in profiles_dir.glob('*/*/home/.cache'):
        appid = home_cache.parent.parent.name
        if not appid.isdigit():
            continue
        for n in HOME_CACHE_NAMES:
            p = home_cache / n
            if p.is_dir() and not p.is_symlink():
                add(int(appid), p)
    return sorted(games.values(), key=lambda g: g.size, reverse=True)


def clearable_size(games: List[GameCache]) -> int:
    return sum(g.size for g in games if not g.running)


def clear(games: List[GameCache]) -> int:
    """Delete the caches of every game in *games* that isn't running.
    Returns the bytes freed."""
    freed = 0
    for g in games:
        if g.running:
            continue
        for p in g.paths:
            st = dir_stats(p)
            shutil.rmtree(p, ignore_errors=True)
            if st and not p.exists():
                freed += st[0]
    return freed


def summary(games: List[GameCache]) -> str:
    total = clearable_size(games)
    busy = [g.name for g in games if g.running]
    s = (f"Clearing the shader caches of {sum(not g.running for g in games)} "
         f"game(s) frees {human_size(total)}.")
    if busy:
        s += f" In use now (running, or Steam is updating them), left alone: {', '.join(busy)}."
    return s
