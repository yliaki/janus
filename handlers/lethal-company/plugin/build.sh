#!/bin/sh
# Build JanusLcOnline.dll (BepInEx 5 plugin) -> ../payload/ (COMMITTED, so
# users never compile; rebuild + commit after changing JanusLcOnline.cs).
# Needs mono-mcs (apt). Compiles against the game's own Managed/ dir.
# Usage: plugin/build.sh "<install>/Lethal Company/Lethal Company_Data/Managed"
set -e
M=${1:?usage: $0 <game>_Data/Managed}
cd "$(dirname "$0")"
B=../../../vendor/bepinex/win_x64/BepInEx/core
mcs -target:library -nostdlib -noconfig -optimize \
    -out:../payload/JanusLcOnline.dll \
    -r:"$M/mscorlib.dll" -r:"$M/netstandard.dll" -r:"$M/System.dll" \
    -r:"$M/System.Core.dll" -r:"$M/UnityEngine.dll" \
    -r:"$M/UnityEngine.CoreModule.dll" -r:"$M/Assembly-CSharp.dll" \
    -r:$B/BepInEx.dll -r:$B/0Harmony.dll \
    JanusLcOnline.cs
echo "built payload/JanusLcOnline.dll"
