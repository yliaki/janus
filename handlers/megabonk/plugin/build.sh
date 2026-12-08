#!/bin/sh
# Build JanusUiLoader.dll (BepInEx 6 IL2CPP plugin) -> ../payload/uiscale/
# (COMMITTED, so users never compile; rebuild + commit after changing
# JanusUiLoader.cs). Needs mono-mcs (apt). Compiles against the
# BepInExPack_IL2CPP the handler downloads (~/.local/share/janus/mods/3405340/).
# janus_uiscale.dll beside it comes from src/il2cpp_uiscale/build.sh.
# Usage: plugin/build.sh <BepInExPack_IL2CPP-*/BepInExPack>
set -e
M=${1:?usage: $0 <BepInExPack dir>}
cd "$(dirname "$0")"
mkdir -p ../payload/uiscale
mcs -target:library -nostdlib -noconfig -optimize \
    -out:../payload/uiscale/JanusUiLoader.dll \
    -r:"$M/dotnet/System.Private.CoreLib.dll" -r:"$M/dotnet/System.Runtime.dll" \
    -r:"$M/dotnet/netstandard.dll" -r:"$M/dotnet/mscorlib.dll" \
    -r:"$M/dotnet/System.Runtime.InteropServices.dll" \
    -r:"$M/BepInEx/core/BepInEx.Core.dll" -r:"$M/BepInEx/core/BepInEx.Unity.IL2CPP.dll" \
    JanusUiLoader.cs
echo "built payload/uiscale/JanusUiLoader.dll"
