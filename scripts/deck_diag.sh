#!/usr/bin/env bash
#
# deck_diag.sh — what a Steam Deck's built-in controls look like to Janus.
#
# In Gaming Mode Steam owns the Deck's controls (hidraw); the kernel's own
# "Steam Deck" gamepad device goes quiet and games get Steam's virtual pads
# (28de:11ff), which Janus normally ignores as copies of physical pads. This
# collects what's needed to support them: run it once in Desktop Mode, and
# once from Gaming Mode while Janus is open (add this script to Steam as a
# non-Steam game with Konsole, or start it from Janus's terminal), and send
# both outputs.
#
# Usage: scripts/deck_diag.sh [seconds to watch the pads, default 10]
set -u
cd "$(dirname "${BASH_SOURCE[0]}")/.."
SECS="${1:-10}"
OUT="${XDG_RUNTIME_DIR:-/tmp}/janus-deck-diag-$(date +%H%M%S).txt"
{
echo "== system"; grep -E '^(ID|VERSION_ID|BUILD_ID)=' /etc/os-release; uname -r
cat /sys/class/dmi/id/product_name 2>/dev/null
echo "== session"; echo "XDG_CURRENT_DESKTOP=${XDG_CURRENT_DESKTOP:-} GAMESCOPE_WAYLAND_DISPLAY=${GAMESCOPE_WAYLAND_DISPLAY:-} SteamAppId=${SteamAppId:-} SteamGameId=${SteamGameId:-}"
pgrep -a steam | head -5
echo "== input devices (Valve and gamepads)"
awk 'BEGIN{RS=""} /Vendor=28de|[Gg]amepad|[Cc]ontroller|js[0-9]/' /proc/bus/input/devices
echo "== js nodes"
for d in /sys/class/input/js*; do
  [ -e "$d" ] || continue
  echo "$(basename "$d") $(cat "$d/device/name") $(cat "$d/device/id/vendor"):$(cat "$d/device/id/product") phys=$(cat "$d/device/phys" 2>/dev/null)"
done
echo "== hidraw"
for h in /sys/class/hidraw/hidraw*; do
  [ -e "$h" ] || continue
  echo "$(basename "$h") $(grep -h HID_NAME "$h/device/uevent") $(grep -h HID_ID "$h/device/uevent") open-by=$(fuser /dev/$(basename "$h") 2>/dev/null)"
done
echo "== virtualgamepadinfo.txt"
cat ~/.steam/steam/config/virtualgamepadinfo.txt 2>/dev/null || echo "(none)"
echo "== janus-cli list"
if command -v janus-cli >/dev/null; then janus-cli list 2>&1 | head -30
else python3 src/host/main.py list 2>&1 | head -30; fi
echo "== events for ${SECS}s: press buttons on the Deck's own controls now"
python3 - "$SECS" <<'EOF'
import glob, os, select, sys, time
end = time.time() + float(sys.argv[1])
fds = {}
for p in glob.glob('/dev/input/event*'):
    try:
        name = open(f'/sys/class/input/{os.path.basename(p)}/device/name').read().strip()
        vid = open(f'/sys/class/input/{os.path.basename(p)}/device/id/vendor').read().strip()
        if vid != '28de' and 'amepad' not in name and 'ontroller' not in name and 'X-Box' not in name:
            continue
        fds[os.open(p, os.O_RDONLY | os.O_NONBLOCK)] = f'{p} {name} {vid}'
    except OSError as e:
        print('cannot open', p, e)
counts = {}
while time.time() < end and fds:
    r, _, _ = select.select(list(fds), [], [], 0.5)
    for fd in r:
        try:
            n = len(os.read(fd, 4096)) // 24
        except OSError:
            n = 0
        counts[fds[fd]] = counts.get(fds[fd], 0) + n
for k in fds.values():
    print(f'{counts.get(k, 0):6d} events  {k}')
EOF
} 2>&1 | tee "$OUT"
echo; echo "Saved to $OUT"
