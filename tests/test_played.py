#!/usr/bin/env python3
"""played.py: Janus's own record of launches, merged with Steam's LastPlayed
(newest wins). Runs in a temp $HOME, with Steam's localconfig faked."""

import os
import sys
import tempfile
from pathlib import Path

tmp = tempfile.mkdtemp(prefix='janus-played-')
os.environ['HOME'] = tmp
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'src' / 'host'))

import played  # noqa: E402
import steam_input  # noqa: E402

cfg = Path(tmp) / 'localconfig.vdf'
cfg.write_text('''"UserLocalConfigStore"
{
\t"Software" { "Valve" { "Steam" { "apps" {
\t\t"550" { "LastPlayed" "1000" }
\t\t"105600" { "LastPlayed" "5000" }
\t\t"620" { "UseSteamControllerConfig" "2" }
\t} } } }
\t"apps" { "550" { "UseSteamControllerConfig" "0" } }
}
''')
steam_input._localconfig_files = lambda: [cfg]

failed = 0


def check(name, got, want):
    global failed
    ok = got == want
    failed += not ok
    print(f"  {'ok' if ok else 'FAIL'}: {name}" + ('' if ok else f' (got {got!r}, want {want!r})'))


check('Steam times read from Software/Valve/Steam/apps', played.steam_times(),
      {'550': 1000, '105600': 5000, '620': 0})
check('nothing recorded yet', played.janus_times(), {})

played.record(550)
played.record('minecraft')
j = played.janus_times()
check('record() keeps Steam appids and non-Steam ids', sorted(j), ['550', 'minecraft'])

last = played.last_played()
check('a Janus session beats an older Steam time', last['550'] == j['550'], True)
check("Steam's time stays for games not played in Janus", last['105600'], 5000)
check('non-Steam games have their Janus time', last['minecraft'], j['minecraft'])

print('all passed' if not failed else f'{failed} FAILED')
sys.exit(1 if failed else 0)
