#include "common.h"
#define JANUS_PF_VERSION "1 (tested with NMS build 27085133, PlayFab C SDK 2410, Party 1.10.2411, Multiplayer 1.9.2603)"

// ---- logging -------------------------------------------------------------
static CRITICAL_SECTION log_cs;
static INIT_ONCE log_once = INIT_ONCE_STATIC_INIT;
static FILE* log_f;
static BOOL CALLBACK log_init(PINIT_ONCE o, PVOID p, PVOID* c) {
    (void)o; (void)p; (void)c;
    InitializeCriticalSection(&log_cs);
    char path[MAX_PATH];
    DWORD n = GetEnvironmentVariableA("JANUS_PF_LOG", path, sizeof path);
    if (n > 0 && n < sizeof path) log_f = fopen(path, "a");
    if (log_f) fprintf(log_f, "Janus PlayFab stand-ins " JANUS_PF_VERSION "\n");
    return TRUE;
}
void jlog(const char* fmt, ...) {
    InitOnceExecuteOnce(&log_once, log_init, NULL, NULL);
    if (!log_f) return;
    EnterCriticalSection(&log_cs);
    SYSTEMTIME t; GetLocalTime(&t);
    fprintf(log_f, "%02d:%02d:%02d.%03d [%lu] ", t.wHour, t.wMinute, t.wSecond, t.wMilliseconds, GetCurrentThreadId());
    va_list ap; va_start(ap, fmt); vfprintf(log_f, fmt, ap); va_end(ap);
    fputc('\n', log_f); fflush(log_f);
    LeaveCriticalSection(&log_cs);
}

// ---- identity --------------------------------------------------------------
typedef void* (*fn_iface)(void);
typedef uint64_t (*fn_getid)(void*);
typedef const char* (*fn_persona)(void*);
static FARPROC steam_proc(const char* const* names) {
    HMODULE h = GetModuleHandleA("steam_api64.dll");
    if (!h) h = LoadLibraryA("steam_api64.dll");
    if (!h) return NULL;
    for (; *names; names++) { FARPROC p = GetProcAddress(h, *names); if (p) return p; }
    return NULL;
}
uint64_t j_steamid(void) {
    static uint64_t id;
    if (id) return id;
    static const char* users[] = {"SteamAPI_SteamUser_v023", "SteamAPI_SteamUser_v022", "SteamAPI_SteamUser_v021", "SteamAPI_SteamUser_v020", NULL};
    static const char* get[] = {"SteamAPI_ISteamUser_GetSteamID", NULL};
    fn_iface u = (fn_iface)steam_proc(users);
    fn_getid g = (fn_getid)steam_proc(get);
    void* iu = u ? u() : NULL;
    if (iu && g) id = g(iu);
    if (!id) { id = 76561197960265728ull + (GetCurrentProcessId() & 0xffff); jlog("identity: no Steam user, using %llu", (unsigned long long)id); }
    return id;
}
const char* j_persona(void) {
    static char name[64];
    if (name[0]) return name;
    static const char* fr[] = {"SteamAPI_SteamFriends_v018", "SteamAPI_SteamFriends_v017", NULL};
    static const char* gp[] = {"SteamAPI_ISteamFriends_GetPersonaName", NULL};
    fn_iface f = (fn_iface)steam_proc(fr);
    fn_persona p = (fn_persona)steam_proc(gp);
    void* i = f ? f() : NULL;
    const char* s = (i && p) ? p(i) : NULL;
    snprintf(name, sizeof name, "%s", s && *s ? s : "Player");
    return name;
}
void j_master_id(uint64_t s, char out[17]) { snprintf(out, 17, "%016llX", (unsigned long long)(s ^ J_MASTER_XOR)); }
void j_title_id(uint64_t s, char out[17]) { snprintf(out, 17, "%016llX", (unsigned long long)(s ^ J_TITLE_XOR)); }
static uint64_t unhex(const char* id) {
    if (!id || strlen(id) != 16) return 0;
    return strtoull(id, NULL, 16);
}
static int steamish(uint64_t s) { return (s >> 52) == 0x011; }   // individual, public universe
uint64_t j_steam_from_master(const char* id) { uint64_t s = unhex(id) ^ J_MASTER_XOR; return steamish(s) ? s : 0; }
uint64_t j_steam_from_title(const char* id) { uint64_t s = unhex(id) ^ J_TITLE_XOR; return steamish(s) ? s : 0; }

// ---- arena ---------------------------------------------------------------
void* aput(arena* a, size_t n) {
    size_t o = (a->off + 7) & ~(size_t)7;
    a->off = o + n;
    if (a->off > a->cap) return NULL;   // caller sized it; never happens
    memset(a->base + o, 0, n);
    return a->base + o;
}
const char* astr(arena* a, const char* s) {
    if (!s) return NULL;
    size_t n = strlen(s) + 1;
    char* p = aput(a, n);
    if (p) memcpy(p, s, n);
    return p;
}

// ---- XAsync --------------------------------------------------------------
typedef HRESULT (WINAPI *fn_begin)(XAsyncBlock*, void*, const void*, const char*, XAsyncProvider*);
typedef HRESULT (WINAPI *fn_schedule)(XAsyncBlock*, uint32_t);
typedef void (WINAPI *fn_complete)(XAsyncBlock*, HRESULT, size_t);
typedef HRESULT (WINAPI *fn_getsize)(XAsyncBlock*, size_t*);
typedef HRESULT (WINAPI *fn_getres)(XAsyncBlock*, const void*, size_t, void*, size_t*);
static fn_begin x_begin; static fn_schedule x_schedule; static fn_complete x_complete;
static fn_getsize x_getsize; static fn_getres x_getres;
static void xasync_load(void) {
    if (x_begin) return;
    HMODULE h = LoadLibraryA("libHttpClient.Win32.dll");
    if (!h) { jlog("libHttpClient.Win32.dll not loadable"); return; }
    x_schedule = (fn_schedule)GetProcAddress(h, "XAsyncSchedule");
    x_complete = (fn_complete)GetProcAddress(h, "XAsyncComplete");
    x_getsize = (fn_getsize)GetProcAddress(h, "XAsyncGetResultSize");
    x_getres = (fn_getres)GetProcAddress(h, "XAsyncGetResult");
    x_begin = (fn_begin)GetProcAddress(h, "XAsyncBegin");
}

typedef struct { HRESULT hr; builder build; void* arg; size_t size; } job;
static HRESULT CALLBACK provider(XAsyncOp op, const XAsyncProviderData* d) {
    job* j = d->context;
    switch (op) {
    case XAsyncOp_Begin: return x_schedule(d->async, 0);
    case XAsyncOp_DoWork: x_complete(d->async, j->hr, SUCCEEDED(j->hr) ? j->size : 0); return S_OK;
    case XAsyncOp_GetResult:
        if (j->build) { arena a = {d->buffer, 0, d->bufferSize}; j->build(&a, j->arg); }
        return S_OK;
    case XAsyncOp_Cleanup: free(j->arg); free(j); return S_OK;
    default: return S_OK;
    }
}
HRESULT j_async(XAsyncBlock* async, const void* identity, HRESULT hr, builder build, void* arg) {
    xasync_load();
    if (!x_begin) return E_FAIL;
    job* j = calloc(1, sizeof *j);
    j->hr = hr; j->build = build; j->arg = arg;
    if (build) {
        // Sized by building once into scratch (per call: no shared state).
        size_t cap = 256 * 1024;
        char* scratch = malloc(cap);
        arena a = {scratch, 0, cap};
        build(&a, arg);
        j->size = a.off ? a.off : 1;
        free(scratch);
    }
    HRESULT r = x_begin(async, j, identity, "janus", provider);
    if (FAILED(r)) { free(j->arg); free(j); }
    return r;
}
HRESULT j_result_size(XAsyncBlock* async, size_t* size) {
    xasync_load();
    return x_getsize(async, size);
}
HRESULT j_result(XAsyncBlock* async, const void* identity, size_t size, void* buf, void** result, size_t* used) {
    xasync_load();
    size_t u = 0;
    HRESULT r = x_getres(async, identity, size, buf, &u);
    if (used) *used = u;
    if (result) *result = SUCCEEDED(r) ? buf : NULL;
    return r;
}
