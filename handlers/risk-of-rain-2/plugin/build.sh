#!/bin/sh
# Build JanusRor2Invite.dll (BepInEx 5 plugin) -> ../payload/ (COMMITTED, so
# users never compile; rebuild + commit after changing the .cs).
# Needs mono-mcs. Usage: plugin/build.sh "<install>/Risk of Rain 2_Data/Managed"
set -e
M=${1:?usage: $0 <game>_Data/Managed}
cd "$(dirname "$0")"
B=../../../vendor/bepinex/win_x64/BepInEx/core
mcs -target:library -nostdlib -noconfig -optimize \
    -out:../payload/JanusRor2Invite.dll \
    -r:"$M/mscorlib.dll" -r:"$M/netstandard.dll" -r:"$M/System.dll" \
    -r:"$M/System.Core.dll" -r:"$M/UnityEngine.dll" \
    -r:"$M/UnityEngine.CoreModule.dll" -r:"$M/RoR2.dll" \
    -r:$B/BepInEx.dll \
    JanusRor2Invite.cs
echo "built payload/JanusRor2Invite.dll"
