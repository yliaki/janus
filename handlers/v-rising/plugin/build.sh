#!/bin/sh
# Build JanusVRising.dll (BepInEx 6 IL2CPP plugin) -> ../payload/ (COMMITTED, so
# users never compile; rebuild + commit after changing JanusVRising.cs).
# Needs a .NET SDK (8 or newer; `dotnet` in PATH or $DOTNET): mcs, which the
# other handlers' plugins use, can't read the interop assemblies. Compiles against the BepInEx pack the handler downloads
# and the interop assemblies BepInEx makes from the game on its first start, so
# start the game through Janus once first.
# Usage: plugin/build.sh [<interop dir>]
set -e
D=${XDG_DATA_HOME:-$HOME/.local/share}/janus
M=$(ls -d "$D"/mods/1604030/BepInExPack_V_Rising-*/BepInExPack_V_Rising | tail -1)
I=${1:-$(ls -d "$D"/mods/1604030/interop-*/interop | tail -1)}
cd "$(dirname "$0")"
R=
for f in System.Private.CoreLib System.Runtime netstandard mscorlib System.Runtime.InteropServices \
         System.Net.Sockets System.Net.Primitives System.Collections System.Threading \
         System.Threading.Thread System.Runtime.Extensions System.ComponentModel.Primitives; do
    [ -e "$M/dotnet/$f.dll" ] && R="$R -r:$M/dotnet/$f.dll"
done
for f in BepInEx.Core BepInEx.Unity.IL2CPP 0Harmony Il2CppInterop.Runtime Il2CppInterop.Common; do
    R="$R -r:$M/BepInEx/core/$f.dll"
done
for f in Il2Cppmscorlib UnityEngine.CoreModule UnityEngine.UIModule UnityEngine.UI Unity.TextMeshPro \
         Unity.InputSystem Unity.Entities Unity.Collections Unity.Mathematics UnityEngine.VideoModule \
         ProjectM ProjectM.HUD ProjectM.Shared ProjectM.CodeGeneration ProjectM.Behaviours ProjectM.Misc.Systems \
         Stunlock.Network Stunlock.Core Stunlock.Localization com.stunlock.platform; do
    [ -e "$I/$f.dll" ] && R="$R -r:$I/$f.dll"
done
DOTNET=${DOTNET:-dotnet}
CSC=$(ls "$(dirname "$(readlink -f "$(command -v "$DOTNET")")")"/sdk/*/Roslyn/bincore/csc.dll | tail -1)
"$DOTNET" "$CSC" -nologo -target:library -nostdlib -noconfig -optimize -unsafe -deterministic \
    -debug- -nowarn:1701,1702,8632 -out:../payload/JanusVRising.dll $R JanusVRising.cs
echo "built payload/JanusVRising.dll"
