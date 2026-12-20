"""Offers to fix what the system lacks (prereqs.problems: gamescope, ...)."""

import threading

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QApplication, QMessageBox, QProgressDialog

import prereqs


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

    busy = QProgressDialog("Setting up your system…", None, 0, 0, parent)
    busy.setWindowTitle("Janus Split Screen")
    busy.setMinimumDuration(0)
    busy.show()
    result = []
    t = threading.Thread(target=lambda: result.append(prereqs.fix(found)),
                         daemon=True, name='janus-system-fix')
    t.start()
    while t.is_alive():
        QApplication.processEvents()
        t.join(0.1)
    busy.close()
    error = result[0] if result else "It stopped unexpectedly."
    if error:
        QMessageBox.warning(parent, "Not fixed", error)
        return False
    return not prereqs.problems()
