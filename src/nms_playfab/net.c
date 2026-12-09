#include "net.h"
#include <winsock2.h>
#include <ws2tcpip.h>

// ---- writer ----------------------------------------------------------------
static void w_need(wbuf* w, size_t k) {
    if (w->n + k <= w->cap) return;
    while (w->n + k > w->cap) w->cap = w->cap ? w->cap * 2 : 256;
    w->p = realloc(w->p, w->cap);
}
void w_init(wbuf* w, uint16_t type) {
    w->p = NULL; w->n = w->cap = 0;
    w_need(w, 6);
    w->n = 4;                                   // length, filled in net_send
    memcpy(w->p + 4, &type, 2); w->n = 6;
}
void w_u8(wbuf* w, uint8_t v) { w_need(w, 1); w->p[w->n++] = v; }
void w_u32(wbuf* w, uint32_t v) { w_need(w, 4); memcpy(w->p + w->n, &v, 4); w->n += 4; }
void w_u64(wbuf* w, uint64_t v) { w_need(w, 8); memcpy(w->p + w->n, &v, 8); w->n += 8; }
void w_str(wbuf* w, const char* s) {
    size_t k = s ? strlen(s) : 0;
    if (k > 65535) k = 65535;
    uint16_t l = (uint16_t)k;
    w_need(w, 2 + k); memcpy(w->p + w->n, &l, 2); w->n += 2;
    if (k) memcpy(w->p + w->n, s, k);
    w->n += k;
}
void w_blob(wbuf* w, const void* p, uint32_t k) {
    w_u32(w, k); w_need(w, k);
    if (k) memcpy(w->p + w->n, p, k);
    w->n += k;
}
void w_free(wbuf* w) { free(w->p); w->p = NULL; w->n = w->cap = 0; }

// ---- reader ----------------------------------------------------------------
static bool r_has(rbuf* r, size_t k) { if (r->bad || r->i + k > r->n) { r->bad = true; return false; } return true; }
uint8_t r_u8(rbuf* r) { if (!r_has(r, 1)) return 0; return r->p[r->i++]; }
uint32_t r_u32(rbuf* r) { uint32_t v = 0; if (r_has(r, 4)) { memcpy(&v, r->p + r->i, 4); r->i += 4; } return v; }
uint64_t r_u64(rbuf* r) { uint64_t v = 0; if (r_has(r, 8)) { memcpy(&v, r->p + r->i, 8); r->i += 8; } return v; }
char* r_str(rbuf* r) {
    uint16_t l = 0;
    if (r_has(r, 2)) { memcpy(&l, r->p + r->i, 2); r->i += 2; }
    char* s = malloc((size_t)l + 1);
    if (l && r_has(r, l)) { memcpy(s, r->p + r->i, l); r->i += l; } else l = 0;
    s[l] = 0;
    return s;
}
const uint8_t* r_blob(rbuf* r, uint32_t* n) {
    uint32_t l = r_u32(r);
    if (!r_has(r, l)) { *n = 0; return NULL; }
    const uint8_t* p = r->p + r->i; r->i += l; *n = l;
    return p;
}

// ---- connection ------------------------------------------------------------
typedef struct waiter { uint32_t req; HANDLE ev; uint8_t* body; size_t n; uint16_t type; struct waiter* next; } waiter;
struct netconn {
    char who[32];
    net_handler h; void* ctx;
    SOCKET s;
    CRITICAL_SECTION send_cs, wait_cs;
    waiter* waiters;
    volatile LONG next_req;
    volatile LONG up;
    HANDLE thread;
};

static uint16_t port(void) {
    char b[16];
    DWORD k = GetEnvironmentVariableA("JANUS_PF_PORT", b, sizeof b);
    int p = (k > 0 && k < sizeof b) ? atoi(b) : 0;
    return (uint16_t)(p > 0 && p < 65536 ? p : 47731);
}

static bool send_all(SOCKET s, const uint8_t* p, size_t n) {
    while (n) {
        int k = send(s, (const char*)p, (int)(n > 0x40000000 ? 0x40000000 : n), 0);
        if (k <= 0) return false;
        p += k; n -= (size_t)k;
    }
    return true;
}
static bool recv_all(SOCKET s, uint8_t* p, size_t n) {
    while (n) {
        int k = recv(s, (char*)p, (int)(n > 0x40000000 ? 0x40000000 : n), 0);
        if (k <= 0) return false;
        p += k; n -= (size_t)k;
    }
    return true;
}

static bool do_connect(netconn* c) {
    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) return false;
    struct sockaddr_in a = {0};
    a.sin_family = AF_INET; a.sin_port = htons(port()); a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (connect(s, (struct sockaddr*)&a, sizeof a) != 0) { closesocket(s); return false; }
    int one = 1;
    setsockopt(s, IPPROTO_TCP, TCP_NODELAY, (const char*)&one, sizeof one);
    c->s = s;
    wbuf w; w_init(&w, M_HELLO);
    char t[17]; j_title_id(j_steamid(), t);
    w_str(&w, t); w_str(&w, j_persona()); w_u64(&w, j_steamid()); w_str(&w, c->who);
    InterlockedExchange(&c->up, 1);
    net_send(c, &w);
    jlog("net[%s]: connected to broker :%u", c->who, port());
    return true;
}

static DWORD WINAPI rx(LPVOID p) {
    netconn* c = p;
    for (;;) {
        if (!c->up) {
            if (!do_connect(c)) { Sleep(500); continue; }
        }
        uint32_t len;
        if (!recv_all(c->s, (uint8_t*)&len, 4) || len < 2 || len > 64u * 1024 * 1024) goto lost;
        uint8_t* f = malloc(len);
        if (!recv_all(c->s, f, len)) { free(f); goto lost; }
        uint16_t type; memcpy(&type, f, 2);
        // A reply someone waits for?
        if (len >= 6) {
            uint32_t req; memcpy(&req, f + 2, 4);
            EnterCriticalSection(&c->wait_cs);
            waiter* w = c->waiters;
            while (w && !(w->req == req && !w->body)) w = w->next;
            if (w && req) {
                w->body = malloc(len - 2); memcpy(w->body, f + 2, len - 2);
                w->n = len - 2; w->type = type;
                SetEvent(w->ev);
                LeaveCriticalSection(&c->wait_cs);
                free(f);
                continue;
            }
            LeaveCriticalSection(&c->wait_cs);
        }
        rbuf r = {f + 2, len - 2, 0, false};
        c->h(type, &r, c->ctx);
        free(f);
        continue;
    lost:
        jlog("net[%s]: broker connection lost", c->who);
        InterlockedExchange(&c->up, 0);
        closesocket(c->s);
        c->s = INVALID_SOCKET;
        c->h(0, NULL, c->ctx);                  // type 0: connection lost
        Sleep(500);
    }
    return 0;
}

netconn* net_open(const char* who, net_handler h, void* ctx) {
    static INIT_ONCE once = INIT_ONCE_STATIC_INIT;
    BOOL pending;
    InitOnceBeginInitialize(&once, 0, &pending, NULL);
    if (pending) { WSADATA d; WSAStartup(MAKEWORD(2, 2), &d); InitOnceComplete(&once, 0, NULL); }
    netconn* c = calloc(1, sizeof *c);
    snprintf(c->who, sizeof c->who, "%s", who);
    c->h = h; c->ctx = ctx; c->s = INVALID_SOCKET;
    InitializeCriticalSection(&c->send_cs);
    InitializeCriticalSection(&c->wait_cs);
    // Connect now (so the first calls find it up), then keep receiving.
    for (int i = 0; i < 20 && !do_connect(c); i++) Sleep(250);
    c->thread = CreateThread(NULL, 0, rx, c, 0, NULL);
    return c;
}

bool net_up(netconn* c) { return c && c->up; }
uint32_t net_req(netconn* c) { return (uint32_t)InterlockedIncrement(&c->next_req); }

bool net_send(netconn* c, wbuf* w) {
    uint32_t len = (uint32_t)(w->n - 4);
    memcpy(w->p, &len, 4);
    bool ok = false;
    EnterCriticalSection(&c->send_cs);
    if (c->up && c->s != INVALID_SOCKET) ok = send_all(c->s, w->p, w->n);
    LeaveCriticalSection(&c->send_cs);
    w_free(w);
    return ok;
}

uint8_t* net_call(netconn* c, wbuf* w, uint32_t req, uint32_t ms, size_t* n, uint16_t* type) {
    waiter wt = {0};
    wt.req = req; wt.ev = CreateEventA(NULL, TRUE, FALSE, NULL);
    EnterCriticalSection(&c->wait_cs);
    wt.next = c->waiters; c->waiters = &wt;
    LeaveCriticalSection(&c->wait_cs);
    uint8_t* body = NULL;
    if (net_send(c, w) && WaitForSingleObject(wt.ev, ms) == WAIT_OBJECT_0) {
        body = wt.body; if (n) *n = wt.n; if (type) *type = wt.type;
    }
    EnterCriticalSection(&c->wait_cs);
    for (waiter** p = &c->waiters; *p; p = &(*p)->next) if (*p == &wt) { *p = wt.next; break; }
    LeaveCriticalSection(&c->wait_cs);
    if (!body) free(wt.body);
    CloseHandle(wt.ev);
    return body;
}
