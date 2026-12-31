#!/usr/bin/env python3
"""A smart prefix whose game moved to another Steam library gets its
dangling drive_c links re-pointed (steam._repair_prefix_links)."""
import os
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'src' / 'host'))
import steam  # noqa: E402


def test_relinks_moved_compatdata():
    t = Path(tempfile.mkdtemp())
    (t / 'new/pfx/drive_c/windows').mkdir(parents=True)
    dst = t / 'prof/pfx/drive_c'
    dst.mkdir(parents=True)
    (dst / 'windows').symlink_to(t / 'old/pfx/drive_c/windows')     # dangling
    (dst / 'vrclient').symlink_to(t / 'old/pfx/drive_c/vrclient')   # dangling, gone
    (dst / 'users').mkdir()
    assert steam._repair_prefix_links(t / 'new', t / 'prof') == 2
    assert (dst / 'windows').is_dir() and not (dst / 'windows').is_symlink()
    assert not os.path.lexists(dst / 'vrclient')
    assert (dst / 'users').is_dir()
    assert steam._repair_prefix_links(t / 'new', t / 'prof') == 0


def test_instance_writes_stay_in_its_prefix():
    t = Path(tempfile.mkdtemp())
    real = t / 'real/pfx/drive_c'
    (real / 'windows/system32').mkdir(parents=True)
    (real / 'windows/system32/a.dll').write_text('real')
    (real / 'windows/list.vdf').write_text('real')
    (real / 'windows/system32/rel.dll').symlink_to('a.dll')
    steam._isolate_proton_prefix(t / 'real', t / 'prof')
    mine = t / 'prof/pfx/drive_c/windows/system32'
    assert not mine.is_symlink() and (mine / 'a.dll').read_text() == 'real'
    assert os.readlink(mine / 'rel.dll') == 'a.dll'
    vdf = mine.parent / 'list.vdf'
    assert not vdf.is_symlink()
    vdf.write_text('mine')                  # rewritten in place
    assert (real / 'windows/list.vdf').read_text() == 'real'
    vdf.unlink()
    vdf.symlink_to((real / 'windows/list.vdf').resolve())   # as an earlier link tree had it
    steam._repair_prefix_links(t / 'real', t / 'prof')
    assert not vdf.is_symlink()
    (mine / 'a.dll').unlink()               # as Proton's try_copy does
    (mine / 'a.dll').write_text('mine')
    assert (real / 'windows/system32/a.dll').read_text() == 'real'
    (real / 'windows/system32/new.dll').write_text('later')
    assert steam._repair_prefix_links(t / 'real', t / 'prof') == 0
    assert (mine / 'new.dll').read_text() == 'later'
    assert (mine / 'a.dll').read_text() == 'mine'


def test_links_follow_a_moved_game():
    for case in ('moved', 'copied', 'removed'):
        t = Path(tempfile.mkdtemp()).resolve()
        src = t / 'a/compatdata/123'
        system32 = 'pfx/drive_c/windows/system32'
        (src / system32).mkdir(parents=True)
        (src / system32 / 'a.dll').write_text('a')
        (src / system32 / 'gone.dll').write_text('g')
        (src / 'pfx/extra').mkdir()
        steam._isolate_proton_prefix(src, t / 'prof')
        mine = t / 'prof' / system32
        (mine / 'own.dll').write_text('mine')
        new = src
        if case != 'removed':
            new = t / 'b/compatdata/123'
            new.parent.mkdir(parents=True)
            if case == 'moved':
                src.rename(new)
            else:
                shutil.copytree(src, new, symlinks=True)
        (new / system32 / 'gone.dll').unlink()
        steam._repair_prefix_links(new, t / 'prof')
        assert os.readlink(mine / 'a.dll') == str(new / system32 / 'a.dll'), case
        assert os.readlink(t / 'prof/pfx/extra') == str(new / 'pfx/extra'), case
        assert not os.path.lexists(mine / 'gone.dll'), case
        assert (mine / 'own.dll').read_text() == 'mine'
        shutil.rmtree(t)


if __name__ == '__main__':
    test_links_follow_a_moved_game()
    test_instance_writes_stay_in_its_prefix()
    test_relinks_moved_compatdata()
    print('ok')
