#!/bin/sh
# Build ../payload/JanusKenshi.dll (needs gcc-mingw-w64-x86-64). Committed prebuilt.
set -e
cd "$(dirname "$0")"
CC="${CC:-x86_64-w64-mingw32-gcc}"
$CC -O2 -Wall -Wextra -shared -static-libgcc -s -o ../payload/JanusKenshi.dll janus_kenshi.c
echo "built payload/JanusKenshi.dll"
