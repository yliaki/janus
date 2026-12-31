#!/bin/sh
# Build JanusSbg.dll into ../payload/ against the installed game's assemblies
# (never committed; the DLL only references them by name).
# Needs a .NET SDK (8.x). Usage: plugin/build.sh "<game>/Super Battle Golf_Data/Managed"
set -e
M=${1:?usage: $0 <game>_Data/Managed}
H=$(cd "$(dirname "$0")/.." && pwd)
J=$(cd "$H/../.." && pwd)
DOTNET=${DOTNET:-dotnet}
T=$(mktemp -d)
cp "$H/plugin/JanusSbg.cs" "$T/"
cat > "$T/JanusSbg.csproj" <<XML
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>netstandard2.1</TargetFramework>
    <DebugType>none</DebugType>
    <GenerateDependencyFile>false</GenerateDependencyFile>
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="$J/vendor/bepinex/linux_x64/BepInEx/core/BepInEx.dll" Private="false" />
    <Reference Include="$J/vendor/bepinex/linux_x64/BepInEx/core/0Harmony.dll" Private="false" />
    <Reference Include="$M/GameAssembly.dll;$M/SharedAssembly.dll;$M/EOS.dll;$M/com.Epic.OnlineServices.dll;$M/Mirror.dll;$M/kcp2k.dll;$M/Mirror.Transports.dll;$M/Matthias.ProximityChat.Runtime.dll;$M/UniTask.dll;$M/FMODUnity.dll;$M/Unity.TextMeshPro.dll;$M/UnityEngine.dll;$M/UnityEngine.CoreModule.dll;$M/UnityEngine.UI.dll;$M/UnityEngine.UIModule.dll" Private="false" />
  </ItemGroup>
</Project>
XML
"$DOTNET" build "$T/JanusSbg.csproj" -c Release -o "$T/out"
mkdir -p "$H/payload"
cp "$T/out/JanusSbg.dll" "$H/payload/"
rm -r "$T"
