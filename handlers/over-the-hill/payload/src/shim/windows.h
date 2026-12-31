// The few Win32 calls uiscale.c uses, for a native Linux build (LD_PRELOAD).
#ifndef SHIM_WINDOWS_H
#define SHIM_WINDOWS_H
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <dlfcn.h>
#include <pthread.h>
#include <sys/mman.h>

typedef uint32_t DWORD;
typedef unsigned long long ULONGLONG;
typedef int BOOL;
typedef void *HMODULE, *HINSTANCE, *HANDLE, *LPVOID;
#define WINAPI
#define TRUE 1
#define FALSE 0
#define MAX_PATH 4096
#define DLL_PROCESS_ATTACH 1
#define PAGE_EXECUTE_READWRITE 0

typedef struct { int wHour, wMinute, wSecond, wMilliseconds; } SYSTEMTIME;
static inline void GetLocalTime(SYSTEMTIME *t) {
    struct timespec ts; struct tm tm;
    clock_gettime(CLOCK_REALTIME, &ts); localtime_r(&ts.tv_sec, &tm);
    t->wHour = tm.tm_hour; t->wMinute = tm.tm_min; t->wSecond = tm.tm_sec;
    t->wMilliseconds = ts.tv_nsec / 1000000;
}
static inline ULONGLONG GetTickCount64(void) {
    struct timespec ts; clock_gettime(CLOCK_MONOTONIC, &ts);
    return (ULONGLONG)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}
static inline void Sleep(DWORD ms) { usleep(ms * 1000u); }
static inline HMODULE GetModuleHandleA(const char *dll) {
    (void)dll;                       // only ever GameAssembly
    extern char ga_path[];
    return ga_path[0] ? dlopen(ga_path, RTLD_NOW | RTLD_NOLOAD) : NULL;
}
static inline void *GetProcAddress(HMODULE m, const char *name) { return dlsym(m, name); }
static inline DWORD GetEnvironmentVariableA(const char *n, char *buf, DWORD size) {
    const char *v = getenv(n);
    if (!v || strlen(v) >= size) return 0;
    strcpy(buf, v);
    return (DWORD)strlen(v);
}
static inline DWORD GetModuleFileNameA(HMODULE m, char *buf, DWORD size) {
    (void)m; if (size) buf[0] = 0; return 0;
}
static inline int VirtualProtect(void *at, size_t n, DWORD prot, DWORD *old) {
    (void)prot; if (old) *old = 0;
    uintptr_t page = (uintptr_t)sysconf(_SC_PAGESIZE);
    uintptr_t a = (uintptr_t)at & ~(page - 1);
    return mprotect((void *)a, (uintptr_t)at + n - a, PROT_READ | PROT_WRITE | PROT_EXEC) == 0;
}
static inline void FlushInstructionCache(HANDLE p, void *a, size_t n) { (void)p; (void)a; (void)n; }
static inline HANDLE GetCurrentProcess(void) { return NULL; }
static inline DWORD GetCurrentProcessId(void) { return (DWORD)getpid(); }
// A thread attached to il2cpp must not just end: the garbage collector would
// still try to stop and scan it (crash on Linux). So it stays, asleep.
struct shim_start { DWORD (*fn)(LPVOID); LPVOID arg; };
static inline void *shim_thread(void *p) {
    struct shim_start s = *(struct shim_start *)p;
    free(p);
    s.fn(s.arg);
    for (;;) pause();
    return NULL;
}
static inline HANDLE CreateThread(void *a, size_t s, DWORD (*fn)(LPVOID), LPVOID arg, DWORD f, DWORD *id) {
    (void)a; (void)s; (void)f; (void)id;
    pthread_t t;
    struct shim_start *st = malloc(sizeof *st);
    if (!st) return NULL;
    st->fn = fn; st->arg = arg;
    if (pthread_create(&t, NULL, shim_thread, st) == 0) pthread_detach(t);
    return NULL;
}
#endif
