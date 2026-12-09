#!/bin/sh
# Build JanusSsmpJoin.dll (BepInEx 5 plugin) -> ../payload/ (COMMITTED, so
# users never compile; rebuild + commit after changing JanusSsmpJoin.cs).
# Needs mono-mcs (apt). Compiles against the game's Managed/ dir and the
# BepInExPack_Silksong the handler downloads (~/.local/share/janus/mods/1030300/).
# Usage: plugin/build.sh "<install>/Hollow Knight Silksong_Data/Managed" <BepInExPack_Silksong-*/BepInExPack>
set -e
M=${1:?usage: $0 <Managed dir> <BepInExPack dir>}
P=${2:?usage: $0 <Managed dir> <BepInExPack dir>}
cd "$(dirname "$0")"
mcs -target:library -nostdlib -noconfig -optimize \
    -out:../payload/JanusSsmpJoin.dll \
    -r:"$M/mscorlib.dll" -r:"$M/netstandard.dll" -r:"$M/System.dll" \
    -r:"$M/System.Core.dll" -r:"$M/UnityEngine.dll" -r:"$M/UnityEngine.CoreModule.dll" \
    -r:"$M/UnityEngine.UI.dll" \
    -r:"$P/BepInEx/core/BepInEx.dll" -r:"$P/BepInEx/core/0Harmony.dll" \
    JanusSsmpJoin.cs
echo "built payload/JanusSsmpJoin.dll"
