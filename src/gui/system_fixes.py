"""Offers to fix what the system lacks (prereqs.problems: gamescope, ...)."""

import threading

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QApplication, QMessageBox, QProgressDialog

import prereqs


def run_busy(parent, text, work):
    """work(progress) in a thread behind a "please wait" window; progress(text)
    changes its text. Returns work's result, None if it raised."""
    busy = QProgressDialog(text, None, 0, 0, parent)
    busy.setWindowTitle("Janus Split Screen")
    busy.setWindowModality(Qt.ApplicationModal)
    busy.setMinimumDuration(0)
    busy.show()
    result, said = [], [text]
    t = threading.Thread(target=lambda: result.append(work(said.append)),
                         daemon=True, name='janus-busy')
    t.start()
    while t.is_alive():
        busy.setLabelText(said[-1])
        QApplication.processEvents()
        t.join(0.1)
    busy.close()
    return result[0] if result else None


def offer(parent) -> bool:
    """Tell the player what's missing and fix it if they agree. True when
    nothing is missing (any more)."""
    found = prereqs.problems()
    if not found:
        return True
    if not prereqs.fixable(found):
        QMessageBox.critical(parent, "Something is missing",
                             "\n\n".join(p.text for p in found))
        return False
    box = QMessageBox(QMessageBox.Question, "Something is missing",
                      prereqs.offer_text(found), parent=parent)
    box.setTextFormat(Qt.PlainText)
    yes = box.addButton("Fix now", QMessageBox.AcceptRole)
    box.addButton("Not now", QMessageBox.RejectRole)
    box.setDefaultButton(yes)
    box.exec()
    if box.clickedButton() is not yes:
        return False

    result = run_busy(parent, "Setting up your system…", lambda progress: prereqs.fix(found))
    error = "It stopped unexpectedly." if result is None else result
    if error:
        QMessageBox.warning(parent, "Not fixed", error)
        return False
    return not prereqs.problems()
