#!/usr/bin/env python3
"""Janus.glob matches Python's recursive glob, without following links that
lead "**" out of the searched folder; a profile search can be cancelled."""
import os
import sys
import tempfile
from glob import glob
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'src' / 'host'))
from safe_glob import safe_glob  # noqa: E402


def tree():
    t = Path(tempfile.mkdtemp()).resolve()
    for f in ('g/a/b/x.sav', 'g/a/x.sav', 'g/x.sav', 'g/.h/x.sav', 'g/a[1]/y.sav',
              'other/deep/linked.sav', 'outside.sav'):
        (t / f).parent.mkdir(parents=True, exist_ok=True)
        (t / f).write_text('')
    (t / 'g/a/link').symlink_to(t / 'other')        # an ordinary folder link
    (t / 'g/filelink.sav').symlink_to(t / 'outside.sav')
    (t / 'g/gone').symlink_to(t / 'nowhere')
    return t


def test_same_as_glob():
    g = str(tree() / 'g')
    for pat in ('/**', '/**/', '/**/*.sav', '/**/x.sav', '/**/a/**/*.sav', '/a*/**/*.sav',
                '/**/link/**', '/*/b/*.sav', '/**/**/y.sav', '/x.sav', '/nothing/**',
                '/**/.h/*.sav'):
        mine, theirs = safe_glob(g + pat), glob(g + pat, recursive=True)
        # (glob lists a match twice for "**/**"; only the set matters)
        assert set(mine) == set(theirs), (pat, sorted(mine), sorted(theirs))


def test_skips_links_out():
    t = tree()
    g = t / 'g'
    want = sorted(safe_glob(f'{g}/**/*.sav'))
    (g / 'root').symlink_to('/')
    (g / 'up').symlink_to(t)
    (g / 'a/b/loop').symlink_to('..')
    (g / 'dosdevices').mkdir()
    (g / 'dosdevices/d:').symlink_to(t / 'other')
    assert sorted(safe_glob(f'{g}/**/*.sav')) == want
    # Named outright, a link is still followed.
    assert safe_glob(f'{g}/dosdevices/d:/deep/*.sav')


def test_cancel():
    g = tree() / 'g'
    assert safe_glob(f'{g}/**/*.sav', lambda: True) == []
    import save_info

    class Prof:
        id, owner = 'p', False

        def data_dir(self, key):
            return g

    args = (1, None, {}, [Prof()], lambda p: 'own')
    assert save_info.profile_texts(*args)['p']
    assert save_info.profile_texts(*args, cancelled=lambda: True) == {}


if __name__ == '__main__':
    test_same_as_glob()
    test_skips_links_out()
    test_cancel()
    print('ok')
