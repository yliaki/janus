"""Storage tab: every game's shader caches, their size, and a button that
clears them (src/host/shader_cache.py). The scan walks tens of GB, so it
runs in a thread; results come back through a signal."""

import threading

from PySide6.QtCore import Signal
from PySide6.QtWidgets import (
    QHBoxLayout, QLabel, QMessageBox, QPushButton, QVBoxLayout, QWidget,
)

import shader_cache  # host module (sys.path set up by the GUI's imports)
from save_info import human_size


class ShaderCachePanel(QWidget):
    _scanned = Signal(object)    # list[GameCache]
    _cleared = Signal(int)       # bytes freed

    def __init__(self, parent=None):
        super().__init__(parent)
        self._games = []
        self._busy = False
        lay = QVBoxLayout(self)
        title = QLabel("<b>Shader caches</b>")
        lay.addWidget(title)
        info = QLabel(
            "Games keep compiled shaders so they don't stutter the next time. "
            "Clearing them frees disk space; each game rebuilds its cache on "
            "its next start (it may stutter at first), and Steam may download "
            "its pre-compiled shaders again. Games that are running or that "
            "Steam is updating are left alone.")
        info.setWordWrap(True)
        info.setStyleSheet("color: gray;")
        lay.addWidget(info)
        self._status = QLabel("Not measured yet.")
        self._status.setWordWrap(True)
        lay.addWidget(self._status)
        self._top = QLabel()
        self._top.setWordWrap(True)
        lay.addWidget(self._top)
        row = QHBoxLayout()
        self._scan_btn = QPushButton("Measure again")
        self._scan_btn.clicked.connect(self.refresh)
        row.addWidget(self._scan_btn)
        self._clear_btn = QPushButton("Clear shader caches")
        self._clear_btn.setEnabled(False)
        self._clear_btn.clicked.connect(self._confirm_clear)
        row.addWidget(self._clear_btn)
        row.addStretch()
        lay.addLayout(row)
        lay.addStretch()
        self._scanned.connect(self._on_scanned)
        self._cleared.connect(self._on_cleared)
        self._measured = False

    def showEvent(self, ev):
        super().showEvent(ev)
        if not self._measured:
            self.refresh()

    def _set_busy(self, text):
        self._busy = True
        self._status.setText(text)
        self._scan_btn.setEnabled(False)
        self._clear_btn.setEnabled(False)

    def refresh(self):
        if self._busy:
            return
        self._measured = True
        self._set_busy("Measuring…")
        threading.Thread(target=lambda: self._scanned.emit(shader_cache.scan()),
                         daemon=True).start()

    def _on_scanned(self, games):
        self._busy = False
        self._games = games
        self._scan_btn.setEnabled(True)
        size = shader_cache.clearable_size(games)
        if not games:
            self._status.setText("No shader caches found.")
            self._top.setText("")
        else:
            self._status.setText(shader_cache.summary(games))
            self._top.setText("Biggest: " + ", ".join(
                f"{g.name} ({human_size(g.size)})" for g in games[:5]))
        self._clear_btn.setText(f"Clear shader caches (frees {human_size(size)})…"
                                if size else "Clear shader caches")
        self._clear_btn.setEnabled(size > 0)

    def _confirm_clear(self):
        size = shader_cache.clearable_size(self._games)
        n = sum(not g.running for g in self._games)
        if QMessageBox.question(
                self, "Clear shader caches",
                f"Delete the shader caches of {n} game(s) and free "
                f"{human_size(size)}?\n\nEach game rebuilds its cache on its "
                f"next start, which may stutter at first.") != QMessageBox.Yes:
            return
        self._set_busy("Clearing…")
        # Scan again first: a game may have started since.
        threading.Thread(
            target=lambda: self._cleared.emit(shader_cache.clear(shader_cache.scan())),
            daemon=True).start()

    def _on_cleared(self, freed):
        self._busy = False
        self.refresh()
        QMessageBox.information(self, "Shader caches cleared",
                                f"Freed {human_size(freed)}.")
