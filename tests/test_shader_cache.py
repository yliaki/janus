#!/usr/bin/env python3
"""shader_cache.py: per-game sizes from every library's shadercache/<appid>
and the isolated homes' ~/.cache; clearing leaves games being updated alone."""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'src' / 'host'))
import shader_cache  # noqa: E402


def _file(p: Path, n: int):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b'x' * n)


def test_scan_and_clear():
    t = Path(tempfile.mkdtemp())
    lib = t / 'lib/steamapps'
    _file(lib / 'shadercache/10/fozpipelinesv6/a.foz', 3000)
    _file(lib / 'shadercache/20/nvidiav1/GLCache/b', 1000)
    (lib / 'appmanifest_10.acf').write_text(
        '"AppState"\n{\n "appid" "10"\n "name" "Ten"\n "StateFlags" "4"\n}\n')
    (lib / 'appmanifest_20.acf').write_text(
        '"AppState"\n{\n "appid" "20"\n "name" "Twenty"\n "StateFlags" "1026"\n}\n')
    profs = t / 'profiles'
    _file(profs / 'p_1/10/home/.cache/nvidia/GLCache/c', 500)
    _file(profs / 'p_1/10/home/.cache/other/keep', 700)        # not a shader cache

    games = shader_cache.scan([lib], profs)
    by = {g.appid: g for g in games}
    assert by[10].name == 'Ten' and by[10].size == 3500 and len(by[10].paths) == 2
    assert by[20].running                       # Steam is updating it
    assert shader_cache.clearable_size(games) == 3500

    assert shader_cache.clear(games) == 3500
    assert not (lib / 'shadercache/10').exists()
    assert not (profs / 'p_1/10/home/.cache/nvidia').exists()
    assert (profs / 'p_1/10/home/.cache/other/keep').exists()
    assert (lib / 'shadercache/20').exists()


if __name__ == '__main__':
    test_scan_and_clear()
    print('ok')
