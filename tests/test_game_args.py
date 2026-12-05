#!/usr/bin/env python3
"""game_args.py: a handler's renderer flag replaces a clashing saved one."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'src' / 'host'))
import game_args  # noqa: E402

EXE = 'Z:\\game\\Ride-Win64-Shipping.exe'


def test_saved_renderer_dropped():
    cmd = ['proton', 'run', EXE, '-dx11', '-ResX=960', '-ResY=1080', '-fullscreen']
    out, dropped = game_args.drop_conflicting(cmd, ['-dx12', '-ResX=960', '-ResY=1080'])
    assert out == ['proton', 'run', EXE, '-ResX=960', '-ResY=1080', '-fullscreen']
    assert dropped == ['-dx11']


def test_case_and_spellings():
    out, dropped = game_args.drop_conflicting([EXE, '-D3D11', '-Vulkan', '-log'], ['-dx12'])
    assert out == [EXE, '-log'] and dropped == ['-D3D11', '-Vulkan']


def test_same_flag_kept():
    out, dropped = game_args.drop_conflicting([EXE, '-dx12'], ['-dx12'])
    assert out == [EXE, '-dx12'] and dropped == []


def test_no_renderer_from_handler():
    cmd = [EXE, '-dx11', '-fullscreen']
    assert game_args.drop_conflicting(cmd, ['-ResX=960']) == (cmd, [])
    assert game_args.drop_conflicting(cmd, []) == (cmd, [])


def test_unity_group_separate():
    cmd = [EXE, '-force-d3d11', '-dx11']
    out, dropped = game_args.drop_conflicting(cmd, ['-force-vulkan'])
    assert out == [EXE, '-dx11'] and dropped == ['-force-d3d11']


if __name__ == '__main__':
    for name, f in list(globals().items()):
        if name.startswith('test_'):
            f()
    print('all passed')
