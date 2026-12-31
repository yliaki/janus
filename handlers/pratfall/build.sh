#!/bin/sh
# Rebuild payload/janus_coop/JanusCoop.dll against the installed game.
# Needs the .NET 8 SDK (DOTNET=/path/to/dotnet if it isn't on PATH).
set -e
cd "$(dirname "$0")"
tmp=$(mktemp -d)
"${DOTNET:-dotnet}" build -c Release -o "$tmp/out" -p:BaseIntermediateOutputPath="$tmp/obj/" src/JanusCoop.csproj
cp "$tmp/out/JanusCoop.dll" payload/janus_coop/
rm -rf "$tmp"
