"""Press OK in Kenshi's launcher dialog, inside one player's own gamescope.

    python3 -I press_ok.py <JANUS_INSTANCE_RANK>

Kenshi always opens a mouse-only launcher first. handler.js has already written
its settings (kenshi.cfg), so only OK is left: Return, its default button. Finds
the player's kenshi_x64.exe, takes DISPLAY from its environment (that gamescope's
Xwayland, so nothing reaches the desktop or the other tiles) and sends the key
with XTest while the launcher is open, then exits.
"""
import ctypes as C
import os
import sys
import time

TIMEOUT = 180


def game_display(rank):
    mark = f'JANUS_INSTANCE_RANK={rank}'.encode()
    for pid in filter(str.isdigit, os.listdir('/proc')):
        try:
            with open(f'/proc/{pid}/comm') as f:
                if not f.read().startswith('kenshi_x64'):
                    continue
            with open(f'/proc/{pid}/environ', 'rb') as f:
                env = f.read().split(b'\0')
        except OSError:
            continue
        if mark in env:
            for e in env:
                if e.startswith(b'DISPLAY='):
                    return e[8:]
    return None


class X:
    def __init__(self, display):
        self.x, self.t = C.CDLL('libX11.so.6'), C.CDLL('libXtst.so.6')
        self.x.XOpenDisplay.restype = C.c_void_p
        self.x.XDefaultRootWindow.restype = C.c_ulong
        self.x.XKeysymToKeycode.restype = C.c_ubyte
        # Windows come and go while we look: ignore BadWindow, don't exit.
        self.handler = C.CFUNCTYPE(C.c_int, C.c_void_p, C.c_void_p)(lambda d, e: 0)
        self.x.XSetErrorHandler(self.handler)
        d = self.x.XOpenDisplay(display)
        if not d:
            raise OSError(f'cannot open display {display}')
        self.d = C.c_void_p(d)
        self.root = C.c_ulong(self.x.XDefaultRootWindow(self.d))

    def windows(self):
        """[(title, width)] of the mapped top-level windows."""
        root, parent, n = C.c_ulong(), C.c_ulong(), C.c_uint()
        kids = C.POINTER(C.c_ulong)()
        out = []
        if not self.x.XQueryTree(self.d, self.root, C.byref(root), C.byref(parent),
                                 C.byref(kids), C.byref(n)):
            return out
        for i in range(n.value):
            w = C.c_ulong(kids[i])
            attrs = (C.c_int * 64)()          # XWindowAttributes: x, y, width, height, ...
            name = C.c_char_p()
            if not self.x.XGetWindowAttributes(self.d, w, attrs) or attrs[23] != 2:
                continue                      # [23] = map_state, 2 = IsViewable
            if self.x.XFetchName(self.d, w, C.byref(name)) and name.value:
                out.append((name.value.decode(errors='replace'), attrs[2]))
                self.x.XFree(name)
        if kids:
            self.x.XFree(kids)
        return out

    def press_return(self):
        key = C.c_uint(self.x.XKeysymToKeycode(self.d, C.c_ulong(0xff0d)))
        for down in (1, 0):
            self.t.XTestFakeKeyEvent(self.d, key, down, C.c_ulong(0))
            self.x.XSync(self.d, 0)
            time.sleep(0.08)


def main():
    end = time.time() + TIMEOUT
    x = None
    pressed = 0
    while time.time() < end:
        time.sleep(0.7)
        if x is None:
            display = game_display(sys.argv[1])
            if not display:
                continue
            try:
                x = X(display)
            except OSError:
                continue
        wins = x.windows()
        if any(t == 'Video Error' for t, _ in wins):
            print('[kenshi] the launcher refused the video settings', flush=True)
            return 1
        launcher = any(t.startswith('Kenshi 1.') and w < 700 for t, w in wins)
        if launcher and pressed < 10:
            x.press_return()
            pressed += 1
            time.sleep(1.5)
        elif pressed and not launcher:
            print(f'[kenshi] launcher confirmed (pressed {pressed}x)', flush=True)
            return 0
    print('[kenshi] gave up waiting for the launcher', flush=True)
    return 1


if __name__ == '__main__':
    sys.exit(main())
