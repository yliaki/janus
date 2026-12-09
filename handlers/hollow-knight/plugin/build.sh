#!/bin/sh
# Build JanusHkText.dll (Hollow Knight Modding API mod) -> ../payload/JanusHkText/
# (COMMITTED, so users never compile; rebuild + commit after changing the .cs).
# Needs mono-mcs (apt). Compiles against a Managed/ dir that has the Modding
# API (any Janus mirror after one launch with the mod, e.g.
# ~/.local/share/janus/goldberg_mirrors/367520/1/hollow_knight_Data/Managed).
# Usage: plugin/build.sh <Managed dir>
set -e
M=${1:?usage: $0 <Managed dir with the Modding API>}
cd "$(dirname "$0")"
mkdir -p ../payload/JanusHkText
mcs -target:library -nostdlib -noconfig -optimize -langversion:7.2 \
    -out:../payload/JanusHkText/JanusHkText.dll \
    -r:"$M/mscorlib.dll" -r:"$M/netstandard.dll" -r:"$M/System.dll" \
    -r:"$M/System.Core.dll" -r:"$M/UnityEngine.dll" \
    -r:"$M/UnityEngine.CoreModule.dll" -r:"$M/UnityEngine.UI.dll" \
    -r:"$M/Assembly-CSharp.dll" \
    JanusHkText.cs
echo "built payload/JanusHkText/JanusHkText.dll"
