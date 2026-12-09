// PlayFabServices.Win32.dll stand-in: profiles, friends, user data and id
// lookups, all answered locally (ids are derived from the emulated Steam ids,
// see common.c; display names come from the lobby service when known).
#include "common.h"
#include "names.h"

EXPORT HRESULT PFServicesInitialize(XTaskQueueHandle reserved) { (void)reserved; jlog("PFServicesInitialize"); return S_OK; }
EXPORT HRESULT PFServicesUninitializeAsync(XAsyncBlock* async) { return j_async(async, (void*)PFServicesUninitializeAsync, S_OK, NULL, NULL); }

// ---- strings lists passed to builders --------------------------------------
typedef struct { uint32_t n; char s[64][40]; } idlist;
static idlist* ids_from(const char* const* v, uint32_t n) {
    idlist* l = calloc(1, sizeof *l);
    for (uint32_t i = 0; i < n && l->n < 64; i++)
        if (v[i]) snprintf(l->s[l->n++], 40, "%s", v[i]);
    return l;
}

// ---- profiles --------------------------------------------------------------
typedef struct {
    const char* avatarUrl; time_t created; const char* displayName; const PFEntityKey* entity;
    const char* entityChain; const char* const* experimentVariants; uint32_t experimentVariantsCount;
    const void* files; uint32_t filesCount; const char* language; const void* lineage;
    const void* objects; uint32_t objectsCount; const void* const* permissions; uint32_t permissionsCount;
    const void* statistics; uint32_t statisticsCount; int32_t versionNumber;
} PFProfilesEntityProfileBody;
typedef struct { const PFProfilesEntityProfileBody* const* profiles; uint32_t profilesCount; } PFProfilesGetEntityProfilesResponse;
typedef struct {
    const PFStringDictionaryEntry* customTags; uint32_t customTagsCount; const bool* dataAsObject;
    const PFEntityKey* const* entities; uint32_t entitiesCount;
} PFProfilesGetEntityProfilesRequest;

static void build_profiles(arena* a, void* arg) {
    idlist* l = arg;
    PFProfilesGetEntityProfilesResponse* r = aput(a, sizeof *r);
    const PFProfilesEntityProfileBody** v = aput(a, sizeof(void*) * (l->n ? l->n : 1));
    if (!r) return;
    r->profiles = v; r->profilesCount = l->n;
    for (uint32_t i = 0; i < l->n; i++) {
        PFProfilesEntityProfileBody* b = aput(a, sizeof *b);
        PFEntityKey* k = aput(a, sizeof *k);
        char name[64];
        j_name_of_title(l->s[i], name, sizeof name);
        k->id = astr(a, l->s[i]);
        k->type = astr(a, "title_player_account");
        b->entity = k;
        b->displayName = astr(a, name);
        b->created = 1600000000;
        b->language = astr(a, "en");
        v[i] = b;
    }
}
EXPORT HRESULT PFProfilesGetProfilesAsync(PFEntityHandle e, const PFProfilesGetEntityProfilesRequest* req, XAsyncBlock* async) {
    (void)e;
    idlist* l = calloc(1, sizeof *l);
    for (uint32_t i = 0; i < req->entitiesCount && l->n < 64; i++)
        if (req->entities[i] && req->entities[i]->id) snprintf(l->s[l->n++], 40, "%s", req->entities[i]->id);
    jlog("PFProfilesGetProfilesAsync n=%u first=%s", l->n, l->n ? l->s[0] : "-");
    return j_async(async, (void*)PFProfilesGetProfilesAsync, S_OK, build_profiles, l);
}
EXPORT HRESULT PFProfilesGetProfilesGetResultSize(XAsyncBlock* async, size_t* size) { return j_result_size(async, size); }
EXPORT HRESULT PFProfilesGetProfilesGetResult(XAsyncBlock* async, size_t size, void* buf, PFProfilesGetEntityProfilesResponse** r, size_t* used) {
    return j_result(async, (void*)PFProfilesGetProfilesAsync, size, buf, (void**)r, used);
}

// master player account id -> title player entity
typedef struct { const PFStringDictionaryEntry* customTags; uint32_t customTagsCount; const char* const* masterPlayerAccountIds; uint32_t masterPlayerAccountIdsCount; const char* titleId; } PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsRequest;
typedef struct { const char* key; const PFEntityKey* value; } PFEntityKeyDictionaryEntry;
typedef struct { const char* titleId; const PFEntityKeyDictionaryEntry* titlePlayerAccounts; uint32_t titlePlayerAccountsCount; } PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsResponse;
static void build_titleplayers(arena* a, void* arg) {
    idlist* l = arg;
    PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsResponse* r = aput(a, sizeof *r);
    PFEntityKeyDictionaryEntry* v = aput(a, sizeof *v * (l->n ? l->n : 1));
    if (!r) return;
    r->titleId = astr(a, "A247C");
    r->titlePlayerAccounts = v;
    uint32_t n = 0;
    for (uint32_t i = 0; i < l->n; i++) {
        uint64_t s = j_steam_from_master(l->s[i]);
        if (!s) continue;
        char t[17]; j_title_id(s, t);
        PFEntityKey* k = aput(a, sizeof *k);
        k->id = astr(a, t); k->type = astr(a, "title_player_account");
        v[n].key = astr(a, l->s[i]); v[n].value = k; n++;
    }
    r->titlePlayerAccountsCount = n;
}
EXPORT HRESULT PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsAsync(PFEntityHandle e, const PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsRequest* req, XAsyncBlock* async) {
    (void)e;
    idlist* l = ids_from(req->masterPlayerAccountIds, req->masterPlayerAccountIdsCount);
    jlog("PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsAsync n=%u", l->n);
    return j_async(async, (void*)PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsAsync, S_OK, build_titleplayers, l);
}
EXPORT HRESULT PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsGetResultSize(XAsyncBlock* async, size_t* size) { return j_result_size(async, size); }
EXPORT HRESULT PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsGetResult(XAsyncBlock* async, size_t size, void* buf, void** r, size_t* used) {
    return j_result(async, (void*)PFProfilesGetTitlePlayersFromMasterPlayerAccountIdsAsync, size, buf, r, used);
}

// ---- Steam ids -> PlayFab ids ----------------------------------------------
typedef struct { const char* const* steamStringIDs; uint32_t steamStringIDsCount; } PFAccountManagementGetPlayFabIDsFromSteamIDsRequest;
typedef struct { const char* playFabId; const char* steamStringId; } PFAccountManagementSteamPlayFabIdPair;
typedef struct { const PFAccountManagementSteamPlayFabIdPair* const* data; uint32_t dataCount; } PFAccountManagementGetPlayFabIDsFromSteamIDsResult;
static void build_steamids(arena* a, void* arg) {
    idlist* l = arg;
    PFAccountManagementGetPlayFabIDsFromSteamIDsResult* r = aput(a, sizeof *r);
    const PFAccountManagementSteamPlayFabIdPair** v = aput(a, sizeof(void*) * (l->n ? l->n : 1));
    if (!r) return;
    r->data = v; r->dataCount = l->n;
    for (uint32_t i = 0; i < l->n; i++) {
        PFAccountManagementSteamPlayFabIdPair* p = aput(a, sizeof *p);
        char m[17]; j_master_id(strtoull(l->s[i], NULL, 10), m);
        p->steamStringId = astr(a, l->s[i]);
        p->playFabId = astr(a, m);
        v[i] = p;
    }
}
EXPORT HRESULT PFAccountManagementClientGetPlayFabIDsFromSteamIDsAsync(PFEntityHandle e, const PFAccountManagementGetPlayFabIDsFromSteamIDsRequest* req, XAsyncBlock* async) {
    (void)e;
    idlist* l = ids_from(req->steamStringIDs, req->steamStringIDsCount);
    jlog("PFAccountManagementClientGetPlayFabIDsFromSteamIDsAsync n=%u first=%s", l->n, l->n ? l->s[0] : "-");
    return j_async(async, (void*)PFAccountManagementClientGetPlayFabIDsFromSteamIDsAsync, S_OK, build_steamids, l);
}
EXPORT HRESULT PFAccountManagementClientGetPlayFabIDsFromSteamIDsGetResultSize(XAsyncBlock* async, size_t* size) { return j_result_size(async, size); }
EXPORT HRESULT PFAccountManagementClientGetPlayFabIDsFromSteamIDsGetResult(XAsyncBlock* async, size_t size, void* buf, void** r, size_t* used) {
    return j_result(async, (void*)PFAccountManagementClientGetPlayFabIDsFromSteamIDsAsync, size, buf, r, used);
}

// ---- display name ----------------------------------------------------------
typedef struct { const PFStringDictionaryEntry* customTags; uint32_t customTagsCount; const char* displayName; } PFAccountManagementUpdateUserTitleDisplayNameRequest;
typedef struct { const char* displayName; } PFAccountManagementUpdateUserTitleDisplayNameResult;
static void build_name(arena* a, void* arg) {
    PFAccountManagementUpdateUserTitleDisplayNameResult* r = aput(a, sizeof *r);
    const char* s = astr(a, arg);
    if (r) r->displayName = s;
}
EXPORT HRESULT PFAccountManagementClientUpdateUserTitleDisplayNameAsync(PFEntityHandle e, const PFAccountManagementUpdateUserTitleDisplayNameRequest* req, XAsyncBlock* async) {
    (void)e;
    jlog("UpdateUserTitleDisplayName %s", req->displayName ? req->displayName : "-");
    return j_async(async, (void*)PFAccountManagementClientUpdateUserTitleDisplayNameAsync, S_OK, build_name, _strdup(req->displayName ? req->displayName : ""));
}
EXPORT HRESULT PFAccountManagementClientUpdateUserTitleDisplayNameGetResultSize(XAsyncBlock* async, size_t* size) { return j_result_size(async, size); }
EXPORT HRESULT PFAccountManagementClientUpdateUserTitleDisplayNameGetResult(XAsyncBlock* async, size_t size, void* buf, void** r, size_t* used) {
    return j_result(async, (void*)PFAccountManagementClientUpdateUserTitleDisplayNameAsync, size, buf, r, used);
}

// ---- friends (PlayFab friends: none; Steam friends come through Steam) ----
typedef struct { const void* const* friends; uint32_t friendsCount; } PFFriendsGetFriendsListResult;
static void build_nofriends(arena* a, void* arg) { (void)arg; aput(a, sizeof(PFFriendsGetFriendsListResult)); }
EXPORT HRESULT PFFriendsClientGetFriendsListAsync(PFEntityHandle e, const void* req, XAsyncBlock* async) {
    (void)e; (void)req;
    jlog("PFFriendsClientGetFriendsListAsync");
    return j_async(async, (void*)PFFriendsClientGetFriendsListAsync, S_OK, build_nofriends, NULL);
}
EXPORT HRESULT PFFriendsClientGetFriendsListGetResultSize(XAsyncBlock* async, size_t* size) { return j_result_size(async, size); }
EXPORT HRESULT PFFriendsClientGetFriendsListGetResult(XAsyncBlock* async, size_t size, void* buf, void** r, size_t* used) {
    return j_result(async, (void*)PFFriendsClientGetFriendsListAsync, size, buf, r, used);
}
typedef struct { bool created; } PFFriendsAddFriendResult;
static void build_added(arena* a, void* arg) { (void)arg; PFFriendsAddFriendResult* r = aput(a, sizeof *r); if (r) r->created = true; }
EXPORT HRESULT PFFriendsClientAddFriendAsync(PFEntityHandle e, const void* req, XAsyncBlock* async) {
    (void)e; (void)req; jlog("PFFriendsClientAddFriendAsync");
    return j_async(async, (void*)PFFriendsClientAddFriendAsync, S_OK, build_added, NULL);
}
EXPORT HRESULT PFFriendsClientAddFriendGetResult(XAsyncBlock* async, PFFriendsAddFriendResult* r) {
    return j_result(async, (void*)PFFriendsClientAddFriendAsync, sizeof *r, r, NULL, NULL);
}
EXPORT HRESULT PFFriendsClientRemoveFriendAsync(PFEntityHandle e, const void* req, XAsyncBlock* async) {
    (void)e; (void)req; jlog("PFFriendsClientRemoveFriendAsync");
    return j_async(async, (void*)PFFriendsClientRemoveFriendAsync, S_OK, NULL, NULL);
}

// ---- user data (kept in a file next to the saves of this profile) ---------
// One "key\tvalue\n" line each; values never contain tabs/newlines here
// (escaped as \t \n \\).
#define MAXKV 128
typedef struct { char* k; char* v; } kv;
static kv data[MAXKV]; static uint32_t ndata, data_version = 1;
static CRITICAL_SECTION data_cs; static INIT_ONCE data_once = INIT_ONCE_STATIC_INIT;
static void data_path(char* out, size_t n) {
    char dir[MAX_PATH];
    DWORD k = GetEnvironmentVariableA("APPDATA", dir, sizeof dir);
    if (!k || k >= sizeof dir) snprintf(dir, sizeof dir, ".");
    snprintf(out, n, "%s\\HelloGames\\NMS\\janus_userdata.txt", dir);
}
static char* unesc(const char* s) {
    char* o = malloc(strlen(s) + 1), *p = o;
    for (; *s; s++) {
        if (*s == '\\' && s[1]) { s++; *p++ = *s == 't' ? '\t' : *s == 'n' ? '\n' : *s; }
        else *p++ = *s;
    }
    *p = 0; return o;
}
static void esc(FILE* f, const char* s) {
    for (; *s; s++) {
        if (*s == '\t') fputs("\\t", f); else if (*s == '\n') fputs("\\n", f);
        else if (*s == '\\') fputs("\\\\", f); else fputc(*s, f);
    }
}
static BOOL CALLBACK data_load(PINIT_ONCE o, PVOID p, PVOID* c) {
    (void)o; (void)p; (void)c;
    InitializeCriticalSection(&data_cs);
    char path[MAX_PATH]; data_path(path, sizeof path);
    FILE* f = fopen(path, "rb");
    if (!f) return TRUE;
    static char line[65536];
    while (fgets(line, sizeof line, f) && ndata < MAXKV) {
        line[strcspn(line, "\r\n")] = 0;
        char* tab = strchr(line, '\t');
        if (!tab) continue;
        *tab = 0;
        data[ndata].k = unesc(line); data[ndata].v = unesc(tab + 1); ndata++;
    }
    fclose(f);
    return TRUE;
}
static void data_save(void) {
    char path[MAX_PATH]; data_path(path, sizeof path);
    FILE* f = fopen(path, "wb");
    if (!f) return;
    for (uint32_t i = 0; i < ndata; i++) { esc(f, data[i].k); fputc('\t', f); esc(f, data[i].v); fputc('\n', f); }
    fclose(f);
}

typedef struct { const uint32_t* ifChangedFromDataVersion; const char* const* keys; uint32_t keysCount; const char* playFabId; } PFPlayerDataManagementGetUserDataRequest;
typedef struct { time_t lastUpdated; const uint32_t* permission; const char* value; } PFUserDataRecord;
typedef struct { const char* key; const PFUserDataRecord* value; } PFUserDataRecordDictionaryEntry;
typedef struct { const PFUserDataRecordDictionaryEntry* data; uint32_t dataCount; uint32_t dataVersion; } PFPlayerDataManagementClientGetUserDataResult;
typedef struct { idlist keys; bool mine; } getreq;
static void build_userdata(arena* a, void* arg) {
    getreq* q = arg;
    PFPlayerDataManagementClientGetUserDataResult* r = aput(a, sizeof *r);
    PFUserDataRecordDictionaryEntry* v = aput(a, sizeof *v * (ndata ? ndata : 1));
    if (!r) return;
    r->data = v; r->dataVersion = data_version;
    if (!q->mine) return;            // other players' data: not kept here
    EnterCriticalSection(&data_cs);
    uint32_t n = 0;
    for (uint32_t i = 0; i < ndata; i++) {
        bool want = q->keys.n == 0;
        for (uint32_t j = 0; j < q->keys.n && !want; j++) want = !strcmp(q->keys.s[j], data[i].k);
        if (!want) continue;
        PFUserDataRecord* rec = aput(a, sizeof *rec);
        uint32_t* perm = aput(a, sizeof *perm);
        rec->lastUpdated = time(NULL); rec->permission = perm; rec->value = astr(a, data[i].v);
        v[n].key = astr(a, data[i].k); v[n].value = rec; n++;
    }
    r->dataCount = n;
    LeaveCriticalSection(&data_cs);
}
EXPORT HRESULT PFPlayerDataManagementClientGetUserDataAsync(PFEntityHandle e, const PFPlayerDataManagementGetUserDataRequest* req, XAsyncBlock* async) {
    InitOnceExecuteOnce(&data_once, data_load, NULL, NULL);
    getreq* q = calloc(1, sizeof *q);
    idlist* l = ids_from(req->keys, req->keysCount); q->keys = *l; free(l);
    q->mine = !req->playFabId || !*req->playFabId || !strcmp(req->playFabId, e->master);
    jlog("GetUserData for %s keys=%u (%s)", req->playFabId ? req->playFabId : "me", q->keys.n, q->keys.n ? q->keys.s[0] : "all");
    return j_async(async, (void*)PFPlayerDataManagementClientGetUserDataAsync, S_OK, build_userdata, q);
}
EXPORT HRESULT PFPlayerDataManagementClientGetUserDataGetResultSize(XAsyncBlock* async, size_t* size) { return j_result_size(async, size); }
EXPORT HRESULT PFPlayerDataManagementClientGetUserDataGetResult(XAsyncBlock* async, size_t size, void* buf, void** r, size_t* used) {
    return j_result(async, (void*)PFPlayerDataManagementClientGetUserDataAsync, size, buf, r, used);
}

typedef struct { const PFStringDictionaryEntry* customTags; uint32_t customTagsCount; const PFStringDictionaryEntry* data; uint32_t dataCount; const char* const* keysToRemove; uint32_t keysToRemoveCount; const uint32_t* permission; } PFPlayerDataManagementClientUpdateUserDataRequest;
typedef struct { uint32_t dataVersion; } PFPlayerDataManagementUpdateUserDataResult;
static void build_version(arena* a, void* arg) { (void)arg; PFPlayerDataManagementUpdateUserDataResult* r = aput(a, sizeof *r); if (r) r->dataVersion = data_version; }
EXPORT HRESULT PFPlayerDataManagementClientUpdateUserDataAsync(PFEntityHandle e, const PFPlayerDataManagementClientUpdateUserDataRequest* req, XAsyncBlock* async) {
    (void)e;
    InitOnceExecuteOnce(&data_once, data_load, NULL, NULL);
    EnterCriticalSection(&data_cs);
    for (uint32_t i = 0; i < req->dataCount; i++) {
        const char* k = req->data[i].key; const char* v = req->data[i].value;
        if (!k) continue;
        uint32_t j = 0;
        while (j < ndata && strcmp(data[j].k, k)) j++;
        if (j == ndata) { if (ndata == MAXKV) continue; data[ndata].k = _strdup(k); data[ndata].v = NULL; ndata++; }
        free(data[j].v); data[j].v = _strdup(v ? v : "");
        jlog("UpdateUserData %s (%u bytes)", k, (unsigned)strlen(v ? v : ""));
    }
    for (uint32_t i = 0; i < req->keysToRemoveCount; i++)
        for (uint32_t j = 0; j < ndata; j++)
            if (!strcmp(data[j].k, req->keysToRemove[i])) { free(data[j].k); free(data[j].v); data[j] = data[--ndata]; break; }
    data_version++;
    data_save();
    LeaveCriticalSection(&data_cs);
    return j_async(async, (void*)PFPlayerDataManagementClientUpdateUserDataAsync, S_OK, build_version, NULL);
}
EXPORT HRESULT PFPlayerDataManagementClientUpdateUserDataGetResult(XAsyncBlock* async, PFPlayerDataManagementUpdateUserDataResult* r) {
    return j_result(async, (void*)PFPlayerDataManagementClientUpdateUserDataAsync, sizeof *r, r, NULL, NULL);
}
