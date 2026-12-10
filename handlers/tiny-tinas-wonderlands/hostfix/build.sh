#!/bin/sh
# Builds ../payload/janus_hostfix.so (x86_64 Linux, glibc).
set -e
cd "$(dirname "$0")"
gcc -shared -fPIC -O2 -Wall -o ../payload/janus_hostfix.so janus_hostfix.c -ldl
strip ../payload/janus_hostfix.so
