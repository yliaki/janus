// PlayFabMultiplayerWin.dll stand-in: PlayFab Lobby on Janus's local broker
// (lobbies shared by the instances on this PC); matchmaking always fails
// (nobody to match with but the other local players, who join directly).
//
// Threading: the broker connection's receive thread only queues raw frames;
// everything visible to the game (lobby snapshots, state changes) changes in
// PFMultiplayerStartProcessingLobbyStateChanges, on the game's thread, and
// values returned by the getters stay valid until the next Start call.
#include "net.h"

#define HR_NOT_FOUND ((HRESULT)0x80070490)

// ---- PFLobby types (PlayFab Multiplayer 1.9) -------------------------------
typedef struct { uint32_t maxMemberCount, ownerMigrationPolicy, accessPolicy, searchPropertyCount;
                 const char* const* searchPropertyKeys; const char* const* searchPropertyValues;
                 uint32_t lobbyPropertyCount; const char* const* lobbyPropertyKeys; const char* const* lobbyPropertyValues; } PFLobbyCreateConfiguration;
typedef struct { uint32_t memberPropertyCount; const char* const* memberPropertyKeys; const char* const* memberPropertyValues; } PFLobbyJoinConfiguration;
typedef struct { const PFEntityKey* newOwner; const uint32_t* maxMemberCount; const uint32_t* accessPolicy; const uint32_t* membershipLock;
                 uint32_t searchPropertyCount; const char* const* searchPropertyKeys; const char* const* searchPropertyValues;
                 uint32_t lobbyPropertyCount; const char* const* lobbyPropertyKeys; const char* const* lobbyPropertyValues; } PFLobbyDataUpdate;
typedef struct { uint32_t memberPropertyCount; const char* const* memberPropertyKeys; const char* const* memberPropertyValues; } PFLobbyMemberDataUpdate;
typedef struct { PFEntityKey member; bool connectionStatusUpdated; uint32_t updatedMemberPropertyCount; const char* const* updatedMemberPropertyKeys; } PFLobbyMemberUpdateSummary;
typedef struct { bool includeSteamFriends, includeFacebookFriends; const char* includeXboxFriendsToken; } PFLobbySearchFriendsFilter;
typedef struct { const PFLobbySearchFriendsFilter* friendsFilter; const char* filterString; const char* sortString; const uint32_t* clientSearchResultCount; } PFLobbySearchConfiguration;
typedef struct { const char* lobbyId; const char* connectionString; const PFEntityKey* ownerEntity; uint32_t maxMemberCount, currentMemberCount, searchPropertyCount;
                 const char* const* searchPropertyKeys; const char* const* searchPropertyValues; uint32_t friendCount; const PFEntityKey* friends; uint32_t membershipLock; } PFLobbySearchResult;

enum { CreateAndJoinLobbyCompleted = 0, JoinLobbyCompleted = 1, MemberAdded = 2, AddMemberCompleted = 3, MemberRemoved = 4,
       ForceRemoveMemberCompleted = 5, LeaveLobbyCompleted = 6, Updated = 7, PostUpdateCompleted = 8, Disconnecting = 9,
       Disconnected = 10, JoinArrangedLobbyCompleted = 11, FindLobbiesCompleted = 12 };

typedef struct PFLobby PFLobby;
typedef struct { uint32_t type; HRESULT result; void* asyncContext; PFLobby* lobby; } SC_CreateAndJoin;
typedef struct { uint32_t type; HRESULT result; PFEntityKey newMember; void* asyncContext; PFLobby* lobby; } SC_Join;
typedef struct { uint32_t type; PFLobby* lobby; PFEntityKey member; } SC_MemberAdded;
typedef struct { uint32_t type; PFLobby* lobby; PFEntityKey member; uint32_t reason; } SC_MemberRemoved;
typedef struct { uint32_t type; HRESULT result; PFLobby* lobby; PFEntityKey targetMember; void* asyncContext; } SC_ForceRemove;
typedef struct { uint32_t type; PFLobby* lobby; const PFEntityKey* localUser; void* asyncContext; } SC_Leave;
typedef struct { uint32_t type; PFLobby* lobby; bool ownerUpdated, maxMembersUpdated, accessPolicyUpdated, membershipLockUpdated;
                 uint32_t updatedSearchPropertyCount; const char* const* updatedSearchPropertyKeys;
                 uint32_t updatedLobbyPropertyCount; const char* const* updatedLobbyPropertyKeys;
                 uint32_t memberUpdateCount; const PFLobbyMemberUpdateSummary* memberUpdates;
                 bool serverUpdated; uint32_t updatedServerPropertyCount; const char* const* updatedServerPropertyKeys; bool serverConnectionStatusUpdated; } SC_Updated;
typedef struct { uint32_t type; HRESULT result; PFLobby* lobby; PFEntityKey localUser; void* asyncContext; } SC_PostUpdate;
typedef struct { uint32_t type; PFLobby* lobby; uint32_t reason; } SC_Disconnecting;
typedef struct { uint32_t type; PFLobby* lobby; } SC_Disconnected;
typedef struct { uint32_t type; HRESULT result; PFEntityKey searchingEntity; void* asyncContext; uint32_t searchResultCount; const PFLobbySearchResult* searchResults; } SC_Find;

// ---- batch memory: every allocation of one Start..Finish cycle -----------
typedef struct { void** p; uint32_t n, cap; } batch;
static void* b_alloc(batch* b, size_t n) {
    if (b->n == b->cap) { b->cap = b->cap ? b->cap * 2 : 64; b->p = realloc(b->p, b->cap * sizeof(void*)); }
    void* p = calloc(1, n ? n : 1);
    b->p[b->n++] = p;
    return p;
}
static const char* b_str(batch* b, const char* s) { size_t n = strlen(s ? s : "") + 1; char* p = b_alloc(b, n); memcpy(p, s ? s : "", n); return p; }
static void b_free(batch* b) { for (uint32_t i = 0; i < b->n; i++) free(b->p[i]); b->n = 0; }
static PFEntityKey b_key(batch* b, const char* id) { PFEntityKey k = {b_str(b, id), b_str(b, "title_player_account")}; return k; }

// ---- lobby snapshots ---------------------------------------------------------
typedef struct { uint32_t n; char** k; char** v; } kvs;
typedef struct {
    char* id; char* conn; PFEntityKey owner; uint32_t max, access, lock;
    kvs search, props;
    uint32_t nm; PFEntityKey* members; kvs* mprops;
} snap;
static void kvs_read(rbuf* r, kvs* o) {
    o->n = r_u32(r);
    if (o->n > 1024) { o->n = 0; r->bad = true; }
    o->k = calloc(o->n + 1, sizeof(char*)); o->v = calloc(o->n + 1, sizeof(char*));
    for (uint32_t i = 0; i < o->n; i++) { o->k[i] = r_str(r); o->v[i] = r_str(r); }
}
static void kvs_free(kvs* o) { for (uint32_t i = 0; i < o->n; i++) { free(o->k[i]); free(o->v[i]); } free(o->k); free(o->v); }
static const char* kvs_get(const kvs* o, const char* k) { for (uint32_t i = 0; i < o->n; i++) if (!strcmp(o->k[i], k)) return o->v[i]; return NULL; }
static PFEntityKey mk_key(char* id) { PFEntityKey k = {id, "title_player_account"}; return k; }
static snap* snap_read(rbuf* r) {
    snap* s = calloc(1, sizeof *s);
    s->id = r_str(r); s->conn = r_str(r); s->owner = mk_key(r_str(r));
    s->max = r_u32(r); s->access = r_u32(r); s->lock = r_u32(r);
    kvs_read(r, &s->search); kvs_read(r, &s->props);
    s->nm = r_u32(r);
    if (s->nm > 256) { s->nm = 0; r->bad = true; }
    s->members = calloc(s->nm + 1, sizeof(PFEntityKey)); s->mprops = calloc(s->nm + 1, sizeof(kvs));
    for (uint32_t i = 0; i < s->nm; i++) { s->members[i] = mk_key(r_str(r)); kvs_read(r, &s->mprops[i]); }
    return s;
}
static void snap_free(snap* s) {
    if (!s) return;
    free(s->id); free(s->conn); free((char*)s->owner.id);
    kvs_free(&s->search); kvs_free(&s->props);
    for (uint32_t i = 0; i < s->nm; i++) { free((char*)s->members[i].id); kvs_free(&s->mprops[i]); }
    free(s->members); free(s->mprops); free(s);
}
static int snap_member(const snap* s, const char* id) { for (uint32_t i = 0; s && i < s->nm; i++) if (!strcmp(s->members[i].id, id)) return (int)i; return -1; }

struct PFLobby {
    uint32_t magic;
    snap* cur;            // what the getters show
    snap* old;            // previous one, freed at the next Start
    bool joined, gone;
    char local[40];       // our member (title player id)
};
#define LOBBY_MAGIC 0x4C4F4259u

// ---- module state ------------------------------------------------------------
static int mp_handle;
static netconn* net;
static CRITICAL_SECTION q_cs;
typedef struct qitem { uint16_t type; uint8_t* body; size_t n; struct qitem* next; } qitem;
static qitem *q_head, *q_tail;
typedef enum { P_CREATE, P_JOIN, P_FIND, P_UPDATE, P_LEAVE, P_KICK, P_ARRANGED } pkind;
typedef struct pend { uint32_t req; pkind kind; void* ctx; PFLobby* lobby; char who[40]; struct pend* next; } pend;
static pend* pending;
static PFLobby* lobbies[64]; static uint32_t nlobbies;
static batch lb_batch, mm_batch;
static CRITICAL_SECTION mq_cs; static qitem *mq_head, *mq_tail;
static const void** lb_list; static uint32_t lb_n, lb_cap;

static void q_push(uint16_t type, const uint8_t* body, size_t n) {
    qitem* q = calloc(1, sizeof *q);
    q->type = type; q->n = n;
    if (n) { q->body = malloc(n); memcpy(q->body, body, n); }
    EnterCriticalSection(&q_cs);
    if (q_tail) q_tail->next = q; else q_head = q;
    q_tail = q;
    LeaveCriticalSection(&q_cs);
}
static void mq_push(uint16_t type, const uint8_t* body, size_t n);
static void on_frame(uint16_t type, rbuf* r, void* ctx) {
    (void)ctx;
    if (!r) { q_push(0, NULL, 0); return; }
    if (type == M_MM_STATUS) { mq_push(type, r->p, r->n); return; }
    q_push(type, r->p, r->n);
}

static void add_pending(uint32_t req, pkind k, void* ctx, PFLobby* l, const char* who) {
    pend* p = calloc(1, sizeof *p);
    p->req = req; p->kind = k; p->ctx = ctx; p->lobby = l;
    snprintf(p->who, sizeof p->who, "%s", who ? who : "");
    p->next = pending; pending = p;
}
static pend* take_pending(uint32_t req) {
    for (pend** p = &pending; *p; p = &(*p)->next)
        if ((*p)->req == req) { pend* x = *p; *p = x->next; return x; }
    return NULL;
}
static PFLobby* lobby_by_id(const char* id) {
    for (uint32_t i = 0; i < nlobbies; i++) if (lobbies[i]->cur && !strcmp(lobbies[i]->cur->id, id) && !lobbies[i]->gone) return lobbies[i];
    return NULL;
}
static PFLobby* new_lobby(const char* local) {
    PFLobby* l = calloc(1, sizeof *l);
    l->magic = LOBBY_MAGIC;
    snprintf(l->local, sizeof l->local, "%s", local);
    if (nlobbies < 64) lobbies[nlobbies++] = l;
    return l;
}
static void set_snap(PFLobby* l, snap* s) { snap_free(l->old); l->old = l->cur; l->cur = s; }

static void emit(const void* sc) {
    if (lb_n == lb_cap) { lb_cap = lb_cap ? lb_cap * 2 : 32; lb_list = realloc(lb_list, lb_cap * sizeof(void*)); }
    lb_list[lb_n++] = sc;
}
static void emit_members_added(PFLobby* l) {
    for (uint32_t i = 0; i < l->cur->nm; i++) {
        SC_MemberAdded* m = b_alloc(&lb_batch, sizeof *m);
        m->type = MemberAdded; m->lobby = l; m->member = b_key(&lb_batch, l->cur->members[i].id);
        emit(m);
    }
}
static void emit_gone(PFLobby* l, uint32_t reason) {
    if (l->gone) return;
    l->gone = true;
    SC_Disconnecting* d = b_alloc(&lb_batch, sizeof *d); d->type = Disconnecting; d->lobby = l; d->reason = reason; emit(d);
    SC_Disconnected* e = b_alloc(&lb_batch, sizeof *e); e->type = Disconnected; e->lobby = l; emit(e);
}

static void ensure_net(void) {
    static INIT_ONCE once = INIT_ONCE_STATIC_INIT;
    BOOL pend_;
    InitOnceBeginInitialize(&once, 0, &pend_, NULL);
    if (pend_) { InitializeCriticalSection(&q_cs); InitializeCriticalSection(&mq_cs); InitOnceComplete(&once, 0, NULL); }
    if (!net) net = net_open("lobby", on_frame, NULL);
}

// ---- API -----------------------------------------------------------------------
EXPORT HRESULT PFMultiplayerInitialize(const char* title, void** h) { jlog("PFMultiplayerInitialize %s", title); ensure_net(); *h = &mp_handle; return S_OK; }
EXPORT HRESULT PFMultiplayerUninitialize(void* h) { (void)h; jlog("PFMultiplayerUninitialize"); return S_OK; }
EXPORT HRESULT PFMultiplayerSetEntityToken(void* h, const PFEntityKey* k, const char* t) { (void)h; (void)t; jlog("PFMultiplayerSetEntityToken %s", k ? k->id : "-"); return S_OK; }
EXPORT HRESULT PFMultiplayerSetThreadAffinityMask(uint32_t t, uint64_t m) { (void)t; (void)m; return S_OK; }

static void w_cfg(wbuf* w, uint32_t n, const char* const* k, const char* const* v) {
    w_u32(w, n);
    for (uint32_t i = 0; i < n; i++) { w_str(w, k[i]); w_str(w, v ? v[i] : ""); }
}
static void w_upd(wbuf* w, uint32_t n, const char* const* k, const char* const* v) {
    w_u32(w, n);
    for (uint32_t i = 0; i < n; i++) { w_str(w, k[i]); w_u8(w, !v || !v[i]); w_str(w, v ? v[i] : ""); }
}

EXPORT HRESULT PFMultiplayerCreateAndJoinLobby(void* h, const PFEntityKey* creator, const PFLobbyCreateConfiguration* cc,
                                               const PFLobbyJoinConfiguration* jc, void* ctx, PFLobby** out) {
    (void)h; ensure_net();
    PFLobby* l = new_lobby(creator->id);
    uint32_t req = net_req(net);
    wbuf w; w_init(&w, M_L_CREATE);
    w_u32(&w, req); w_str(&w, creator->id); w_u32(&w, cc->maxMemberCount); w_u32(&w, cc->accessPolicy);
    w_cfg(&w, cc->searchPropertyCount, cc->searchPropertyKeys, cc->searchPropertyValues);
    w_cfg(&w, cc->lobbyPropertyCount, cc->lobbyPropertyKeys, cc->lobbyPropertyValues);
    w_cfg(&w, jc ? jc->memberPropertyCount : 0, jc ? jc->memberPropertyKeys : NULL, jc ? jc->memberPropertyValues : NULL);
    for (uint32_t i = 0; i < cc->searchPropertyCount; i++) jlog("  create search %s=%s", cc->searchPropertyKeys[i], cc->searchPropertyValues[i]);
    for (uint32_t i = 0; i < cc->lobbyPropertyCount; i++) jlog("  create lobby %s=%s", cc->lobbyPropertyKeys[i], cc->lobbyPropertyValues[i]);
    for (uint32_t i = 0; jc && i < jc->memberPropertyCount; i++) jlog("  create member %s=%.200s", jc->memberPropertyKeys[i], jc->memberPropertyValues[i]);
    add_pending(req, P_CREATE, ctx, l, creator->id);
    jlog("PFMultiplayerCreateAndJoinLobby max=%u access=%u req=%u", cc->maxMemberCount, cc->accessPolicy, req);
    if (!net_send(net, &w)) { take_pending(req); jlog("  broker down"); return E_FAIL; }
    if (out) *out = l;
    return S_OK;
}

EXPORT HRESULT PFMultiplayerJoinLobby(void* h, const PFEntityKey* member, const char* conn, const PFLobbyJoinConfiguration* jc, void* ctx, PFLobby** out) {
    (void)h; ensure_net();
    PFLobby* l = new_lobby(member->id);
    uint32_t req = net_req(net);
    wbuf w; w_init(&w, M_L_JOIN);
    w_u32(&w, req); w_str(&w, member->id); w_str(&w, conn);
    w_cfg(&w, jc ? jc->memberPropertyCount : 0, jc ? jc->memberPropertyKeys : NULL, jc ? jc->memberPropertyValues : NULL);
    add_pending(req, P_JOIN, ctx, l, member->id);
    jlog("PFMultiplayerJoinLobby %s req=%u", conn, req);
    for (uint32_t i = 0; jc && i < jc->memberPropertyCount; i++) jlog("  member %s=%.200s", jc->memberPropertyKeys[i], jc->memberPropertyValues[i]);
    if (!net_send(net, &w)) { take_pending(req); return E_FAIL; }
    if (out) *out = l;
    return S_OK;
}

typedef struct { uint32_t maxMemberCount, ownerMigrationPolicy, accessPolicy, memberPropertyCount;
                 const char* const* memberPropertyKeys; const char* const* memberPropertyValues; } PFLobbyArrangedJoinConfiguration;
EXPORT HRESULT PFMultiplayerJoinArrangedLobby(void* h, const PFEntityKey* member, const char* arr, const PFLobbyArrangedJoinConfiguration* jc, void* ctx, PFLobby** out) {
    (void)h; ensure_net();
    PFLobby* l = new_lobby(member->id);
    uint32_t req = net_req(net);
    wbuf w; w_init(&w, M_L_JOIN_ARRANGED);
    w_u32(&w, req); w_str(&w, member->id); w_str(&w, arr);
    w_u32(&w, jc ? jc->maxMemberCount : 4); w_u32(&w, jc ? jc->accessPolicy : 0);
    w_cfg(&w, jc ? jc->memberPropertyCount : 0, jc ? jc->memberPropertyKeys : NULL, jc ? jc->memberPropertyValues : NULL);
    add_pending(req, P_ARRANGED, ctx, l, member->id);
    jlog("PFMultiplayerJoinArrangedLobby %s req=%u", arr, req);
    if (!net_send(net, &w)) { take_pending(req); return E_FAIL; }
    if (out) *out = l;
    return S_OK;
}

EXPORT HRESULT PFMultiplayerFindLobbies(void* h, const PFEntityKey* searcher, const PFLobbySearchConfiguration* sc, void* ctx) {
    (void)h; ensure_net();
    uint32_t req = net_req(net);
    wbuf w; w_init(&w, M_L_FIND);
    w_u32(&w, req); w_str(&w, searcher->id); w_str(&w, sc && sc->filterString ? sc->filterString : "");
    add_pending(req, P_FIND, ctx, NULL, searcher->id);
    jlog("PFMultiplayerFindLobbies filter=%s friends=%d req=%u", sc && sc->filterString ? sc->filterString : "-",
         sc && sc->friendsFilter ? sc->friendsFilter->includeSteamFriends : -1, req);
    if (!net_send(net, &w)) {
        // No broker: answer "nothing found" (an empty list rather than an error).
        take_pending(req);
        q_push(0xFFFE, (uint8_t*)&ctx, sizeof ctx);
    }
    return S_OK;
}

EXPORT HRESULT PFLobbyPostUpdate(PFLobby* l, const PFEntityKey* user, const PFLobbyDataUpdate* lu, const PFLobbyMemberDataUpdate* mu, void* ctx) {
    if (!l || !l->cur) return E_INVALIDARG;
    uint32_t req = net_req(net);
    wbuf w; w_init(&w, M_L_UPDATE);
    w_u32(&w, req); w_str(&w, l->cur->id); w_str(&w, user ? user->id : l->local);
    w_u8(&w, lu && lu->newOwner); w_str(&w, lu && lu->newOwner ? lu->newOwner->id : "");
    w_u8(&w, lu && lu->maxMemberCount); w_u32(&w, lu && lu->maxMemberCount ? *lu->maxMemberCount : 0);
    w_u8(&w, lu && lu->accessPolicy); w_u32(&w, lu && lu->accessPolicy ? *lu->accessPolicy : 0);
    w_u8(&w, lu && lu->membershipLock); w_u32(&w, lu && lu->membershipLock ? *lu->membershipLock : 0);
    w_upd(&w, lu ? lu->searchPropertyCount : 0, lu ? lu->searchPropertyKeys : NULL, lu ? lu->searchPropertyValues : NULL);
    w_upd(&w, lu ? lu->lobbyPropertyCount : 0, lu ? lu->lobbyPropertyKeys : NULL, lu ? lu->lobbyPropertyValues : NULL);
    w_upd(&w, mu ? mu->memberPropertyCount : 0, mu ? mu->memberPropertyKeys : NULL, mu ? mu->memberPropertyValues : NULL);
    if (lu) for (uint32_t i = 0; i < lu->lobbyPropertyCount; i++) jlog("  update lobby %s=%s", lu->lobbyPropertyKeys[i], lu->lobbyPropertyValues && lu->lobbyPropertyValues[i] ? lu->lobbyPropertyValues[i] : "(null)");
    if (lu) for (uint32_t i = 0; i < lu->searchPropertyCount; i++) jlog("  update search %s=%s", lu->searchPropertyKeys[i], lu->searchPropertyValues && lu->searchPropertyValues[i] ? lu->searchPropertyValues[i] : "(null)");
    if (mu) for (uint32_t i = 0; i < mu->memberPropertyCount; i++) jlog("  update member %s=%s", mu->memberPropertyKeys[i], mu->memberPropertyValues && mu->memberPropertyValues[i] ? mu->memberPropertyValues[i] : "(null)");
    add_pending(req, P_UPDATE, ctx, l, user ? user->id : l->local);
    return net_send(net, &w) ? S_OK : E_FAIL;
}

EXPORT HRESULT PFLobbyLeave(PFLobby* l, const PFEntityKey* user, void* ctx) {
    if (!l) return E_INVALIDARG;
    jlog("PFLobbyLeave %s", l->cur ? l->cur->id : "(pending)");
    uint32_t req = net_req(net);
    add_pending(req, P_LEAVE, ctx, l, user ? user->id : l->local);
    if (!l->cur) { q_push(0xFFFD, (uint8_t*)&req, sizeof req); return S_OK; }
    wbuf w; w_init(&w, M_L_LEAVE);
    w_u32(&w, req); w_str(&w, l->cur->id); w_str(&w, user ? user->id : l->local);
    if (!net_send(net, &w)) q_push(0xFFFD, (uint8_t*)&req, sizeof req);
    return S_OK;
}

EXPORT HRESULT PFLobbyForceRemoveMember(PFLobby* l, const PFEntityKey* target, bool prevent, void* ctx) {
    (void)prevent;
    if (!l || !l->cur) return E_INVALIDARG;
    uint32_t req = net_req(net);
    wbuf w; w_init(&w, M_L_KICK);
    w_u32(&w, req); w_str(&w, l->cur->id); w_str(&w, target->id);
    add_pending(req, P_KICK, ctx, l, target->id);
    return net_send(net, &w) ? S_OK : E_FAIL;
}

// ---- getters -------------------------------------------------------------------
#define NEED_SNAP(l) do { if (!(l) || (l)->magic != LOBBY_MAGIC || !(l)->cur) return E_INVALIDARG; } while (0)
EXPORT HRESULT PFLobbyGetLobbyId(PFLobby* l, const char** id) { NEED_SNAP(l); *id = l->cur->id; return S_OK; }
EXPORT HRESULT PFLobbyGetMaxMemberCount(PFLobby* l, uint32_t* n) { NEED_SNAP(l); *n = l->cur->max; return S_OK; }
EXPORT HRESULT PFLobbyGetOwner(PFLobby* l, const PFEntityKey** o) { NEED_SNAP(l); *o = l->cur->owner.id[0] ? &l->cur->owner : NULL; return S_OK; }
EXPORT HRESULT PFLobbyGetAccessPolicy(PFLobby* l, uint32_t* a) { NEED_SNAP(l); *a = l->cur->access; return S_OK; }
EXPORT HRESULT PFLobbyGetConnectionString(PFLobby* l, const char** s) { NEED_SNAP(l); *s = l->cur->conn; return S_OK; }
EXPORT HRESULT PFLobbyGetMembers(PFLobby* l, uint32_t* n, const PFEntityKey** m) { NEED_SNAP(l); *n = l->cur->nm; *m = l->cur->members; return S_OK; }
EXPORT HRESULT PFLobbyGetSearchProperty(PFLobby* l, const char* k, const char** v) { NEED_SNAP(l); *v = kvs_get(&l->cur->search, k); return S_OK; }
EXPORT HRESULT PFLobbyGetLobbyProperty(PFLobby* l, const char* k, const char** v) { NEED_SNAP(l); *v = kvs_get(&l->cur->props, k); return S_OK; }
EXPORT HRESULT PFLobbyGetMemberProperty(PFLobby* l, const PFEntityKey* m, const char* k, const char** v) {
    NEED_SNAP(l);
    int i = snap_member(l->cur, m->id);
    if (i < 0) return HR_NOT_FOUND;
    *v = kvs_get(&l->cur->mprops[i], k);
    return S_OK;
}
EXPORT HRESULT PFLobbyGetMemberConnectionStatus(PFLobby* l, const PFEntityKey* m, uint32_t* s) {
    NEED_SNAP(l);
    *s = snap_member(l->cur, m->id) >= 0 ? 1 : 0;
    return S_OK;
}

// ---- state changes ---------------------------------------------------------------
static void handle_result(rbuf* r) {
    uint32_t req = r_u32(r);
    HRESULT hr = (HRESULT)r_u32(r);
    uint8_t has = r_u8(r);
    pend* p = take_pending(req);
    if (!p) return;
    PFLobby* l = p->lobby;
    if (has && l) { set_snap(l, snap_read(r)); }
    switch (p->kind) {
    case P_CREATE: {
        SC_CreateAndJoin* s = b_alloc(&lb_batch, sizeof *s);
        s->type = CreateAndJoinLobbyCompleted; s->result = hr; s->asyncContext = p->ctx; s->lobby = l;
        emit(s);
        jlog("%sCreateAndJoinLobbyCompleted hr=%08lx id=%s", FAILED(hr) ? "PROBLEM: " : "", hr, l->cur ? l->cur->id : "-");
        if (SUCCEEDED(hr) && l->cur) { l->joined = true; emit_members_added(l); }
        else emit_gone(l, 2);
        break;
    }
    case P_ARRANGED:
    case P_JOIN: {
        SC_Join* s = b_alloc(&lb_batch, sizeof *s);
        s->type = p->kind == P_ARRANGED ? JoinArrangedLobbyCompleted : JoinLobbyCompleted; s->result = hr; s->newMember = b_key(&lb_batch, p->who); s->asyncContext = p->ctx; s->lobby = l;
        emit(s);
        jlog("%sJoinLobbyCompleted hr=%08lx id=%s", FAILED(hr) ? "PROBLEM: " : "", hr, l->cur ? l->cur->id : "-");
        if (SUCCEEDED(hr) && l->cur) { l->joined = true; emit_members_added(l); }
        else emit_gone(l, 2);
        break;
    }
    case P_UPDATE: {
        SC_PostUpdate* s = b_alloc(&lb_batch, sizeof *s);
        s->type = PostUpdateCompleted; s->result = hr; s->lobby = l; s->localUser = b_key(&lb_batch, p->who); s->asyncContext = p->ctx;
        emit(s);
        break;
    }
    case P_LEAVE: {
        SC_MemberRemoved* m = b_alloc(&lb_batch, sizeof *m);
        m->type = MemberRemoved; m->lobby = l; m->member = b_key(&lb_batch, p->who); m->reason = 0;   // LocalUserLeftLobby
        emit(m);
        SC_Leave* s = b_alloc(&lb_batch, sizeof *s);
        PFEntityKey* k = b_alloc(&lb_batch, sizeof *k); *k = b_key(&lb_batch, p->who);
        s->type = LeaveLobbyCompleted; s->lobby = l; s->localUser = k; s->asyncContext = p->ctx;
        emit(s);
        emit_gone(l, 0);                                                                  // NoLocalMembers
        break;
    }
    case P_KICK: {
        SC_ForceRemove* s = b_alloc(&lb_batch, sizeof *s);
        s->type = ForceRemoveMemberCompleted; s->result = hr; s->lobby = l; s->targetMember = b_key(&lb_batch, p->who); s->asyncContext = p->ctx;
        emit(s);
        break;
    }
    default: break;
    }
    free(p);
}

static void handle_found(rbuf* r) {
    uint32_t req = r_u32(r);
    pend* p = take_pending(req);
    uint32_t n = r_u32(r);
    if (n > 200) n = 0;
    PFLobbySearchResult* res = b_alloc(&lb_batch, sizeof *res * (n ? n : 1));
    for (uint32_t i = 0; i < n; i++) {
        PFLobbySearchResult* s = &res[i];
        char* t;
        t = r_str(r); s->lobbyId = b_str(&lb_batch, t); free(t);
        t = r_str(r); s->connectionString = b_str(&lb_batch, t); free(t);
        t = r_str(r); PFEntityKey* o = b_alloc(&lb_batch, sizeof *o); *o = b_key(&lb_batch, t); s->ownerEntity = o; free(t);
        s->maxMemberCount = r_u32(r); s->currentMemberCount = r_u32(r);
        kvs kv; kvs_read(r, &kv);
        s->searchPropertyCount = kv.n;
        const char** ks = b_alloc(&lb_batch, sizeof(char*) * (kv.n + 1)); const char** vs = b_alloc(&lb_batch, sizeof(char*) * (kv.n + 1));
        for (uint32_t j = 0; j < kv.n; j++) { ks[j] = b_str(&lb_batch, kv.k[j]); vs[j] = b_str(&lb_batch, kv.v[j]); }
        s->searchPropertyKeys = ks; s->searchPropertyValues = vs;
        kvs_free(&kv);
        uint32_t nf = r_u32(r);
        if (nf > 256) nf = 0;
        PFEntityKey* fr = b_alloc(&lb_batch, sizeof *fr * (nf + 1));
        for (uint32_t j = 0; j < nf; j++) { t = r_str(r); fr[j] = b_key(&lb_batch, t); free(t); }
        s->friendCount = nf; s->friends = fr;
        s->membershipLock = r_u32(r);
        jlog("  found %s owner=%s %u/%u", s->lobbyId, s->ownerEntity->id, s->currentMemberCount, s->maxMemberCount);
    }
    SC_Find* f = b_alloc(&lb_batch, sizeof *f);
    f->type = FindLobbiesCompleted; f->result = S_OK;
    f->searchingEntity = b_key(&lb_batch, p ? p->who : "");
    f->asyncContext = p ? p->ctx : NULL;
    f->searchResultCount = n; f->searchResults = res;
    emit(f);
    jlog("FindLobbiesCompleted n=%u", n);
    free(p);
}

static void handle_event(rbuf* r) {
    r_u32(r);
    uint8_t kind = r_u8(r);
    char* subject = r_str(r);
    uint32_t reason = r_u32(r);
    snap* s = snap_read(r);
    PFLobby* l = lobby_by_id(s->id);
    if (!l) { jlog("event for unknown lobby %s", s->id); snap_free(s); free(subject); return; }
    uint8_t chg[4]; for (int i = 0; i < 4; i++) chg[i] = r_u8(r);
    set_snap(l, s);
    if (kind == 1) {
        SC_MemberAdded* m = b_alloc(&lb_batch, sizeof *m);
        m->type = MemberAdded; m->lobby = l; m->member = b_key(&lb_batch, subject);
        emit(m);
        jlog("MemberAdded %s", subject);
    } else if (kind == 2) {
        SC_MemberRemoved* m = b_alloc(&lb_batch, sizeof *m);
        bool me = !strcmp(subject, l->local);
        m->type = MemberRemoved; m->lobby = l; m->member = b_key(&lb_batch, subject);
        m->reason = me ? 1 : 2;                       // LocalUserForciblyRemoved / RemoteUserLeftLobby
        emit(m);
        jlog("MemberRemoved %s%s", subject, me ? " (us)" : "");
        if (me) emit_gone(l, 0);
        (void)reason;
    } else if (kind == 3) {
        SC_Updated* u = b_alloc(&lb_batch, sizeof *u);
        u->type = Updated; u->lobby = l;
        u->ownerUpdated = chg[0]; u->maxMembersUpdated = chg[1]; u->accessPolicyUpdated = chg[2]; u->membershipLockUpdated = chg[3];
        uint32_t n = r_u32(r); if (n > 256) n = 0;
        const char** sk = b_alloc(&lb_batch, sizeof(char*) * (n + 1));
        for (uint32_t i = 0; i < n; i++) { char* t = r_str(r); sk[i] = b_str(&lb_batch, t); free(t); }
        u->updatedSearchPropertyCount = n; u->updatedSearchPropertyKeys = sk;
        n = r_u32(r); if (n > 256) n = 0;
        const char** lk = b_alloc(&lb_batch, sizeof(char*) * (n + 1));
        for (uint32_t i = 0; i < n; i++) { char* t = r_str(r); lk[i] = b_str(&lb_batch, t); free(t); }
        u->updatedLobbyPropertyCount = n; u->updatedLobbyPropertyKeys = lk;
        n = r_u32(r); if (n > 256) n = 0;
        PFLobbyMemberUpdateSummary* mu = b_alloc(&lb_batch, sizeof *mu * (n + 1));
        for (uint32_t i = 0; i < n; i++) {
            char* t = r_str(r); mu[i].member = b_key(&lb_batch, t); free(t);
            uint32_t k = r_u32(r); if (k > 256) k = 0;
            const char** mk = b_alloc(&lb_batch, sizeof(char*) * (k + 1));
            for (uint32_t j = 0; j < k; j++) { t = r_str(r); mk[j] = b_str(&lb_batch, t); free(t); }
            mu[i].updatedMemberPropertyCount = k; mu[i].updatedMemberPropertyKeys = mk;
        }
        u->memberUpdateCount = n; u->memberUpdates = mu;
        emit(u);
    }
    free(subject);
}

EXPORT HRESULT PFMultiplayerStartProcessingLobbyStateChanges(void* h, uint32_t* n, const void* const** c) {
    (void)h;
    ensure_net();
    lb_n = 0;
    EnterCriticalSection(&q_cs);
    qitem* q = q_head; q_head = q_tail = NULL;
    LeaveCriticalSection(&q_cs);
    while (q) {
        rbuf r = {q->body, q->n, 0, false};
        switch (q->type) {
        case M_L_RESULT: handle_result(&r); break;
        case M_L_FOUND: handle_found(&r); break;
        case M_L_EVENT: handle_event(&r); break;
        case 0:                                        // broker connection lost
            for (uint32_t i = 0; i < nlobbies; i++) if (lobbies[i]->joined) emit_gone(lobbies[i], 2);
            break;
        case 0xFFFE: {                                 // find without a broker
            SC_Find* f = b_alloc(&lb_batch, sizeof *f);
            f->type = FindLobbiesCompleted; f->result = S_OK; f->searchingEntity = b_key(&lb_batch, "");
            memcpy(&f->asyncContext, q->body, sizeof(void*));
            f->searchResults = b_alloc(&lb_batch, sizeof(PFLobbySearchResult));
            emit(f);
            break;
        }
        case 0xFFFD: {                                 // leave without a broker
            uint32_t req; memcpy(&req, q->body, 4);
            uint8_t fake[16] = {0}; memcpy(fake, &req, 4);
            rbuf rr = {fake, sizeof fake, 0, false};
            handle_result(&rr);
            break;
        }
        }
        qitem* nx = q->next; free(q->body); free(q); q = nx;
    }
    *n = lb_n;
    *c = (const void* const*)(lb_n ? lb_list : NULL);
    if (!lb_n) { static const void* none[1]; *c = none; }
    return S_OK;
}
EXPORT HRESULT PFMultiplayerFinishProcessingLobbyStateChanges(void* h, uint32_t n, const void* const* c) {
    (void)h; (void)n; (void)c;
    b_free(&lb_batch);
    lb_n = 0;
    return S_OK;
}

// ---- matchmaking (the broker matches players at the same place) ---------------
typedef struct { PFEntityKey entityKey; const char* teamId; const char* attributes; } PFMatchmakingMatchMember;
typedef struct { const char* matchId; const PFMatchmakingMatchMember* members; uint32_t memberCount; const char* const* regionPreferences;
                 uint32_t regionPreferenceCount; const char* lobbyArrangementString; const void* serverDetails; } PFMatchmakingMatchDetails;
typedef struct PFMatchmakingTicket {
    uint32_t magic, status; void* ctx; char id[40];
    bool done;
    PFMatchmakingMatchDetails match; batch mem;          // when matched
} PFMatchmakingTicket;
typedef struct { uint32_t type; PFMatchmakingTicket* ticket; } SC_TicketStatus;
typedef struct { uint32_t type; HRESULT result; PFMatchmakingTicket* ticket; void* asyncContext; } SC_TicketDone;
static PFMatchmakingTicket* tk_all[256]; static uint32_t tk_n;
static const void** mm_list; static uint32_t mm_n, mm_cap;
static void mq_push(uint16_t type, const uint8_t* body, size_t n) {
    qitem* q = calloc(1, sizeof *q);
    q->type = type; q->n = n;
    if (n) { q->body = malloc(n); memcpy(q->body, body, n); }
    EnterCriticalSection(&mq_cs);
    if (mq_tail) mq_tail->next = q; else mq_head = q;
    mq_tail = q;
    LeaveCriticalSection(&mq_cs);
}
static void mm_emit(const void* sc) {
    if (mm_n == mm_cap) { mm_cap = mm_cap ? mm_cap * 2 : 32; mm_list = realloc(mm_list, mm_cap * sizeof(void*)); }
    mm_list[mm_n++] = sc;
}
static PFMatchmakingTicket* tk_find(const char* id) {
    for (uint32_t i = 0; i < tk_n; i++) if (tk_all[i] && !strcmp(tk_all[i]->id, id)) return tk_all[i];
    return NULL;
}
static void tk_set(PFMatchmakingTicket* t, uint32_t status, HRESULT done_hr) {
    t->status = status;
    SC_TicketStatus* s = b_alloc(&mm_batch, sizeof *s); s->type = 0; s->ticket = t; mm_emit(s);
    if (status >= 4 && !t->done) {
        t->done = true;
        SC_TicketDone* d = b_alloc(&mm_batch, sizeof *d); d->type = 1; d->result = done_hr; d->ticket = t; d->asyncContext = t->ctx; mm_emit(d);
    }
}
#define TICKET_MAGIC 0x54494B54u
static PFMatchmakingTicket* new_ticket(void* ctx) {
    PFMatchmakingTicket* t = calloc(1, sizeof *t);
    t->magic = TICKET_MAGIC; t->status = 0; t->ctx = ctx;              // Creating
    char tt[17]; j_title_id(j_steamid(), tt);
    static uint32_t k;
    snprintf(t->id, sizeof t->id, "%s-%u-%lu", tt, ++k, GetTickCount());
    if (tk_n < 256) tk_all[tk_n++] = t;
    else { tk_all[k % 256] = t; }
    return t;
}
typedef struct { uint32_t timeoutInSeconds; const char* queueName; uint32_t membersToMatchWithCount; const PFEntityKey* membersToMatchWith; } PFMatchmakingTicketConfiguration;
EXPORT HRESULT PFMultiplayerCreateMatchmakingTicket(void* h, uint32_t n, const PFEntityKey* users, const char* const* attrs, const PFMatchmakingTicketConfiguration* cfg, void* ctx, PFMatchmakingTicket** out) {
    (void)h; ensure_net();
    PFMatchmakingTicket* t = new_ticket(ctx);
    static int logged;
    if (logged++ < 4) {
        jlog("PFMultiplayerCreateMatchmakingTicket users=%u queue=%s timeout=%u members=%u", n, cfg->queueName, cfg->timeoutInSeconds, cfg->membersToMatchWithCount);
        for (uint32_t i = 0; i < n; i++) jlog("  user %s attrs=%.300s", users[i].id, attrs && attrs[i] ? attrs[i] : "-");
    }
    wbuf w; w_init(&w, M_MM_CREATE);
    w_u32(&w, net_req(net)); w_str(&w, t->id); w_str(&w, cfg->queueName); w_u32(&w, cfg->timeoutInSeconds);
    w_u32(&w, n);
    for (uint32_t i = 0; i < n; i++) { w_str(&w, users[i].id); w_str(&w, attrs && attrs[i] ? attrs[i] : ""); }
    if (!net_send(net, &w)) { uint8_t f[1] = {0}; (void)f; t->status = 6; mq_push(0xFFF0, (uint8_t*)&t, sizeof t); }
    *out = t;
    return S_OK;
}
EXPORT HRESULT PFMultiplayerJoinMatchmakingTicketFromId(void* h, uint32_t n, const PFEntityKey* users, const char* const* attrs, const char* id, const char* q, void* ctx, PFMatchmakingTicket** out) {
    (void)h; (void)n; (void)users; (void)attrs; (void)q;
    jlog("PROBLEM: PFMultiplayerJoinMatchmakingTicketFromId %s: not supported (fails)", id ? id : "-");
    PFMatchmakingTicket* t = new_ticket(ctx);
    t->status = 6;
    mq_push(0xFFF0, (uint8_t*)&t, sizeof t);
    *out = t;
    return S_OK;
}
EXPORT HRESULT PFMultiplayerDestroyMatchmakingTicket(void* h, PFMatchmakingTicket* t) {
    (void)h;
    if (t && t->magic == TICKET_MAGIC && t->status < 4) {
        wbuf w; w_init(&w, M_MM_CANCEL); w_u32(&w, 0); w_str(&w, t->id); net_send(net, &w);
    }
    return S_OK;                       // kept (tiny), so late frames never touch freed memory
}
EXPORT HRESULT PFMatchmakingTicketCancel(PFMatchmakingTicket* t) {
    if (!t || t->magic != TICKET_MAGIC) return E_INVALIDARG;
    wbuf w; w_init(&w, M_MM_CANCEL); w_u32(&w, 0); w_str(&w, t->id);
    if (!net_send(net, &w)) { t->status = 5; mq_push(0xFFF0, (uint8_t*)&t, sizeof t); }
    return S_OK;
}
EXPORT HRESULT PFMatchmakingTicketGetStatus(PFMatchmakingTicket* t, uint32_t* s) { *s = t ? t->status : 6; return S_OK; }
EXPORT HRESULT PFMatchmakingTicketGetTicketId(PFMatchmakingTicket* t, const char** id) { *id = t ? t->id : ""; return S_OK; }
EXPORT HRESULT PFMatchmakingTicketGetMatch(PFMatchmakingTicket* t, const PFMatchmakingMatchDetails** m) {
    if (!t || t->status != 4) { *m = NULL; return E_FAIL; }
    *m = &t->match;
    return S_OK;
}

static void mm_status_frame(rbuf* r) {
    r_u32(r);
    char* id = r_str(r);
    uint32_t st = r_u32(r);
    PFMatchmakingTicket* t = tk_find(id);
    free(id);
    if (!t || t->done) return;
    if (st == 4) {
        char* mid = r_str(r); char* arr = r_str(r);
        uint32_t n = r_u32(r); if (n > 32) n = 0;
        PFMatchmakingMatchMember* mem = b_alloc(&t->mem, sizeof *mem * (n + 1));
        for (uint32_t i = 0; i < n; i++) {
            char* e = r_str(r); char* a = r_str(r);
            mem[i].entityKey = b_key(&t->mem, e); mem[i].teamId = b_str(&t->mem, ""); mem[i].attributes = b_str(&t->mem, a);
            free(e); free(a);
        }
        static const char* regions[1] = {"janus"};
        t->match.matchId = b_str(&t->mem, mid); t->match.members = mem; t->match.memberCount = n;
        t->match.regionPreferences = regions; t->match.regionPreferenceCount = 1;
        t->match.lobbyArrangementString = b_str(&t->mem, arr); t->match.serverDetails = NULL;
        jlog("ticket %s matched: %s with %u members", t->id, arr, n);
        free(mid); free(arr);
        tk_set(t, 4, S_OK);
    } else if (st == 5) tk_set(t, 5, (HRESULT)0x80004004);           // E_ABORT
    else if (st == 6) tk_set(t, 6, (HRESULT)0x800705B4);             // ERROR_TIMEOUT
    else if (st == 3 && t->status != 3) tk_set(t, 3, S_OK);
}

EXPORT HRESULT PFMultiplayerStartProcessingMatchmakingStateChanges(void* h, uint32_t* n, const void* const** c) {
    (void)h; ensure_net();
    mm_n = 0;
    EnterCriticalSection(&mq_cs);
    qitem* q = mq_head; mq_head = mq_tail = NULL;
    LeaveCriticalSection(&mq_cs);
    while (q) {
        rbuf r = {q->body, q->n, 0, false};
        if (q->type == M_MM_STATUS) mm_status_frame(&r);
        else if (q->type == 0xFFF0) { PFMatchmakingTicket* t; memcpy(&t, q->body, sizeof t); uint32_t st = t->status; t->status = 0; tk_set(t, st, st == 5 ? (HRESULT)0x80004004 : E_FAIL); }
        qitem* nx = q->next; free(q->body); free(q); q = nx;
    }
    static const void* none[1];
    *n = mm_n; *c = mm_n ? mm_list : none;
    return S_OK;
}
EXPORT HRESULT PFMultiplayerFinishProcessingMatchmakingStateChanges(void* h, uint32_t n, const void* const* c) { (void)h; (void)n; (void)c; b_free(&mm_batch); mm_n = 0; return S_OK; }
