#!/usr/bin/env python3
"""Does this No Man's Sky build still fit Janus's PlayFab stand-ins?

    janus_pf_check.py <game Binaries dir> <stand-ins dir>

Prints JSON: {"missing": {dll: [functions NMS.exe imports that the
stand-in lacks]}, "hashes": {dll: sha256 of the game's own copy}}.
A missing import means the game can't even start with the stand-ins
(Windows refuses to load NMS.exe); changed hashes mean an update replaced
the PlayFab SDK, so its behaviour may differ from what was tested.
"""
import hashlib
import json
import struct
import sys
from pathlib import Path

DLLS = ['PlayFabCore.Win32.dll', 'PlayFabServices.Win32.dll',
        'PlayFabMultiplayerWin.dll', 'PartyWin.dll']


class PE:
    def __init__(self, path):
        self.b = Path(path).read_bytes()
        e = struct.unpack_from('<I', self.b, 0x3c)[0]
        if self.b[e:e + 4] != b'PE\0\0':
            raise ValueError(f'{path}: not a PE file')
        nsec = struct.unpack_from('<H', self.b, e + 6)[0]
        optsz = struct.unpack_from('<H', self.b, e + 20)[0]
        opt = e + 24
        magic = struct.unpack_from('<H', self.b, opt)[0]
        dd = opt + (112 if magic == 0x20b else 96)          # data directories
        self.dirs = [struct.unpack_from('<II', self.b, dd + 8 * i) for i in range(16)]
        self.secs = []
        s = opt + optsz
        for i in range(nsec):
            vsize, va, rsize, raw = struct.unpack_from('<IIII', self.b, s + 40 * i + 8)
            self.secs.append((va, max(vsize, rsize), raw))
        self.pe64 = magic == 0x20b

    def off(self, rva):
        for va, size, raw in self.secs:
            if va <= rva < va + size:
                return rva - va + raw
        raise ValueError(f'rva {rva:#x} outside sections')

    def cstr(self, rva):
        o = self.off(rva)
        return self.b[o:self.b.index(b'\0', o)].decode('latin-1')

    def exports(self):
        rva, size = self.dirs[0]
        if not rva:
            return set()
        o = self.off(rva)
        n_names = struct.unpack_from('<I', self.b, o + 24)[0]
        names_rva = struct.unpack_from('<I', self.b, o + 32)[0]
        no = self.off(names_rva)
        return {self.cstr(struct.unpack_from('<I', self.b, no + 4 * i)[0]) for i in range(n_names)}

    def imports(self):
        rva, size = self.dirs[1]
        out = {}
        o = self.off(rva)
        while True:
            ilt, _, _, name, iat = struct.unpack_from('<IIIII', self.b, o)
            if not name:
                break
            dll = self.cstr(name)
            funcs = []
            t = self.off(ilt or iat)
            step, flag = (8, 1 << 63) if self.pe64 else (4, 1 << 31)
            while True:
                v = struct.unpack_from('<Q' if self.pe64 else '<I', self.b, t)[0]
                if not v:
                    break
                if not v & flag:
                    funcs.append(self.cstr((v & 0x7fffffff) + 2))
                t += step
            out[dll.lower()] = funcs
            o += 20
        return out


def main():
    game, ours = Path(sys.argv[1]), Path(sys.argv[2])
    res = {'missing': {}, 'hashes': {}}
    imports = PE(game / 'NMS.exe').imports()
    for dll in DLLS:
        p = game / dll
        if p.exists():
            res['hashes'][dll] = hashlib.sha256(p.read_bytes()).hexdigest()
        have = PE(ours / dll).exports()
        lack = sorted(set(imports.get(dll.lower(), [])) - have)
        if lack:
            res['missing'][dll] = lack
    print(json.dumps(res))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:                                   # noqa: BLE001
        print(json.dumps({'error': f'{type(e).__name__}: {e}'}))
