#!/bin/sh
# Build Janus's stand-ins for No Man's Sky's PlayFab DLLs ->
# handlers/no-mans-sky/payload/playfab/ (COMMITTED, so users never compile).
# Needs gcc-mingw-w64-x86-64 (apt).
set -e
cd "$(dirname "$0")"
OUT=../../handlers/no-mans-sky/payload/playfab
mkdir -p "$OUT"
CC="x86_64-w64-mingw32-gcc -O2 -Wall -Wextra -Wno-unused-parameter -Wno-cast-function-type -shared -static-libgcc -s"
$CC -o "$OUT/PlayFabCore.Win32.dll" core.c common.c
$CC -o "$OUT/PlayFabServices.Win32.dll" services.c net.c common.c -lws2_32
$CC -o "$OUT/PlayFabMultiplayerWin.dll" multiplayer.c net.c common.c -lws2_32
$CC -o "$OUT/PartyWin.dll" party.c net.c common.c -lws2_32
ls -la "$OUT"
