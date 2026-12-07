#!/bin/sh
# Rebuilds ew_port.so (committed beside this script). Needs gcc.
set -e
cd "$(dirname "$0")"
gcc -O2 -shared -fPIC -Wall -Wextra -o ew_port.so ew_port.c -ldl
strip ew_port.so
