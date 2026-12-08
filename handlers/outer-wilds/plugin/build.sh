#!/bin/sh
# Build JanusQsbJoin.dll (OWML mod) -> ../payload/JanusQsbJoin/ (COMMITTED, so
# users never compile; rebuild + commit after changing JanusQsbJoin.cs).
# Needs mono-mcs (apt). Compiles against the OWML-patched game's Managed/ dir
# and OWML (both made by the handler's first launch, under
# ~/.local/share/janus/mods/753640/).
# Usage: plugin/build.sh <patched-OWML-*/Managed> <OWML-* dir>
set -e
M=${1:?usage: $0 <Managed dir> <OWML dir>}
O=${2:?usage: $0 <Managed dir> <OWML dir>}
cd "$(dirname "$0")"
mkdir -p ../payload/JanusQsbJoin
mcs -target:library -nostdlib -noconfig -optimize -langversion:7.2 \
    -out:../payload/JanusQsbJoin/JanusQsbJoin.dll \
    -r:"$M/mscorlib.dll" -r:"$M/netstandard.dll" -r:"$M/System.dll" \
    -r:"$M/System.Core.dll" -r:"$M/UnityEngine.dll" \
    -r:"$M/UnityEngine.CoreModule.dll" -r:"$M/UnityEngine.UI.dll" \
    -r:"$M/Assembly-CSharp.dll" \
    -r:"$O/OWML.ModHelper.dll" -r:"$O/OWML.Common.dll" \
    JanusQsbJoin.cs
echo "built payload/JanusQsbJoin/JanusQsbJoin.dll"

# Janus's Unity UI fit (src/unity_uiscale/JanusUiScale.cs) as an OWML mod
# (-define:OWML): BepInEx would clash with OWML.
mkdir -p ../payload/JanusUiScale
mcs -target:library -nostdlib -noconfig -optimize -define:OWML \
    -out:../payload/JanusUiScale/JanusUiScale.dll \
    -r:"$M/mscorlib.dll" -r:"$M/netstandard.dll" -r:"$M/System.dll" \
    -r:"$M/System.Core.dll" -r:"$M/UnityEngine.dll" \
    -r:"$M/UnityEngine.CoreModule.dll" -r:"$M/UnityEngine.UI.dll" \
    -r:"$M/UnityEngine.UIModule.dll" -r:"$M/UnityEngine.TextRenderingModule.dll" \
    -r:"$O/OWML.ModHelper.dll" -r:"$O/OWML.Common.dll" -r:"$O/0Harmony.dll" \
    ../../../src/unity_uiscale/JanusUiScale.cs
echo "built payload/JanusUiScale/JanusUiScale.dll"
