#!/bin/sh
# Build JanusShift.dll (BepInEx 6 IL2CPP plugin) -> ../payload/ (COMMITTED).
# Needs a .NET SDK (8+).
# Usage: plugin/build.sh <BepInExPack dir> <interop dir> <empty work dir>
# <interop dir>: C:\janus-bepinex-interop in a player's prefix (BepInEx writes
# it on the first launch). ../payload/janus_uiscale.dll comes from
# src/il2cpp_uiscale/build.sh.
set -e
usage="usage: $0 <BepInExPack dir> <interop dir> <empty work dir>"
B=${1:?$usage}
I=${2:?$usage}
W=${3:?$usage}
cd "$(dirname "$0")"
dotnet build -c Release -o "$W/bin" -p:BaseIntermediateOutputPath="$W/obj/" \
    -p:BEPINEX="$B" -p:INTEROP="$I" JanusShift.csproj
cp "$W/bin/JanusShift.dll" ../payload/
