// Shared bits of Janus's local stand-ins for No Man's Sky's PlayFab DLLs
// (PlayFabCore.Win32, PlayFabServices.Win32, PlayFabMultiplayerWin,
// PartyWin): logging, identity (from the emulated Steam), XAsync results.
#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <stdbool.h>
#include <time.h>

#define EXPORT __declspec(dllexport)

// ---- logging: JANUS_PF_LOG=<file> (one file per instance) ------------------
void jlog(const char* fmt, ...);

// ---- identity ---------------------------------------------------------------
// The emulated Steam account of this instance, and the PlayFab ids made from
// it (16 upper-case hex digits, like real ones; reversible).
uint64_t j_steamid(void);
const char* j_persona(void);
#define J_MASTER_XOR 0x5A17C0DE00000000ull
#define J_TITLE_XOR  0x7E117E5500000000ull
void j_master_id(uint64_t steamid, char out[17]);    // master_player_account
void j_title_id(uint64_t steamid, char out[17]);     // title_player_account
uint64_t j_steam_from_master(const char* id);        // 0 if not one of ours
uint64_t j_steam_from_title(const char* id);

// ---- XAsync (libHttpClient) -----------------------------------------------
typedef struct XTaskQueueObject* XTaskQueueHandle;
typedef struct XAsyncBlock XAsyncBlock;
typedef void CALLBACK XAsyncCompletionRoutine(XAsyncBlock* asyncBlock);
struct XAsyncBlock {
    XTaskQueueHandle queue;
    void* context;
    XAsyncCompletionRoutine* callback;
    unsigned char internal[sizeof(void*) * 4];
};
typedef enum { XAsyncOp_Begin, XAsyncOp_DoWork, XAsyncOp_GetResult, XAsyncOp_Cancel, XAsyncOp_Cleanup } XAsyncOp;
typedef struct { XAsyncBlock* async; size_t bufferSize; void* buffer; void* context; } XAsyncProviderData;
typedef HRESULT CALLBACK XAsyncProvider(XAsyncOp op, const XAsyncProviderData* data);

// A result built straight into the caller's buffer: build(a, arg) lays its
// structs out with aput()/astr() (run once into scratch to size it).
typedef struct { char* base; size_t off, cap; } arena;
void* aput(arena* a, size_t n);                 // zeroed, 8-aligned
const char* astr(arena* a, const char* s);      // copy of s (NULL -> NULL)
typedef void (*builder)(arena* a, void* arg);

// Start an async op that completes at once with hr and the built result.
// arg (malloc'd, or NULL) is freed when the op is cleaned up.
HRESULT j_async(XAsyncBlock* async, const void* identity, HRESULT hr, builder build, void* arg);
// Fetch it: *result = start of the buffer.
HRESULT j_result_size(XAsyncBlock* async, size_t* size);
HRESULT j_result(XAsyncBlock* async, const void* identity, size_t size, void* buf, void** result, size_t* used);

// ---- PlayFab Core types (PlayFab C SDK 2410) -----------------------------
typedef struct PFEntityKey { const char* id; const char* type; } PFEntityKey;
typedef struct PFEntityToken { const char* token; const time_t* expiration; } PFEntityToken;
typedef struct PFStringDictionaryEntry { const char* key; const char* value; } PFStringDictionaryEntry;

// The entity handle (opaque to the game; shared by Core and Services).
typedef struct PFEntity {
    uint32_t magic;
    uint64_t steamid;
    char master[17], title[17];
    char token[64];
    time_t expires;
} PFEntity;
#define J_ENTITY_MAGIC 0x4A504645u
typedef PFEntity* PFEntityHandle;
