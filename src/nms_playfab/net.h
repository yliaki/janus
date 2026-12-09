// Connection to Janus's PlayFab broker (handlers/no-mans-sky/payload/
// janus_pf_broker.py) over loopback TCP: framed binary messages.
//
// Frame: u32 length of what follows, u16 type, then fields (little-endian):
// u8/u32/u64, str = u16 length + bytes, blob = u32 length + bytes.
// The message types and their fields are listed in janus_pf_broker.py.
#pragma once
#include "common.h"

enum {
    M_HELLO = 1,
    M_L_CREATE = 10, M_L_JOIN, M_L_FIND, M_L_UPDATE, M_L_LEAVE, M_L_KICK, M_L_JOIN_ARRANGED,
    M_MM_CREATE = 40, M_MM_CANCEL, M_MM_STATUS = 140,
    M_P_CREATE = 20, M_P_CONNECT, M_P_CREATE_EP, M_P_SEND, M_P_LEAVE, M_P_DESTROY_EP,
    M_NAME_Q = 30,
    M_L_RESULT = 100, M_L_FOUND, M_L_EVENT,
    M_P_CREATED = 120, M_P_CONNECTED, M_P_EP_CREATED, M_P_MSG, M_P_LEFT,
    M_P_EP_DESTROYED, M_P_DEV_LEFT, M_P_DEV_JOINED,
    M_NAME_A = 130,
};

// ---- writer ----------------------------------------------------------------
typedef struct { uint8_t* p; size_t n, cap; } wbuf;
void w_init(wbuf* w, uint16_t type);
void w_u8(wbuf* w, uint8_t v);
void w_u32(wbuf* w, uint32_t v);
void w_u64(wbuf* w, uint64_t v);
void w_str(wbuf* w, const char* s);            // NULL -> ""
void w_blob(wbuf* w, const void* p, uint32_t n);
void w_free(wbuf* w);

// ---- reader (over one received frame) --------------------------------------
typedef struct { const uint8_t* p; size_t n, i; bool bad; } rbuf;
uint8_t r_u8(rbuf* r);
uint32_t r_u32(rbuf* r);
uint64_t r_u64(rbuf* r);
char* r_str(rbuf* r);                          // malloc'd, NUL-terminated
const uint8_t* r_blob(rbuf* r, uint32_t* n);   // points into the frame

// ---- connection ------------------------------------------------------------
// handler(type, reader, ctx) runs on the connection's receive thread.
typedef void (*net_handler)(uint16_t type, rbuf* r, void* ctx);
typedef struct netconn netconn;
netconn* net_open(const char* who, net_handler h, void* ctx);   // HELLO sent
bool net_send(netconn* c, wbuf* w);                              // frees w
uint32_t net_req(netconn* c);                                    // new request id
// Synchronous request: sends w, waits up to ms for the reply frame whose
// first u32 is req; returns a malloc'd copy of the frame body (after type)
// or NULL. Replies are also never given to the handler.
uint8_t* net_call(netconn* c, wbuf* w, uint32_t req, uint32_t ms, size_t* n, uint16_t* type);
bool net_up(netconn* c);
