"""Method calls on the session bus, for KWin and Plasma.

Through QtDBus, which comes with the PySide6 that Janus ships, so no qdbus6
(named differently on every distribution) or dbus-send is needed. Works
without a QApplication, from any thread and while the program exits."""

import os
import shutil
import subprocess
from typing import Optional


def _address() -> str:
    # Nested KWin (nested_kwin.py): it's on its own private session bus.
    return (os.environ.get('JANUS_KWIN_DBUS') or os.environ.get('DBUS_SESSION_BUS_ADDRESS')
            or f'unix:path=/run/user/{os.getuid()}/bus')


def call(service: str, path: str, interface: str, method: str, *args,
         timeout: float = 5.0) -> Optional[list]:
    """The reply's values ([] when it has none), or None when the call failed."""
    address = _address()
    try:
        from PySide6.QtDBus import QDBus, QDBusConnection, QDBusMessage
    except ImportError:         # a checkout on a system that splits PySide6 up
        return _qdbus(address, service, path, f'{interface}.{method}', args, timeout)
    bus = QDBusConnection.connectToBus(address, 'janus ' + address)
    if not bus.isConnected():
        # Cached under its name: forget it, or it stays broken.
        QDBusConnection.disconnectFromBus('janus ' + address)
        return None
    msg = QDBusMessage.createMethodCall(service, path, interface, method)
    msg.setArguments(list(args))
    reply = bus.call(msg, QDBus.CallMode.Block, int(timeout * 1000))
    if reply.type() != QDBusMessage.MessageType.ReplyMessage:
        return None
    return list(reply.arguments())


def _qdbus(address, service, path, member, args, timeout) -> Optional[list]:
    tool = next((t for t in ('qdbus6', 'qdbus-qt6', 'qdbus') if shutil.which(t)), None)
    if tool is None:
        return None
    env = dict(os.environ, DBUS_SESSION_BUS_ADDRESS=address)
    env.pop('QT_QPA_PLATFORM', None)
    try:
        r = subprocess.run([tool, service, path, member, *map(str, args)], env=env,
                           capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if r.returncode != 0:
        return None
    out = r.stdout.rstrip('\n')
    return [{'true': True, 'false': False}.get(out, out)] if out else []


def has_service(name: str) -> bool:
    r = call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
             'NameHasOwner', name, timeout=3)
    return bool(r and r[0])
