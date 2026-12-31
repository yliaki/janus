#!/bin/sh
# Build ../janus_oth.so (gcc, x86_64). It runs inside Steam Linux Runtime
# "sniper" (glibc 2.31), so the symbols glibc 2.34 moved into libc are pinned
# to their old versions; the script fails if anything newer slips in.
set -e
cd "$(dirname "$0")"
cat > compat.h <<'H'
#define _GNU_SOURCE
#include <features.h>
// glibc 2.38 would redirect sscanf/strtol to __isoc23_*.
#undef __GLIBC_USE_C23_STRTOL
#define __GLIBC_USE_C23_STRTOL 0
#undef __GLIBC_USE_C2X_STRTOL
#define __GLIBC_USE_C2X_STRTOL 0
__asm__(".symver pthread_create,pthread_create@GLIBC_2.2.5");
__asm__(".symver pthread_detach,pthread_detach@GLIBC_2.2.5");
__asm__(".symver dlopen,dlopen@GLIBC_2.2.5");
__asm__(".symver dlsym,dlsym@GLIBC_2.2.5");
H
gcc -std=gnu11 -O2 -fPIC -shared -Wall -Wno-unused-parameter -Wno-unused-function \
    -U_FORTIFY_SOURCE -fno-stack-protector -include compat.h -I shim -I . \
    -o ../janus_oth.so oth_mod.c -Wl,--no-as-needed -lpthread -ldl -lm
strip ../janus_oth.so
rm compat.h
new=$(objdump -T ../janus_oth.so | grep -oE 'GLIBC_2\.[0-9]+' | sort -uV | tail -1)
echo "built janus_oth.so (needs $new)"
case "$new" in GLIBC_2.3[2-9]*|GLIBC_2.4*) objdump -T ../janus_oth.so | grep -E 'GLIBC_2\.(3[2-9]|4)'; exit 1;; esac
