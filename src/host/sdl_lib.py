"""Which libSDL2 to load: the system's, else the one in the zip release
(pylib/sdl2dll, scripts/package.py)."""

import ctypes
import ctypes.util
from pathlib import Path

SONAME = 'libSDL2-2.0.so.0'
BUNDLED = (Path(__file__).resolve().parent.parent.parent
           / 'pylib' / 'sdl2dll' / 'dll' / 'libSDL2-2.0.so')


def name() -> str:
    """For ctypes.CDLL. The system's comes first: it knows the newest pads."""
    found = ctypes.util.find_library('SDL2-2.0')
    if found:
        return found
    return str(BUNDLED) if BUNDLED.is_file() else SONAME


def problem():
    """None if SDL2 can be loaded, else why not. In a process of its own:
    sdl2-compat ends the process when it doesn't find SDL3."""
    import subprocess
    import sys
    r = subprocess.run([sys.executable, '-I', '-c', 'import ctypes, sys; ctypes.CDLL(sys.argv[1])',
                        name()], capture_output=True, text=True)
    return None if r.returncode == 0 else (r.stderr.strip().splitlines() or ['it failed to load'])[-1]
