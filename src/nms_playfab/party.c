// PartyWin.dll stand-in: PlayFab Party networks between the instances on
// this PC, relayed by Janus's local broker over loopback TCP. Voice chat is
// absent (chat controls exist but carry nothing); text chat isn't relayed.
//
// Threading as in multiplayer.c: the receive thread queues raw frames; the
// game's thread turns them into state changes in PartyStartProcessing-
// StateChanges, and handle/endpoint lists change only there.
#include "net.h"

typedef uint32_t PartyError;
typedef uint8_t PartyBool;
#define OK 0
#define ERR 1

#pragma pack(push, 8)
typedef struct { char networkIdentifier[37]; char regionName[20]; uint8_t opaqueConnectionInformation[300]; } PARTY_NETWORK_DESCRIPTOR;
typedef struct { uint32_t maxUserCount, maxDeviceCount, maxUsersPerDeviceCount, maxDevicesPerUserCount, maxEndpointsPerDeviceCount, directPeerConnectivityOptions; } PARTY_NETWORK_CONFIGURATION;
typedef struct { char regionName[20]; uint32_t roundTripLatencyInMilliseconds; } PARTY_REGION;
typedef struct { const char* identifier; uint32_t revocability; uint32_t entityIdCount; const char* const* entityIds; } PARTY_INVITATION_CONFIGURATION;
typedef struct { const void* buffer; uint32_t bufferByteCount; } PARTY_DATA_BUFFER;
#pragma pack(pop)

enum {
    SC_DESTROY_LOCAL_USER_COMPLETED = 1, SC_CREATE_NEW_NETWORK_COMPLETED = 2, SC_CONNECT_TO_NETWORK_COMPLETED = 3,
    SC_AUTHENTICATE_LOCAL_USER_COMPLETED = 4, SC_NETWORK_CONFIGURATION_MADE_AVAILABLE = 5, SC_LOCAL_USER_REMOVED = 7,
    SC_CREATE_ENDPOINT_COMPLETED = 10, SC_ENDPOINT_CREATED = 12, SC_ENDPOINT_DESTROYED = 13,
    SC_REMOTE_DEVICE_CREATED = 14, SC_REMOTE_DEVICE_DESTROYED = 15, SC_REMOTE_DEVICE_JOINED_NETWORK = 16,
    SC_REMOTE_DEVICE_LEFT_NETWORK = 17, SC_LEAVE_NETWORK_COMPLETED = 19, SC_NETWORK_DESTROYED = 20,
    SC_ENDPOINT_MESSAGE_RECEIVED = 21, SC_DATA_BUFFERS_RETURNED = 22,
    SC_CREATE_CHAT_CONTROL_COMPLETED = 31, SC_CHAT_CONTROL_CREATED = 33,
    SC_SET_CHAT_AUDIO_INPUT_COMPLETED = 38, SC_SET_CHAT_AUDIO_OUTPUT_COMPLETED = 39,
    SC_SET_TEXT_TO_SPEECH_PROFILE_COMPLETED = 42, SC_CHAT_CONTROL_JOINED_NETWORK = 46,
    SC_CHAT_CONTROL_LEFT_NETWORK = 47, SC_CONNECT_CHAT_CONTROL_COMPLETED = 48,
    SC_SET_TRANSCRIPTION_OPTIONS_COMPLETED = 56, SC_SET_TEXT_CHAT_OPTIONS_COMPLETED = 57,
};
enum { R_SUCCEEDED = 0, R_UNKNOWN = 1, R_NETWORK_NO_LONGER_EXISTS = 11, R_LEAVE_NETWORK_CALLED = 14 };
enum { D_REQUESTED = 0, D_DISCONNECTED = 1 };

// ---- objects ------------------------------------------------------------------
typedef struct PARTY_NETWORK PARTY_NETWORK;
typedef struct PARTY_LOCAL_USER { uint32_t magic; char entity[40]; } PARTY_LOCAL_USER;
typedef struct PARTY_DEVICE { uint32_t magic; uint32_t id; bool local; bool announced; } PARTY_DEVICE;
typedef struct PARTY_ENDPOINT { uint32_t magic; PARTY_NETWORK* net; uint32_t id; uint32_t dev; char entity[40]; bool local, alive; uint32_t req; void* async; PARTY_LOCAL_USER* user; } PARTY_ENDPOINT;
typedef struct PARTY_CHAT_CONTROL { uint32_t magic; char entity[40]; bool local; } PARTY_CHAT_CONTROL;
struct PARTY_NETWORK {
    uint32_t magic;
    PARTY_NETWORK_DESCRIPTOR desc;
    PARTY_NETWORK_CONFIGURATION config;
    void* custom;
    void* connect_async;
    uint32_t mydev;
    bool connected, authenticated, gone;
    PARTY_ENDPOINT* eps[256]; uint32_t neps;       // every endpoint ever (alive flag)
    PARTY_ENDPOINT* live[256]; uint32_t nlive;     // what GetEndpoints shows
    uint32_t devs[64]; uint32_t ndevs;             // remote devices in it
    bool auth_pending; PARTY_LOCAL_USER* auth_user; void* auth_async;   // asked before connected
};
#define MAGIC_NET 0x4E455457u
#define MAGIC_EP  0x45504E54u

static int party_handle;
static PARTY_DEVICE local_device = {0x44455643u, 0, true, true};
static PARTY_LOCAL_USER* local_user;
static PARTY_CHAT_CONTROL* local_chat;
static PARTY_DEVICE* devices[128]; static uint32_t ndevices;
static PARTY_NETWORK* nets[32]; static uint32_t nnets;
static netconn* net;
static CRITICAL_SECTION q_cs;
typedef struct qitem { uint16_t type; uint8_t* body; size_t n; struct qitem* next; } qitem;
static qitem *q_head, *q_tail;

// pending broker requests: req -> what to complete
typedef enum { K_CREATE, K_CONNECT, K_LEAVE } kind;
typedef struct pend { uint32_t req; kind k; PARTY_NETWORK* n; void* async; PARTY_LOCAL_USER* user; struct pend* next; } pend;
static pend* pending;

// ---- state change batch --------------------------------------------------------
static void** b_ptrs; static uint32_t b_n, b_cap;
static void* b_alloc(size_t n) {
    if (b_n == b_cap) { b_cap = b_cap ? b_cap * 2 : 64; b_ptrs = realloc(b_ptrs, b_cap * sizeof(void*)); }
    void* p = calloc(1, n ? n : 1);
    b_ptrs[b_n++] = p;
    return p;
}
static const void** sc_list; static uint32_t sc_n, sc_cap;
static void* sc_new(uint32_t type, size_t size) {
    uint32_t* p = b_alloc(size);
    *p = type;
    if (sc_n == sc_cap) { sc_cap = sc_cap ? sc_cap * 2 : 64; sc_list = realloc(sc_list, sc_cap * sizeof(void*)); }
    sc_list[sc_n++] = p;
    return p;
}
// Locally made state changes are queued too (as frames of type 0xFFxx), so
// they come out in Start, in order with the broker's.
static void q_push(uint16_t type, const void* body, size_t n) {
    qitem* q = calloc(1, sizeof *q);
    q->type = type; q->n = n;
    if (n) { q->body = malloc(n); memcpy(q->body, body, n); }
    EnterCriticalSection(&q_cs);
    if (q_tail) q_tail->next = q; else q_head = q;
    q_tail = q;
    LeaveCriticalSection(&q_cs);
}
enum { L_SIMPLE = 0xFF01 };      // a ready-made state change: body = its bytes
static void q_sc(const void* sc, size_t n) { q_push(L_SIMPLE, sc, n); }

static void on_frame(uint16_t type, rbuf* r, void* ctx) {
    (void)ctx;
    if (!r) { q_push(0, NULL, 0); return; }
    q_push(type, r->p, r->n);
}
static void ensure(void) {
    static INIT_ONCE once = INIT_ONCE_STATIC_INIT;
    BOOL p;
    InitOnceBeginInitialize(&once, 0, &p, NULL);
    if (p) { InitializeCriticalSection(&q_cs); InitOnceComplete(&once, 0, NULL); }
    if (!net) net = net_open("party", on_frame, NULL);
}
static void add_pending(uint32_t req, kind k, PARTY_NETWORK* n, void* async, PARTY_LOCAL_USER* u) {
    pend* p = calloc(1, sizeof *p);
    p->req = req; p->k = k; p->n = n; p->async = async; p->user = u;
    p->next = pending; pending = p;
}
static pend* take_pending(uint32_t req) {
    for (pend** p = &pending; *p; p = &(*p)->next)
        if ((*p)->req == req) { pend* x = *p; *p = x->next; return x; }
    return NULL;
}

static PARTY_NETWORK* net_by_id(const char* id) {
    for (uint32_t i = 0; i < nnets; i++) if (!nets[i]->gone && !strcmp(nets[i]->desc.networkIdentifier, id)) return nets[i];
    return NULL;
}
static PARTY_DEVICE* device(uint32_t id) {
    for (uint32_t i = 0; i < ndevices; i++) if (devices[i]->id == id) return devices[i];
    PARTY_DEVICE* d = calloc(1, sizeof *d);
    d->magic = 0x44455643u; d->id = id;
    if (ndevices < 128) devices[ndevices++] = d;
    return d;
}
static PARTY_ENDPOINT* ep_by_id(PARTY_NETWORK* n, uint32_t id) {
    for (uint32_t i = 0; i < n->neps; i++) if (n->eps[i]->id == id && n->eps[i]->alive) return n->eps[i];
    return NULL;
}
static void live_rebuild(PARTY_NETWORK* n) {
    n->nlive = 0;
    for (uint32_t i = 0; i < n->neps; i++) if (n->eps[i]->alive && n->eps[i]->id) n->live[n->nlive++] = n->eps[i];
}
static PARTY_ENDPOINT* ep_add(PARTY_NETWORK* n, uint32_t id, uint32_t dev, const char* entity, bool local) {
    if (n->neps >= 256) return NULL;
    PARTY_ENDPOINT* e = calloc(1, sizeof *e);
    e->magic = MAGIC_EP; e->net = n; e->id = id; e->dev = dev; e->local = local; e->alive = true;
    snprintf(e->entity, sizeof e->entity, "%s", entity ? entity : "");
    n->eps[n->neps++] = e;
    return e;
}

// ---- API: setup ------------------------------------------------------------------
EXPORT PartyError PartyInitialize(const char* title, void** h) { jlog("PartyInitialize %s", title); ensure(); *h = &party_handle; return OK; }
EXPORT PartyError PartyCleanup(void* h) { (void)h; jlog("PartyCleanup"); return OK; }
EXPORT PartyError PartyGetLocalDevice(void* h, PARTY_DEVICE** d) { (void)h; *d = &local_device; return OK; }
EXPORT PartyError PartyCreateLocalUser(void* h, const char* id, const char* tok, PARTY_LOCAL_USER** u) {
    (void)h; (void)tok;
    jlog("PartyCreateLocalUser %s", id);
    PARTY_LOCAL_USER* x = calloc(1, sizeof *x);
    x->magic = 0x4C555352u;
    snprintf(x->entity, sizeof x->entity, "%s", id);
    local_user = x;
    *u = x;
    return OK;
}
EXPORT PartyError PartyDestroyLocalUser(void* h, PARTY_LOCAL_USER* u, void* async) {
    (void)h;
    struct { uint32_t t, r, e; PARTY_LOCAL_USER* u; void* a; } s = {SC_DESTROY_LOCAL_USER_COMPLETED, R_SUCCEEDED, 0, u, async};
    q_sc(&s, sizeof s);
    return OK;
}
EXPORT PartyError PartyLocalUserGetEntityId(PARTY_LOCAL_USER* u, const char** id) { *id = u ? u->entity : ""; return OK; }
EXPORT PartyError PartyLocalUserUpdateEntityToken(PARTY_LOCAL_USER* u, const char* t) { (void)u; (void)t; return OK; }

// ---- descriptors -------------------------------------------------------------------
#define DESC_PREFIX "janus-party:"
EXPORT PartyError PartySerializeNetworkDescriptor(const PARTY_NETWORK_DESCRIPTOR* d, char* out) {
    snprintf(out, 449, DESC_PREFIX "%s", d->networkIdentifier);
    return OK;
}
EXPORT PartyError PartyDeserializeNetworkDescriptor(const char* s, PARTY_NETWORK_DESCRIPTOR* d) {
    if (!s || strncmp(s, DESC_PREFIX, strlen(DESC_PREFIX))) { jlog("PROBLEM: PartyDeserializeNetworkDescriptor: not ours: %.60s", s ? s : "-"); return ERR; }
    memset(d, 0, sizeof *d);
    snprintf(d->networkIdentifier, sizeof d->networkIdentifier, "%s", s + strlen(DESC_PREFIX));
    snprintf(d->regionName, sizeof d->regionName, "janus");
    return OK;
}

static void new_uuid(char out[37]) {
    static uint32_t ctr;
    LARGE_INTEGER t; QueryPerformanceCounter(&t);
    uint64_t a = j_steamid() ^ (uint64_t)t.QuadPart, b = ((uint64_t)GetCurrentProcessId() << 32) ^ (++ctr) ^ (uint64_t)GetTickCount64();
    snprintf(out, 37, "%08x-%04x-4%03x-a%03x-%012llx", (uint32_t)(a >> 32), (uint32_t)(a >> 16) & 0xffff, (uint32_t)a & 0xfff,
             (uint32_t)(b >> 52) & 0xfff, (unsigned long long)(b & 0xffffffffffffull));
}
static PARTY_NETWORK* new_net(const PARTY_NETWORK_DESCRIPTOR* d) {
    PARTY_NETWORK* n = calloc(1, sizeof *n);
    n->magic = MAGIC_NET; n->desc = *d;
    n->config.maxUserCount = n->config.maxDeviceCount = 32;
    n->config.maxUsersPerDeviceCount = 1; n->config.maxDevicesPerUserCount = 1; n->config.maxEndpointsPerDeviceCount = 32;
    if (nnets < 32) nets[nnets++] = n;
    return n;
}

// ---- API: networks ------------------------------------------------------------------
typedef struct { uint32_t t, r, e; PARTY_LOCAL_USER* user; PARTY_NETWORK_CONFIGURATION cfg; uint32_t regionCount; const PARTY_REGION* regions; void* async; PARTY_NETWORK_DESCRIPTOR desc; const char* invitation; } SC_CreateNet;
typedef struct { uint32_t t, r, e; PARTY_NETWORK_DESCRIPTOR desc; void* async; PARTY_NETWORK* n; } SC_Connect;
typedef struct { uint32_t t, r, e; PARTY_NETWORK* n; PARTY_LOCAL_USER* user; const char* invitation; void* async; } SC_Auth;
typedef struct { uint32_t t; PARTY_NETWORK* n; PARTY_NETWORK_CONFIGURATION* cfg; } SC_ConfigAvail;
typedef struct { uint32_t t; PARTY_NETWORK* n; PARTY_LOCAL_USER* user; uint32_t reason; } SC_UserRemoved;
typedef struct { uint32_t t, r, e; PARTY_NETWORK* n; PARTY_LOCAL_USER* user; void* async; PARTY_ENDPOINT* ep; } SC_CreateEp;
typedef struct { uint32_t t; PARTY_NETWORK* n; PARTY_ENDPOINT* ep; } SC_EpCreated;
typedef struct { uint32_t t; PARTY_NETWORK* n; PARTY_ENDPOINT* ep; uint32_t reason, e; } SC_EpDestroyed;
typedef struct { uint32_t t; PARTY_DEVICE* d; } SC_Device;
typedef struct { uint32_t t; PARTY_DEVICE* d; PARTY_NETWORK* n; } SC_DevJoined;
typedef struct { uint32_t t, reason, e; PARTY_DEVICE* d; PARTY_NETWORK* n; } SC_DevLeft;
typedef struct { uint32_t t, r, e; PARTY_NETWORK* n; void* async; } SC_Leave;
typedef struct { uint32_t t, reason, e; PARTY_NETWORK* n; } SC_NetDestroyed;
typedef struct { uint32_t t; PARTY_NETWORK* n; PARTY_ENDPOINT* from; uint32_t nrecv; PARTY_ENDPOINT** recv; uint32_t options; uint32_t size; const void* data; } SC_Msg;
typedef struct { uint32_t t; PARTY_NETWORK* n; PARTY_ENDPOINT* from; uint32_t nbuf; const PARTY_DATA_BUFFER* bufs; void* id; } SC_Returned;

EXPORT PartyError PartyCreateNewNetwork(void* h, PARTY_LOCAL_USER* user, const PARTY_NETWORK_CONFIGURATION* cfg, uint32_t nregions, const PARTY_REGION* regions,
                                        const PARTY_INVITATION_CONFIGURATION* inv, void* async, PARTY_NETWORK_DESCRIPTOR* out, char* applied) {
    (void)h; (void)nregions; (void)regions;
    ensure();
    PARTY_NETWORK_DESCRIPTOR d; memset(&d, 0, sizeof d);
    new_uuid(d.networkIdentifier);
    snprintf(d.regionName, sizeof d.regionName, "janus");
    *out = d;
    if (applied) snprintf(applied, 128, "%s", inv && inv->identifier ? inv->identifier : "janus");
    uint32_t req = net_req(net);
    wbuf w; w_init(&w, M_P_CREATE); w_u32(&w, req); w_str(&w, d.networkIdentifier);
    PARTY_NETWORK* n = new_net(&d);
    if (cfg) n->config = *cfg;
    add_pending(req, K_CREATE, n, async, user);
    jlog("PartyCreateNewNetwork %s (max devices %u)", d.networkIdentifier, cfg ? cfg->maxDeviceCount : 0);
    if (!net_send(net, &w)) { take_pending(req); jlog("  broker down"); return ERR; }
    return OK;
}

EXPORT PartyError PartyConnectToNetwork(void* h, const PARTY_NETWORK_DESCRIPTOR* d, void* async, PARTY_NETWORK** out) {
    (void)h; ensure();
    PARTY_NETWORK* n = net_by_id(d->networkIdentifier);
    if (!n || n->connected) n = new_net(d);
    n->connect_async = async;
    uint32_t req = net_req(net);
    wbuf w; w_init(&w, M_P_CONNECT); w_u32(&w, req); w_str(&w, d->networkIdentifier);
    add_pending(req, K_CONNECT, n, async, NULL);
    jlog("PartyConnectToNetwork %s", d->networkIdentifier);
    if (!net_send(net, &w)) { take_pending(req); return ERR; }
    if (out) *out = n;
    return OK;
}

EXPORT PartyError PartyNetworkAuthenticateLocalUser(PARTY_NETWORK* n, PARTY_LOCAL_USER* user, const char* inv, void* async) {
    jlog("PartyNetworkAuthenticateLocalUser %s", n ? n->desc.networkIdentifier : "-");
    struct { uint16_t pad; PARTY_NETWORK* n; PARTY_LOCAL_USER* u; void* a; } body = {0, n, user, async};
    (void)inv;
    q_push(0xFF02, &body, sizeof body);
    return OK;
}

EXPORT PartyError PartyNetworkCreateEndpoint(PARTY_NETWORK* n, PARTY_LOCAL_USER* user, uint32_t nprops, const char* const* keys, const PARTY_DATA_BUFFER* vals, void* async, PARTY_ENDPOINT** out) {
    (void)nprops; (void)keys; (void)vals;
    if (!n || n->magic != MAGIC_NET) return ERR;
    PARTY_ENDPOINT* e = ep_add(n, 0, n->mydev, user ? user->entity : "", true);
    if (!e) return ERR;
    e->async = async; e->user = user;
    e->req = net_req(net);
    wbuf w; w_init(&w, M_P_CREATE_EP); w_u32(&w, e->req); w_str(&w, n->desc.networkIdentifier); w_str(&w, e->entity);
    jlog("PartyNetworkCreateEndpoint %s user=%s", n->desc.networkIdentifier, e->entity);
    if (!net_send(net, &w)) return ERR;
    if (out) *out = e;
    return OK;
}

EXPORT PartyError PartyNetworkLeaveNetwork(PARTY_NETWORK* n, void* async) {
    if (!n || n->magic != MAGIC_NET) return ERR;
    jlog("PartyNetworkLeaveNetwork %s", n->desc.networkIdentifier);
    uint32_t req = net_req(net);
    add_pending(req, K_LEAVE, n, async, NULL);
    wbuf w; w_init(&w, M_P_LEAVE); w_u32(&w, req); w_str(&w, n->desc.networkIdentifier);
    if (!net_send(net, &w)) {
        uint8_t fake[4 + 2 + 37] = {0}; memcpy(fake, &req, 4);
        q_push(M_P_LEFT, fake, 6);
    }
    return OK;
}

EXPORT PartyError PartyEndpointSendMessage(PARTY_ENDPOINT* from, uint32_t ntargets, PARTY_ENDPOINT* const* targets, uint32_t options,
                                           const void* queuing, uint32_t nbuf, const PARTY_DATA_BUFFER* bufs, void* msgid) {
    (void)queuing;
    if (!from || from->magic != MAGIC_EP || !from->id) return ERR;
    PARTY_NETWORK* n = from->net;
    uint32_t total = 0;
    for (uint32_t i = 0; i < nbuf; i++) total += bufs[i].bufferByteCount;
    wbuf w; w_init(&w, M_P_SEND);
    w_str(&w, n->desc.networkIdentifier); w_u32(&w, from->id); w_u32(&w, options);
    w_u32(&w, ntargets);
    for (uint32_t i = 0; i < ntargets; i++) w_u32(&w, targets[i] ? targets[i]->id : 0);
    w_u32(&w, total);
    for (uint32_t i = 0; i < nbuf; i++) {
        // append raw bytes (w_blob's length is the total, written above)
        size_t k = bufs[i].bufferByteCount;
        if (w.n + k > w.cap) { while (w.n + k > w.cap) w.cap = w.cap ? w.cap * 2 : 256; w.p = realloc(w.p, w.cap); }
        memcpy(w.p + w.n, bufs[i].buffer, k); w.n += k;
    }
    bool ok = net_send(net, &w);
    if (options & 0x4) {                                  // DONT_COPY_DATA_BUFFERS: hand them back
        struct { uint16_t pad; PARTY_ENDPOINT* from; uint32_t nbuf; const PARTY_DATA_BUFFER* bufs; void* id; } body = {0, from, nbuf, bufs, msgid};
        // The caller's buffer array may not outlive this call: copy it.
        PARTY_DATA_BUFFER* copy = malloc(sizeof *copy * (nbuf ? nbuf : 1));
        memcpy(copy, bufs, sizeof *copy * nbuf);
        body.bufs = copy;
        q_push(0xFF03, &body, sizeof body);
    }
    return ok ? OK : ERR;
}

// ---- API: getters ----------------------------------------------------------------------
EXPORT PartyError PartyEndpointGetNetwork(PARTY_ENDPOINT* e, PARTY_NETWORK** n) { if (!e || e->magic != MAGIC_EP) return ERR; *n = e->net; return OK; }
EXPORT PartyError PartyEndpointIsLocal(PARTY_ENDPOINT* e, PartyBool* l) { if (!e || e->magic != MAGIC_EP) return ERR; *l = e->local; return OK; }
EXPORT PartyError PartyEndpointGetEntityId(PARTY_ENDPOINT* e, const char** id) { if (!e || e->magic != MAGIC_EP) return ERR; *id = e->entity[0] ? e->entity : NULL; return OK; }
EXPORT PartyError PartyNetworkGetEndpoints(PARTY_NETWORK* n, uint32_t* c, PARTY_ENDPOINT* const** eps) { if (!n || n->magic != MAGIC_NET) return ERR; *c = n->nlive; *eps = n->live; return OK; }
EXPORT PartyError PartyNetworkGetNetworkConfiguration(PARTY_NETWORK* n, const PARTY_NETWORK_CONFIGURATION** c) { if (!n || n->magic != MAGIC_NET) return ERR; *c = &n->config; return OK; }
EXPORT PartyError PartyNetworkGetCustomContext(PARTY_NETWORK* n, void** c) { if (!n || n->magic != MAGIC_NET) return ERR; *c = n->custom; return OK; }
EXPORT PartyError PartyNetworkSetCustomContext(PARTY_NETWORK* n, void* c) { if (!n || n->magic != MAGIC_NET) return ERR; n->custom = c; return OK; }

// ---- API: chat (present, silent) ---------------------------------------------------------
typedef struct { uint32_t t, r, e; void* dev; PARTY_LOCAL_USER* user; const char* lang; void* async; PARTY_CHAT_CONTROL* cc; } SC_CreateChat;
typedef struct { uint32_t t; PARTY_CHAT_CONTROL* cc; } SC_ChatCreated;
typedef struct { uint32_t t, r, e; PARTY_NETWORK* n; PARTY_CHAT_CONTROL* cc; void* async; } SC_ConnectChat;
typedef struct { uint32_t t; PARTY_NETWORK* n; PARTY_CHAT_CONTROL* cc; } SC_ChatJoined;
typedef struct { uint32_t t, r, e; PARTY_CHAT_CONTROL* cc; uint32_t sel; const char* ctx; void* async; } SC_SetAudio;
typedef struct { uint32_t t, r, e; PARTY_CHAT_CONTROL* cc; uint32_t type; const char* profile; void* async; } SC_SetTts;
typedef struct { uint32_t t, r, e; PARTY_CHAT_CONTROL* cc; uint32_t options; void* async; } SC_SetOptions;

EXPORT PartyError PartyDeviceCreateChatControl(void* dev, PARTY_LOCAL_USER* user, const char* lang, void* async, PARTY_CHAT_CONTROL** out) {
    PARTY_CHAT_CONTROL* c = calloc(1, sizeof *c);
    c->magic = 0x43484154u; c->local = true;
    snprintf(c->entity, sizeof c->entity, "%s", user ? user->entity : "");
    local_chat = c;
    SC_CreateChat s = {SC_CREATE_CHAT_CONTROL_COMPLETED, R_SUCCEEDED, 0, dev, user, "en-US", async, c};
    (void)lang;
    q_sc(&s, sizeof s);
    SC_ChatCreated s2 = {SC_CHAT_CONTROL_CREATED, c};
    q_sc(&s2, sizeof s2);
    if (out) *out = c;
    return OK;
}
EXPORT PartyError PartyNetworkConnectChatControl(PARTY_NETWORK* n, PARTY_CHAT_CONTROL* c, void* async) {
    SC_ConnectChat s = {SC_CONNECT_CHAT_CONTROL_COMPLETED, R_SUCCEEDED, 0, n, c, async};
    q_sc(&s, sizeof s);
    SC_ChatJoined s2 = {SC_CHAT_CONTROL_JOINED_NETWORK, n, c};
    q_sc(&s2, sizeof s2);
    return OK;
}
EXPORT PartyError PartyChatControlSetPermissions(PARTY_CHAT_CONTROL* c, PARTY_CHAT_CONTROL* t, uint32_t o) { (void)c; (void)t; (void)o; return OK; }
EXPORT PartyError PartyChatControlGetPermissions(PARTY_CHAT_CONTROL* c, PARTY_CHAT_CONTROL* t, uint32_t* o) { (void)c; (void)t; *o = 0; return OK; }
EXPORT PartyError PartyChatControlSendText(PARTY_CHAT_CONTROL* c, uint32_t n, PARTY_CHAT_CONTROL* const* t, const char* text, uint32_t nb, const PARTY_DATA_BUFFER* b) {
    (void)c; (void)n; (void)t; (void)nb; (void)b; jlog("chat text (not relayed): %.80s", text ? text : ""); return OK;
}
EXPORT PartyError PartyChatControlSetAudioInput(PARTY_CHAT_CONTROL* c, uint32_t sel, const char* ctx, void* async) {
    SC_SetAudio s = {SC_SET_CHAT_AUDIO_INPUT_COMPLETED, R_SUCCEEDED, 0, c, sel, NULL, async}; (void)ctx; q_sc(&s, sizeof s); return OK;
}
EXPORT PartyError PartyChatControlSetAudioOutput(PARTY_CHAT_CONTROL* c, uint32_t sel, const char* ctx, void* async) {
    SC_SetAudio s = {SC_SET_CHAT_AUDIO_OUTPUT_COMPLETED, R_SUCCEEDED, 0, c, sel, NULL, async}; (void)ctx; q_sc(&s, sizeof s); return OK;
}
EXPORT PartyError PartyChatControlSetTextToSpeechProfile(PARTY_CHAT_CONTROL* c, uint32_t type, const char* prof, void* async) {
    SC_SetTts s = {SC_SET_TEXT_TO_SPEECH_PROFILE_COMPLETED, R_SUCCEEDED, 0, c, type, NULL, async}; (void)prof; q_sc(&s, sizeof s); return OK;
}
EXPORT PartyError PartyChatControlSetTranscriptionOptions(PARTY_CHAT_CONTROL* c, uint32_t o, void* async) {
    SC_SetOptions s = {SC_SET_TRANSCRIPTION_OPTIONS_COMPLETED, R_SUCCEEDED, 0, c, o, async}; q_sc(&s, sizeof s); return OK;
}
EXPORT PartyError PartyChatControlSetTextChatOptions(PARTY_CHAT_CONTROL* c, uint32_t o, void* async) {
    SC_SetOptions s = {SC_SET_TEXT_CHAT_OPTIONS_COMPLETED, R_SUCCEEDED, 0, c, o, async}; q_sc(&s, sizeof s); return OK;
}
EXPORT PartyError PartyChatControlSetAudioInputMuted(PARTY_CHAT_CONTROL* c, PartyBool m) { (void)c; (void)m; return OK; }
EXPORT PartyError PartyChatControlGetEntityId(PARTY_CHAT_CONTROL* c, const char** id) { *id = c ? c->entity : ""; return OK; }
EXPORT PartyError PartyChatControlIsLocal(PARTY_CHAT_CONTROL* c, PartyBool* l) { *l = c ? c->local : 1; return OK; }
EXPORT PartyError PartyChatControlGetChatIndicator(PARTY_CHAT_CONTROL* c, PARTY_CHAT_CONTROL* t, uint32_t* i) { (void)c; (void)t; *i = 4; return OK; }   // NO_REMOTE_INPUT
EXPORT PartyError PartyChatControlGetLocalChatIndicator(PARTY_CHAT_CONTROL* c, uint32_t* i) { (void)c; *i = 3; return OK; }                           // NO_AUDIO_INPUT

// ---- turning queued frames into state changes ---------------------------------------
static void ep_destroyed(PARTY_NETWORK* n, PARTY_ENDPOINT* e, uint32_t reason) {
    if (!e || !e->alive) return;
    e->alive = false;
    SC_EpDestroyed* s = sc_new(SC_ENDPOINT_DESTROYED, sizeof *s);
    s->n = n; s->ep = e; s->reason = reason;
}
static void dev_joined(PARTY_NETWORK* n, uint32_t id) {
    PARTY_DEVICE* d = device(id);
    if (!d->announced) { d->announced = true; SC_Device* s = sc_new(SC_REMOTE_DEVICE_CREATED, sizeof *s); s->d = d; }
    for (uint32_t i = 0; i < n->ndevs; i++) if (n->devs[i] == id) return;
    if (n->ndevs < 64) n->devs[n->ndevs++] = id;
    SC_DevJoined* j = sc_new(SC_REMOTE_DEVICE_JOINED_NETWORK, sizeof *j); j->d = d; j->n = n;
}
static void dev_left(PARTY_NETWORK* n, uint32_t id, uint32_t reason) {
    for (uint32_t i = 0; i < n->ndevs; i++) if (n->devs[i] == id) {
        n->devs[i] = n->devs[--n->ndevs];
        PARTY_DEVICE* d = device(id);
        SC_DevLeft* s = sc_new(SC_REMOTE_DEVICE_LEFT_NETWORK, sizeof *s); s->reason = reason; s->d = d; s->n = n;
        bool elsewhere = false;
        for (uint32_t k = 0; k < nnets; k++) for (uint32_t j = 0; j < nets[k]->ndevs; j++) if (nets[k]->devs[j] == id) elsewhere = true;
        if (!elsewhere && d->announced) { d->announced = false; SC_Device* x = sc_new(SC_REMOTE_DEVICE_DESTROYED, sizeof *x); x->d = d; }
        return;
    }
}
static void net_gone(PARTY_NETWORK* n, uint32_t reason, void* leave_async, bool leaving) {
    if (n->gone) return;
    for (uint32_t i = 0; i < n->neps; i++) ep_destroyed(n, n->eps[i], reason);
    while (n->ndevs) dev_left(n, n->devs[0], reason);
    if (local_chat) {
        struct { uint32_t t, reason, e; PARTY_NETWORK* n; PARTY_CHAT_CONTROL* cc; }* c = sc_new(SC_CHAT_CONTROL_LEFT_NETWORK, sizeof *c);
        c->reason = reason; c->n = n; c->cc = local_chat;
    }
    if (n->authenticated && local_user) {
        SC_UserRemoved* u = sc_new(SC_LOCAL_USER_REMOVED, sizeof *u); u->n = n; u->user = local_user; u->reason = 3;   // DESTROY_NETWORK
    }
    if (leaving) { SC_Leave* l = sc_new(SC_LEAVE_NETWORK_COMPLETED, sizeof *l); l->r = R_SUCCEEDED; l->n = n; l->async = leave_async; }
    SC_NetDestroyed* d = sc_new(SC_NETWORK_DESTROYED, sizeof *d); d->reason = reason; d->n = n;
    n->gone = true;
    n->nlive = 0;
    jlog("network %s destroyed (reason %u)", n->desc.networkIdentifier, reason);
}

static void authenticated(PARTY_NETWORK* n, PARTY_LOCAL_USER* u, void* async) {
    SC_Auth* s = sc_new(SC_AUTHENTICATE_LOCAL_USER_COMPLETED, sizeof *s);
    s->r = (n && n->connected && !n->gone) ? R_SUCCEEDED : R_NETWORK_NO_LONGER_EXISTS; s->n = n; s->user = u; s->invitation = "janus"; s->async = async;
    jlog("AuthenticateLocalUserCompleted %s r=%u", n ? n->desc.networkIdentifier : "-", s->r);
    if (s->r != R_SUCCEEDED) return;
    n->authenticated = true;
    SC_ConfigAvail* c = sc_new(SC_NETWORK_CONFIGURATION_MADE_AVAILABLE, sizeof *c); c->n = n; c->cfg = &n->config;
    // remote endpoints that were there before we joined
    for (uint32_t i = 0; i < n->neps; i++) if (!n->eps[i]->local && n->eps[i]->alive && n->eps[i]->id) {
        SC_EpCreated* e = sc_new(SC_ENDPOINT_CREATED, sizeof *e); e->n = n; e->ep = n->eps[i];
    }
    live_rebuild(n);
}

static void process(qitem* q) {
    rbuf r = {q->body, q->n, 0, false};
    switch (q->type) {
    case L_SIMPLE: {
        void* s = b_alloc(q->n); memcpy(s, q->body, q->n);
        if (sc_n == sc_cap) { sc_cap = sc_cap ? sc_cap * 2 : 64; sc_list = realloc(sc_list, sc_cap * sizeof(void*)); }
        sc_list[sc_n++] = s;
        break;
    }
    case 0xFF02: {                                        // authenticate (local)
        struct { uint16_t pad; PARTY_NETWORK* n; PARTY_LOCAL_USER* u; void* a; } b; memcpy(&b, q->body, sizeof b);
        PARTY_NETWORK* n = b.n;
        if (n && !n->connected && !n->gone) {             // completes once connected
            n->auth_pending = true; n->auth_user = b.u; n->auth_async = b.a;
            break;
        }
        authenticated(n, b.u, b.a);
        break;
    }
    case 0xFF03: {                                        // data buffers back
        struct { uint16_t pad; PARTY_ENDPOINT* from; uint32_t nbuf; const PARTY_DATA_BUFFER* bufs; void* id; } b; memcpy(&b, q->body, sizeof b);
        SC_Returned* s = sc_new(SC_DATA_BUFFERS_RETURNED, sizeof *s);
        s->n = b.from->net; s->from = b.from; s->nbuf = b.nbuf; s->bufs = b.bufs; s->id = b.id;
        if (b_n == b_cap) { b_cap = b_cap ? b_cap * 2 : 64; b_ptrs = realloc(b_ptrs, b_cap * sizeof(void*)); }
        b_ptrs[b_n++] = (void*)b.bufs;                    // freed with the batch
        break;
    }
    case M_P_CREATED: {
        uint32_t req = r_u32(&r); char* id = r_str(&r);
        pend* p = take_pending(req);
        if (p) {
            SC_CreateNet* s = sc_new(SC_CREATE_NEW_NETWORK_COMPLETED, sizeof *s);
            s->r = R_SUCCEEDED; s->user = p->user; s->cfg = p->n->config; s->async = p->async; s->desc = p->n->desc; s->invitation = "janus";
            PARTY_REGION* reg = b_alloc(sizeof *reg); snprintf(reg->regionName, sizeof reg->regionName, "janus");
            s->regionCount = 1; s->regions = reg;
            p->n->gone = true;          // the "created" record; ConnectToNetwork makes the live one
            jlog("CreateNewNetworkCompleted %s", id);
            free(p);
        }
        free(id);
        break;
    }
    case M_P_CONNECTED: {
        uint32_t req = r_u32(&r); uint8_t ok = r_u8(&r); uint32_t mydev = r_u32(&r);
        pend* p = take_pending(req);
        if (!p) break;
        PARTY_NETWORK* n = p->n;
        SC_Connect* s = sc_new(SC_CONNECT_TO_NETWORK_COMPLETED, sizeof *s);
        s->r = ok ? R_SUCCEEDED : R_NETWORK_NO_LONGER_EXISTS; s->desc = n->desc; s->async = p->async; s->n = n;
        jlog("%sConnectToNetworkCompleted %s ok=%u dev=%u", ok ? "" : "PROBLEM: ", n->desc.networkIdentifier, ok, mydev);
        if (ok) {
            n->connected = true; n->mydev = mydev;
            local_device.id = mydev;
            uint32_t nd = r_u32(&r);
            for (uint32_t i = 0; i < nd && !r.bad; i++) dev_joined(n, r_u32(&r));
            uint32_t ne = r_u32(&r);
            for (uint32_t i = 0; i < ne && !r.bad; i++) {
                uint32_t ep = r_u32(&r), dev = r_u32(&r); char* ent = r_str(&r);
                ep_add(n, ep, dev, ent, false);
                free(ent);
            }
        } else n->gone = true;
        if (n->auth_pending) { n->auth_pending = false; authenticated(n, n->auth_user, n->auth_async); }
        free(p);
        break;
    }
    case M_P_EP_CREATED: {
        uint32_t req = r_u32(&r); char* id = r_str(&r); uint32_t ep = r_u32(&r), dev = r_u32(&r); char* ent = r_str(&r);
        PARTY_NETWORK* n = net_by_id(id);
        if (n) {
            PARTY_ENDPOINT* e = NULL;
            if (req) for (uint32_t i = 0; i < n->neps; i++) if (n->eps[i]->local && n->eps[i]->req == req) e = n->eps[i];
            if (e) {
                e->id = ep;
                SC_CreateEp* s = sc_new(SC_CREATE_ENDPOINT_COMPLETED, sizeof *s);
                s->r = ep ? R_SUCCEEDED : R_UNKNOWN; s->n = n; s->user = e->user; s->async = e->async; s->ep = e;
                if (ep) { SC_EpCreated* c = sc_new(SC_ENDPOINT_CREATED, sizeof *c); c->n = n; c->ep = e; }
                else e->alive = false;
                jlog("CreateEndpointCompleted ep=%u", ep);
            } else if (!req && dev != n->mydev) {
                e = ep_add(n, ep, dev, ent, false);
                if (e && n->authenticated) { SC_EpCreated* c = sc_new(SC_ENDPOINT_CREATED, sizeof *c); c->n = n; c->ep = e; }
                jlog("remote endpoint %u (%s) on device %u", ep, ent, dev);
            }
            live_rebuild(n);
        }
        free(id); free(ent);
        break;
    }
    case M_P_MSG: {
        r_u32(&r); char* id = r_str(&r); uint32_t from = r_u32(&r), opts = r_u32(&r), nt = r_u32(&r);
        PARTY_NETWORK* n = net_by_id(id);
        free(id);
        if (!n || nt > 256) break;
        PARTY_ENDPOINT** recv = b_alloc(sizeof(void*) * (nt + 1));
        uint32_t k = 0;
        for (uint32_t i = 0; i < nt; i++) { PARTY_ENDPOINT* e = ep_by_id(n, r_u32(&r)); if (e) recv[k++] = e; }
        uint32_t size; const uint8_t* data = r_blob(&r, &size);
        PARTY_ENDPOINT* src = ep_by_id(n, from);
        if (!src || !k || r.bad) break;
        void* copy = b_alloc(size); memcpy(copy, data, size);
        SC_Msg* s = sc_new(SC_ENDPOINT_MESSAGE_RECEIVED, sizeof *s);
        s->n = n; s->from = src; s->nrecv = k; s->recv = recv; s->options = opts & 3; s->size = size; s->data = copy;
        break;
    }
    case M_P_EP_DESTROYED: {
        r_u32(&r); char* id = r_str(&r); uint32_t ep = r_u32(&r);
        PARTY_NETWORK* n = net_by_id(id);
        if (n) { ep_destroyed(n, ep_by_id(n, ep), D_REQUESTED); live_rebuild(n); }
        free(id);
        break;
    }
    case M_P_DEV_JOINED: {
        r_u32(&r); char* id = r_str(&r); uint32_t dev = r_u32(&r);
        PARTY_NETWORK* n = net_by_id(id);
        if (n && dev != n->mydev) dev_joined(n, dev);
        free(id);
        break;
    }
    case M_P_DEV_LEFT: {
        r_u32(&r); char* id = r_str(&r); uint32_t dev = r_u32(&r);
        PARTY_NETWORK* n = net_by_id(id);
        if (n) dev_left(n, dev, D_REQUESTED);
        free(id);
        break;
    }
    case M_P_LEFT: {
        uint32_t req = r_u32(&r);
        pend* p = take_pending(req);
        if (p) { net_gone(p->n, D_REQUESTED, p->async, true); free(p); }
        break;
    }
    case 0:                                               // broker lost
        for (uint32_t i = 0; i < nnets; i++) if (nets[i]->connected) net_gone(nets[i], D_DISCONNECTED, NULL, false);
        break;
    }
}

EXPORT PartyError PartyStartProcessingStateChanges(void* h, uint32_t* n, const void* const** c) {
    (void)h;
    ensure();
    sc_n = 0;
    EnterCriticalSection(&q_cs);
    qitem* q = q_head; q_head = q_tail = NULL;
    LeaveCriticalSection(&q_cs);
    while (q) {
        process(q);
        qitem* nx = q->next; free(q->body); free(q); q = nx;
    }
    *n = sc_n;
    static const void* none[1];
    *c = sc_n ? sc_list : none;
    return OK;
}
EXPORT PartyError PartyFinishProcessingStateChanges(void* h, uint32_t n, const void* const* c) {
    (void)h; (void)n; (void)c;
    for (uint32_t i = 0; i < b_n; i++) free(b_ptrs[i]);
    b_n = 0; sc_n = 0;
    return OK;
}
