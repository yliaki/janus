"""Janus.glob: Python's recursive glob, minus the links that lead a "**" out of
the folder it was asked to search.

A Wine prefix has dosdevices/z: -> "/", so a plain "**" over a profile walks the
whole filesystem, other drives included, and can go on for hours (Big Picture,
2026-12-31). Everything else is glob's own behaviour: links to folders are still
followed, hidden names are still skipped by "*" and "**"."""

import os
from glob import escape, glob, has_magic


def safe_glob(pattern: str, cancelled=lambda: False) -> list:
    """glob(pattern, recursive=True) for an absolute *pattern*. "**" doesn't
    follow a link to a folder it is already inside (loops, "/", the home
    folder) nor a Wine drive letter (dosdevices/). *cancelled()* is polled;
    once true, what was found so far is returned."""
    parts = pattern.split(os.sep)
    if '**' not in parts:
        return glob(pattern, recursive=True)
    i = parts.index('**')
    prefix, rest = os.sep.join(parts[:i]) or os.sep, parts[i + 1:]
    while rest[:1] == ['**']:
        rest = rest[1:]
    bases = glob(prefix) if has_magic(prefix) else [prefix]
    found = []
    for base in bases:
        if not os.path.isdir(base):
            continue
        if not rest:
            found.append(os.path.join(base, ''))
        stack = [(base, (os.path.realpath(base),))]
        while stack and not cancelled():
            folder, inside = stack.pop()
            if rest:
                found += safe_glob(os.path.join(escape(folder), *rest), cancelled)
            try:
                with os.scandir(folder) as it:
                    entries = [e for e in it if not e.name.startswith('.')]
            except OSError:
                continue
            for e in entries:
                if not rest:
                    found.append(e.path)
                try:
                    if not e.is_dir():
                        continue
                    if e.is_symlink():
                        real = os.path.realpath(e.path)
                        if (os.path.basename(folder) == 'dosdevices'
                                or any(os.path.commonpath((real, d)) == real
                                       for d in inside)):
                            continue
                    else:
                        real = os.path.join(inside[-1], e.name)
                except OSError:
                    continue
                stack.append((e.path, inside + (real,)))
    return found
