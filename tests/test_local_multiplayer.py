"""Game.localMultiplayer: tile collapse and controller merge."""
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src', 'host'))
import local_multiplayer as lm  # noqa: E402


def cfg(n, x, y, w, h, mon='DP-1'):
    return SimpleNamespace(instance_number=n, pos_x=x, pos_y=y, gamescope_width=w,
                           gamescope_height=h, monitor_name=mon)


def main():
    assert lm.bounding_tile([(0, 0, 1920, 540), (0, 540, 1920, 540)]) == (0, 0, 1920, 1080)
    assert lm.bounding_tile([(960, 0, 960, 540), (0, 540, 960, 540)]) == (0, 0, 1920, 1080)
    assert lm.merged_nodes([1, 2], None) is None
    assert lm.merged_nodes([2, 1], {1: ['/dev/a'], 2: ['/dev/b', '/dev/a']}) == ['/dev/b', '/dev/a']
    confs = [cfg(1, 0, 0, 1920, 540), cfg(2, 0, 540, 1920, 540), cfg(3, 1920, 0, 1920, 1080, 'HDMI-1')]
    one, nodes = lm.collapse(confs, {1: ['/dev/p1'], 2: ['/dev/p2'], 3: ['/dev/p3']})
    assert len(one) == 1 and one[0] is not confs[0]
    assert (one[0].pos_x, one[0].pos_y, one[0].gamescope_width, one[0].gamescope_height) == (0, 0, 1920, 1080)
    assert nodes[1] == ['/dev/p1', '/dev/p2', '/dev/p3']
    assert confs[0].gamescope_height == 540  # input untouched
    one, nodes = lm.collapse(confs[:2], None)
    assert nodes is None
    print('ALL PASS')


if __name__ == '__main__':
    main()
