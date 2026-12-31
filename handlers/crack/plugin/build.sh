#!/bin/sh
# Build JanusCrack.dll (BepInEx 5 plugin) -> ../payload/ (committed, so users
# never compile). Usage: plugin/build.sh "<install>/CRACK_Data/Managed"
# Compiler: mcs, or `CSC="dotnet <sdk>/Roslyn/bincore/csc.dll" plugin/build.sh ...`
set -e
M=${1:?usage: $0 CRACK_Data/Managed}
cd "$(dirname "$0")"
B=../../../vendor/bepinex/linux_x64/BepInEx/core
${CSC:-mcs} -target:library -nostdlib -noconfig -optimize \
    -out:../payload/JanusCrack.dll \
    -r:"$M/mscorlib.dll" -r:"$M/netstandard.dll" -r:"$M/System.dll" \
    -r:"$M/System.Core.dll" -r:"$M/UnityEngine.dll" \
    -r:"$M/UnityEngine.CoreModule.dll" -r:"$M/UnityEngine.IMGUIModule.dll" \
    -r:"$M/UnityEngine.TextRenderingModule.dll" -r:"$M/Assembly-CSharp.dll" \
    -r:"$M/Unity.TextMeshPro.dll" -r:"$M/UnityEngine.UI.dll" \
    -r:"$M/UnityEngine.UIModule.dll" -r:"$M/Mirror.dll" -r:"$M/com.rlabrecque.steamworks.net.dll" \
    -r:$B/BepInEx.dll \
    JanusCrack.cs
echo "built payload/JanusCrack.dll"
