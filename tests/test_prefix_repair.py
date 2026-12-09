#!/usr/bin/env python3
"""A smart prefix whose game moved to another Steam library gets its
dangling drive_c links re-pointed (steam._repair_prefix_links)."""
import os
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
    assert os.readlink(dst / 'windows') == str((t / 'new/pfx/drive_c/windows').resolve())
    assert not (dst / 'vrclient').is_symlink()
    assert (dst / 'users').is_dir()
    assert steam._repair_prefix_links(t / 'new', t / 'prof') == 0


if __name__ == '__main__':
    test_relinks_moved_compatdata()
    print('ok')
