"""Game.localMultiplayer: tile collapse and controller merge."""
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src', 'host'))
import local_multiplayer as lm  # noqa: E402


def cfg(n, x, y, w, h, mon='DP-1'):
    return SimpleNamespace(instance_number=n, pos_x=x, pos_y=y, gamescope_width=w,
                           gamescope_height=h, monitor_name=mon)


def graceful_stop():
    """Game.gracefulStop: only the named game process of our own session is asked, and gets its time."""
    import subprocess
    import tempfile
    import time
    import janus_procs
    mark = f'janus-test-{os.getpid()}'
    saved = os.path.join(tempfile.mkdtemp(), 'saved')
    code = ("import signal,sys,time\n"
            "def bye(*a): time.sleep(.3); open(sys.argv[2],'w').close(); sys.exit(0)\n"
            "signal.signal(signal.SIGTERM,bye); print('up',flush=True); time.sleep(60)")

    def start(name, marked):
        env = {**os.environ, **({'JANUS_TEST_MARK': mark} if marked else {})}
        p = subprocess.Popen([sys.executable, '-c', code, name, saved], env=env, stdout=subprocess.PIPE)
        p.stdout.readline()
        return p
    game, other, foreign = start('Game.dll', True), start('Other.dll', True), start('Game.dll', False)
    try:
        # Reap the game as Janus's worker thread does.
        import threading
        threading.Thread(target=game.wait, daemon=True).start()
        ask = lambda spec: janus_procs.close_gracefully(spec, marker=mark.encode())  # noqa: E731
        assert ask(None) == 0 and ask({}) == 0 and ask({'match': 'Nothing.dll'}) == 0
        t = time.monotonic()
        assert ask({'match': 'Game.dll', 'seconds': 10}) == 1
        assert os.path.exists(saved) and time.monotonic() - t < 5
        assert other.poll() is None and foreign.poll() is None
    finally:
        for p in (game, other, foreign):
            if p.poll() is None:
                p.kill()


STUB = '''
import json, os, sys, time
sys.path.insert(0, %r)
import padd
padd.__file__ = __file__
count = [20]
def fake(tag):
    count[0] += 1
    return os.open('/dev/null', os.O_RDWR), [f'/fake/event{count[0]}']
padd.create_xbox_pad, padd.wait_accessible = fake, lambda *a, **k: True
if sys.argv[1] == 'remap':
    cfg = json.load(open(sys.argv[sys.argv.index('--config') + 1]))
    with open(os.environ['STUB_LOG'], 'a') as f:
        f.write(json.dumps([os.environ.get('JANUS_PADD_GREET', ''), [[p['player'], p['name'], bool(p.get('spare'))] for p in cfg['players']]]) + chr(10))
    time.sleep(60)
else:
    padd.main()
'''


def spare_pads():
    """Game.localJoin: spare virtual pads are there from the start; a late controller takes one over. No real devices."""
    import json
    import tempfile
    import time
    import unittest.mock as mock
    import padd
    sheet = {'localJoin': True, 'maxPlayers': 4}
    script = SimpleNamespace(get=lambda k, d=None: sheet.get(k, d))
    assert lm.spare_numbers(script, [1, 2], True) == [3, 4]
    assert lm.spare_numbers(script, [1, 2], False) == [] and lm.spare_numbers(None, [1], True) == []
    sheet['maxPlayers'] = 2
    assert lm.spare_numbers(script, [1, 2], True) == []
    one, nodes = lm.collapse([cfg(1, 0, 0, 10, 10)], {1: ['/a'], 2: ['/b'], 3: ['/c']}, [2, 3])
    assert len(one) == 1 and nodes[1] == ['/a', '/b', '/c']

    d = tempfile.mkdtemp()
    stub, log = os.path.join(d, 'stub.py'), os.path.join(d, 'log')
    with open(stub, 'w') as f:
        f.write(STUB % os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'host'))
    from pathlib import Path
    person = lambda n, c: {'player': int(n), 'node': c, 'vid': 1, 'pid': 2, 'uniq': '', 'phys': '', 'name': c}  # noqa: E731

    def lines(n):
        for _ in range(100):
            got = [json.loads(x) for x in open(log)] if os.path.exists(log) else []
            if len(got) >= n:
                return got
            time.sleep(.05)
        raise AssertionError(got)
    with mock.patch.multiple(padd, __file__=stub, RUN_ROOT=Path(d), LOG_ROOT=Path(d)), \
            mock.patch.object(padd.PadDaemon, '_player', staticmethod(person)), \
            mock.patch.dict(os.environ, STUB_LOG=log):
        daemon = padd.PadDaemon('t', [(1, 'A'), (2, 'B')], spares=[3, 4])
        nodes = dict(daemon.start())
        try:
            assert sorted(nodes) == [1, 2, 3, 4] and daemon.spares() == [3, 4]
            assert lines(1)[0] == ['', [[1, 'A', False], [2, 'B', False], [3, '', True], [4, '', True]]]
            daemon.assign_spare(3, 'C')
            assert daemon.spares() == [4] and daemon.nodes == nodes      # the game's devices stay
            assert lines(2)[1] == ['3', [[1, 'A', False], [2, 'B', False], [3, 'C', False], [4, '', True]]]
            daemon.assign_spare(4, 'D')                                   # P3 isn't greeted again
            assert lines(3)[2][0] == '4' and daemon.spares() == []
            try:
                daemon.assign_spare(4, 'E')
                raise AssertionError('a taken pad was given away')
            except padd.PadDaemonError:
                pass
        finally:
            daemon.stop()

    # The remapper: a spare pad is nobody's by accident, a joiner's Start arrives once.
    sdl = mock.MagicMock()
    sdl.SDL_NumJoysticks.return_value = 1
    sdl.SDL_JoystickPathForIndex.return_value = b'/dev/input/event9999'
    sdl.SDL_JoystickGetDeviceInstanceID.return_value = 7
    sdl.SDL_GameControllerGetButton.return_value = sdl.SDL_GameControllerGetAxis.return_value = 0
    sdl.SDL_GameControllerName.return_value = b'C'
    ident = {'node': '/dev/input/event9999', 'vid': 1, 'pid': 2, 'uniq': '', 'phys': 'usb-1', 'name': 'C'}
    blank = {'player': 4, 'spare': True, 'node': '', 'vid': 0, 'pid': 0, 'uniq': '', 'phys': '', 'name': ''}
    fd = os.open('/dev/null', os.O_RDWR)
    with mock.patch.multiple(padd, load_sdl=lambda: sdl, init_sdl=lambda s: None, node_identity=lambda n: ident):
        assert padd.Remapper({'players': [dict(blank)]}, {4: fd}, None).by_iid == {}
        c = dict(person(3, '/dev/input/event9999'), phys='usb-1')
        assert padd.Remapper({'players': [dict(c)]}, {3: fd}, None).players[0]['out'].state[(1, padd.START)] == 0
        os.environ['JANUS_PADD_GREET'] = '3'
        r = padd.Remapper({'players': [c, blank]}, {3: fd, 4: fd}, None)
        state = r.players[0]['out'].state
        assert r.by_iid[7]['player'] == 3 and state[(1, padd.START)] == 1 and 'JANUS_PADD_GREET' not in os.environ
        r._reconcile()
        r._end_greeting()
        assert state[(1, padd.START)] == 1       # long enough for a game to see it
        time.sleep(.2)
        r._end_greeting()
        assert state[(1, padd.START)] == 0
    os.close(fd)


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
    graceful_stop()
    spare_pads()
    print('ALL PASS')


if __name__ == '__main__':
    main()
