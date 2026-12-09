// PlayFabCore.Win32.dll stand-in: login (always succeeds, as this instance's
// emulated Steam account), entity keys and tokens. No network.
#include "common.h"

typedef struct PFServiceConfig { uint32_t magic; char title[32]; } PFServiceConfig;
typedef PFServiceConfig* PFServiceConfigHandle;

typedef struct {
    bool gatherDeviceInfo, gatherFocusInfo, needsAttribution;
} PFAuthenticationUserSettings;
typedef struct PFAuthenticationLoginResult {
    const void* infoResultPayload;
    const time_t* lastLoginTime;
    bool newlyCreated;
    const char* playFabId;
    const PFAuthenticationUserSettings* settingsForUser;
    const void* treatmentAssignment;
} PFAuthenticationLoginResult;
typedef struct PFAuthenticationLoginWithSteamRequest {
    bool createAccount;
    const PFStringDictionaryEntry* customTags;
    uint32_t customTagsCount;
    const void* infoRequestParameters;
    const char* playerSecret;
    const char* steamTicket;
    const bool* ticketIsServiceSpecific;
} PFAuthenticationLoginWithSteamRequest;

EXPORT HRESULT PFServiceConfigCreateHandle(const char* endpoint, const char* titleId, PFServiceConfigHandle* h) {
    jlog("PFServiceConfigCreateHandle %s %s", endpoint ? endpoint : "-", titleId ? titleId : "-");
    PFServiceConfig* c = calloc(1, sizeof *c);
    c->magic = 1;
    snprintf(c->title, sizeof c->title, "%s", titleId ? titleId : "");
    *h = c;
    return S_OK;
}
EXPORT void PFServiceConfigCloseHandle(PFServiceConfigHandle h) { free(h); }

static PFEntity* new_entity(void) {
    PFEntity* e = calloc(1, sizeof *e);
    e->magic = J_ENTITY_MAGIC;
    e->steamid = j_steamid();
    j_master_id(e->steamid, e->master);
    j_title_id(e->steamid, e->title);
    snprintf(e->token, sizeof e->token, "janus.%s", e->title);
    e->expires = time(NULL) + 24 * 3600;
    return e;
}

// ---- login -----------------------------------------------------------------
static void build_login(arena* a, void* arg) {
    (void)arg;
    char master[17]; j_master_id(j_steamid(), master);
    PFAuthenticationLoginResult* r = aput(a, sizeof *r);
    time_t* t = aput(a, sizeof *t);
    PFAuthenticationUserSettings* s = aput(a, sizeof *s);
    const char* id = astr(a, master);
    if (!r) return;
    *t = time(NULL);
    r->lastLoginTime = t;
    r->newlyCreated = false;
    r->playFabId = id;
    r->settingsForUser = s;
}
EXPORT HRESULT PFAuthenticationLoginWithSteamAsync(PFServiceConfigHandle cfg, const PFAuthenticationLoginWithSteamRequest* req, XAsyncBlock* async) {
    (void)cfg; (void)req;
    jlog("PFAuthenticationLoginWithSteamAsync steamid=%llu (%s)", (unsigned long long)j_steamid(), j_persona());
    return j_async(async, (void*)PFAuthenticationLoginWithSteamAsync, S_OK, build_login, NULL);
}
EXPORT HRESULT PFAuthenticationLoginWithSteamGetResultSize(XAsyncBlock* async, size_t* size) { return j_result_size(async, size); }
EXPORT HRESULT PFAuthenticationLoginWithSteamGetResult(XAsyncBlock* async, PFEntityHandle* entity, size_t size, void* buf,
                                                      const PFAuthenticationLoginResult** result, size_t* used) {
    void* r = NULL;
    HRESULT hr = j_result(async, (void*)PFAuthenticationLoginWithSteamAsync, size, buf, &r, used);
    if (result) *result = r;
    if (SUCCEEDED(hr) && entity) *entity = new_entity();
    jlog("PFAuthenticationLoginWithSteamGetResult hr=%08lx", hr);
    return hr;
}

// ---- entity ----------------------------------------------------------------
EXPORT void PFEntityCloseHandle(PFEntityHandle e) { if (e && e->magic == J_ENTITY_MAGIC) { e->magic = 0; free(e); } }

EXPORT HRESULT PFEntityGetEntityKeySize(PFEntityHandle e, size_t* size) {
    (void)e;
    *size = sizeof(PFEntityKey) + 17 + 32 + 16;
    return S_OK;
}
EXPORT HRESULT PFEntityGetEntityKey(PFEntityHandle e, size_t size, void* buf, const PFEntityKey** key, size_t* used) {
    arena a = {buf, 0, size};
    PFEntityKey* k = aput(&a, sizeof *k);
    if (!k) return E_NOT_SUFFICIENT_BUFFER;
    k->id = astr(&a, e->title);
    k->type = astr(&a, "title_player_account");
    *key = k;
    if (used) *used = a.off;
    return S_OK;
}

typedef void CALLBACK PFEntityTokenRefreshedEventHandler(void* ctx, const PFEntityKey* key, const PFEntityToken* token);
EXPORT HRESULT PFEntityRegisterTokenRefreshedEventHandler(XTaskQueueHandle q, void* ctx, PFEntityTokenRefreshedEventHandler* h, uint64_t* token) {
    (void)q; (void)ctx; (void)h;
    static uint64_t next = 1;
    *token = next++;
    return S_OK;   // tokens never expire here
}
EXPORT void PFEntityUnregisterTokenRefreshedEventHandler(uint64_t token) { (void)token; }

static void build_token(arena* a, void* arg) {
    PFEntity* e = arg;
    PFEntityToken* t = aput(a, sizeof *t);
    time_t* x = aput(a, sizeof *x);
    const char* s = astr(a, e->token);
    if (!t) return;
    *x = e->expires;
    t->token = s;
    t->expiration = x;
}
EXPORT HRESULT PFEntityGetEntityTokenAsync(PFEntityHandle e, XAsyncBlock* async) {
    PFEntity* copy = malloc(sizeof *copy);
    *copy = *e;
    return j_async(async, (void*)PFEntityGetEntityTokenAsync, S_OK, build_token, copy);
}
EXPORT HRESULT PFEntityGetEntityTokenResultSize(XAsyncBlock* async, size_t* size) { return j_result_size(async, size); }
EXPORT HRESULT PFEntityGetEntityTokenResult(XAsyncBlock* async, size_t size, void* buf, const PFEntityToken** token, size_t* used) {
    return j_result(async, (void*)PFEntityGetEntityTokenAsync, size, buf, (void**)token, used);
}
