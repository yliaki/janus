"""The "keep holding to quit" overlay (Start+Select held on a controller).

The launcher (launcher_service.py) starts this hidden with the session's pad
watcher, so it is ready when a Start+Select hold reaches 0.5 s, and drives it
over stdin, one command per line:

    show <deadline> <seconds>   show, the bar fills until <deadline>
                                (time.monotonic(), shared by all processes)
                                over <seconds>
    hide                        hide again (the player let go)

It exits when stdin closes. The launcher keeps the timing; this only paints.

Like the OSK (osk.py) it is an XWayland override-redirect window: the tiles
are XWayland windows, and only so does it stay above them without taking the
keyboard from the games. One panel per screen, centred.
"""

from __future__ import annotations

import os
import sys
import time

if os.environ.get('DISPLAY'):
    os.environ['QT_QPA_PLATFORM'] = 'xcb'

from PySide6.QtCore import QRectF, QSocketNotifier, Qt, QTimer
from PySide6.QtGui import QColor, QFont, QPainter, QPen
from PySide6.QtWidgets import QApplication, QWidget

C_PANEL = QColor(26, 26, 30, 235)
C_BORDER = QColor(92, 92, 255)
C_TRACK = QColor(52, 52, 64)
C_FILL = QColor(220, 70, 70)
C_TEXT = QColor(240, 240, 240)
C_HINT = QColor(170, 170, 187)

TITLE = 'Keep holding Start + Select to quit the games'
HINT = 'Let go to keep playing'


class Panel(QWidget):
    def __init__(self, screen):
        super().__init__()
        self.setWindowFlags(Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint
                            | Qt.X11BypassWindowManagerHint | Qt.Tool
                            | Qt.WindowDoesNotAcceptFocus)
        self.setAttribute(Qt.WA_ShowWithoutActivating, True)
        self.setAttribute(Qt.WA_TranslucentBackground, True)
        self.setFocusPolicy(Qt.NoFocus)
        self.progress = 0.0
        g = screen.geometry()
        w = min(760, int(g.width() * 0.8))
        h = int(w * 0.30)
        self.setGeometry(g.x() + (g.width() - w) // 2, g.y() + (g.height() - h) // 2, w, h)

    def paintEvent(self, _ev):
        p = QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        w, h = self.width(), self.height()
        pad = h * 0.14
        p.setPen(QPen(C_BORDER, 2))
        p.setBrush(C_PANEL)
        p.drawRoundedRect(QRectF(1, 1, w - 2, h - 2), pad * 0.6, pad * 0.6)

        font = QFont()
        font.setBold(True)
        font.setPixelSize(max(12, int(h * 0.13)))
        p.setFont(font)
        p.setPen(C_TEXT)
        p.drawText(QRectF(pad, pad, w - 2 * pad, h * 0.25), Qt.AlignCenter, TITLE)

        bar = QRectF(pad, h * 0.47, w - 2 * pad, h * 0.17)
        p.setPen(Qt.NoPen)
        p.setBrush(C_TRACK)
        p.drawRoundedRect(bar, bar.height() / 2, bar.height() / 2)
        if self.progress > 0:
            fill = QRectF(bar.x(), bar.y(), max(bar.height(), bar.width() * self.progress),
                          bar.height())
            p.setBrush(C_FILL)
            p.drawRoundedRect(fill, bar.height() / 2, bar.height() / 2)

        font.setBold(False)
        font.setPixelSize(max(10, int(h * 0.09)))
        p.setFont(font)
        p.setPen(C_HINT)
        p.drawText(QRectF(pad, h * 0.70, w - 2 * pad, h * 0.18), Qt.AlignCenter, HINT)
        p.end()


def main():
    app = QApplication(sys.argv)
    app.setQuitOnLastWindowClosed(False)
    panels = [Panel(s) for s in app.screens()]
    state = {'deadline': 0.0, 'seconds': 1.0}

    def tick():
        left = state['deadline'] - time.monotonic()
        prog = min(1.0, max(0.0, 1.0 - left / state['seconds']))
        for pn in panels:
            pn.progress = prog
            pn.update()

    timer = QTimer()
    timer.setInterval(16)
    timer.timeout.connect(tick)

    def command(line: str):
        parts = line.split()
        if not parts:
            return
        if parts[0] == 'show' and len(parts) == 3:
            try:
                state['deadline'], state['seconds'] = float(parts[1]), max(0.1, float(parts[2]))
            except ValueError:
                return
            tick()
            for pn in panels:
                pn.show()
                pn.raise_()
            timer.start()
        elif parts[0] == 'hide':
            timer.stop()
            for pn in panels:
                pn.hide()

    buf = bytearray()
    fd = sys.stdin.fileno()
    os.set_blocking(fd, False)

    def readable():
        try:
            data = os.read(fd, 4096)
        except BlockingIOError:
            return
        if not data:
            app.quit()
            return
        buf.extend(data)
        while b'\n' in buf:
            line, _, rest = bytes(buf).partition(b'\n')
            buf[:] = rest
            command(line.decode(errors='replace'))

    notifier = QSocketNotifier(fd, QSocketNotifier.Read)
    notifier.activated.connect(readable)
    sys.exit(app.exec())


if __name__ == '__main__':
    main()
