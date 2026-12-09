// Display names of other players: asked from the broker (it knows every
// instance's Steam persona), "Traveller XXXX" if it can't say.
#pragma once
#include "net.h"
static void names_frame(uint16_t t, rbuf* r, void* c) { (void)t; (void)r; (void)c; }
static inline void j_name_of_title(const char* title, char* out, size_t n) {
    char mine[17]; j_title_id(j_steamid(), mine);
    if (!strcmp(title, mine)) { snprintf(out, n, "%s", j_persona()); return; }
    static netconn* c;
    if (!c) c = net_open("names", names_frame, NULL);
    uint32_t req = net_req(c);
    wbuf w; w_init(&w, M_NAME_Q); w_u32(&w, req); w_str(&w, title);
    size_t k = 0;
    uint8_t* b = net_call(c, &w, req, 1000, &k, NULL);
    if (b) {
        rbuf r = {b, k, 0, false};
        r_u32(&r);
        char* s = r_str(&r);
        if (*s) { snprintf(out, n, "%s", s); free(s); free(b); return; }
        free(s); free(b);
    }
    snprintf(out, n, "Traveller %.4s", title + 12);
}
