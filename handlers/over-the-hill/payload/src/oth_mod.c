// janus_oth.so: the over the hill mod, LD_PRELOADed into the native Linux game.
//
//  1. UI scale: uiscale.c (a copy of Janus's src/il2cpp_uiscale, built against
//     shim/windows.h).
//  2. First-run screens: analytics consent (answered "no"), the initial audio,
//     graphics and controls pages.
//  3. Getting together: instance 1 opens Multiplayer and creates a PRIVATE
//     room (the player only picks region and area); the others ask it for the
//     room code over localhost UDP and join by code, the game's own way.
//  4. One soundtrack: instances other than 1 mute the music VCA (not saved).
//  5. Until everyone is in the room, nobody can navigate: every input device is
//     disabled and a cover hides the menus, except for player 1 on the region
//     and area pages. Menus come back when all are in, on failure or after a
//     timeout.
//  6. The room is private; once everyone is in it is also hidden from the
//     server browser (hidden rooms can't be joined by code, so not before).
//
// Env: JANUS_OTH_LOG, JANUS_OTH_AUTO=0|1, JANUS_OTH_ROLE=host|join,
// JANUS_OTH_PORT, JANUS_OTH_ID (both sides must match: the host's Steam ID),
// JANUS_OTH_MUSIC=0|1 (0 = mute), JANUS_OTH_PRIVATE=0|1, JANUS_OTH_ANALYTICS,
// JANUS_OTH_INSTANCE (1-based), JANUS_OTH_PLAYERS,
// plus uiscale.c's JANUS_UI_* variables.

#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <fcntl.h>
#include <limits.h>
#include <link.h>
#include "windows.h"

char ga_path[PATH_MAX];

#include "uiscale.c"

// --- more il2cpp API --------------------------------------------------------
API(void *, il2cpp_runtime_invoke, (void *, void *, void **, void **))
API(void *, il2cpp_object_unbox, (void *))
API(void *, il2cpp_string_new, (const char *))
API(void, il2cpp_field_static_get_value, (void *, void *))
API(const char *, il2cpp_class_get_name, (void *))
API(void *, il2cpp_object_new, (void *))

static FILE *olog;
static void OLOG(const char *fmt, ...) {
    if (!olog) return;
    va_list ap; va_start(ap, fmt);
    SYSTEMTIME t; GetLocalTime(&t);
    fprintf(olog, "%02d:%02d:%02d.%03d ", t.wHour, t.wMinute, t.wSecond, t.wMilliseconds);
    vfprintf(olog, fmt, ap); fputc('\n', olog); fflush(olog);
    va_end(ap);
}

static int env_on(const char *n, int def) {
    const char *v = getenv(n);
    return v ? v[0] == '1' : def;
}

static int auto_on, is_host, music_on, private_room, analytics;
static int port = 47929;
static int instance = 1, players = 2;
static char link_id[64];

// --- the link between the instances -----------------------------------------
static pthread_mutex_t room_lock = PTHREAD_MUTEX_INITIALIZER;
static char room_code[64];            // host: what it serves; joiner: last seen
static int sock = -1;

// Host, under room_lock: which joiners said they are in the room (bit =
// instance), and whether it gave the menus back ("go").
static unsigned arrived;
static int go_flag;

static void *serve(void *arg) {
    (void)arg;
    for (;;) {
        char buf[160]; struct sockaddr_in from; socklen_t fl = sizeof from;
        ssize_t n = recvfrom(sock, buf, sizeof buf - 1, 0, (struct sockaddr *)&from, &fl);
        if (n <= 0) { if (n < 0) usleep(200000); continue; }
        buf[n] = 0;
        char id[64]; int inst = 0, in = 0;
        if (sscanf(buf, "OTH? %63s %d %d", id, &inst, &in) != 3 || strcmp(id, link_id) != 0) continue;
        char reply[160];
        pthread_mutex_lock(&room_lock);
        if (inst > 1 && inst < 32) arrived = in ? arrived | 1u << inst : arrived & ~(1u << inst);
        int len = snprintf(reply, sizeof reply, "OTH! %s %d %s", link_id, go_flag, room_code);
        pthread_mutex_unlock(&room_lock);
        sendto(sock, reply, len, 0, (struct sockaddr *)&from, fl);
    }
    return NULL;
}

static void link_start(void) {
    sock = socket(AF_INET, SOCK_DGRAM | SOCK_CLOEXEC, 0);
    if (sock < 0) return;
    struct sockaddr_in a = { .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK) };
    if (is_host) {
        a.sin_port = htons(port);
        if (bind(sock, (struct sockaddr *)&a, sizeof a) != 0) {
            OLOG("can't listen on UDP %d: the others can't join by themselves", port);
            close(sock); sock = -1; return;
        }
        pthread_t t;
        if (pthread_create(&t, NULL, serve, NULL) == 0) pthread_detach(t);
    } else {
        fcntl(sock, F_SETFL, O_NONBLOCK);
    }
}

// Joiner: ask; returns the host's current code ("" = no room yet).
static int host_go;
static ULONGLONG host_heard;
static void link_poll(char *out, int n, int in_room) {
    if (sock < 0) return;
    char buf[160];
    ssize_t r;
    while ((r = recv(sock, buf, sizeof buf - 1, 0)) > 0) {
        buf[r] = 0;
        char head[96]; int hl = snprintf(head, sizeof head, "OTH! %s ", link_id);
        if (strncmp(buf, head, hl) != 0 || !buf[hl]) continue;
        host_go = buf[hl] == '1';
        host_heard = GetTickCount64();
        snprintf(room_code, sizeof room_code, "%s", buf[hl + 1] ? buf + hl + 2 : "");
    }
    struct sockaddr_in a = { .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK),
                             .sin_port = htons(port) };
    int len = snprintf(buf, sizeof buf, "OTH? %s %d %d", link_id, instance, in_room);
    sendto(sock, buf, len, 0, (struct sockaddr *)&a, sizeof a);
    snprintf(out, n, "%s", room_code);
}

// --- il2cpp helpers ----------------------------------------------------------

static void *invoke(void *method, void *obj, void **args) {
    if (!method) return NULL;
    void *exc = NULL;
    void *r = il2cpp_runtime_invoke(method, obj, args, &exc);
    if (exc) {
        OLOG("exception %s in %s", il2cpp_class_get_name(il2cpp_object_get_class(exc)),
             il2cpp_method_get_name(method));
        return NULL;
    }
    return r;
}

static void *method_of(void *obj, const char *name, int nparams) {
    return obj ? find_method(il2cpp_object_get_class(obj), name, nparams, NULL) : NULL;
}

// obj.name() / obj.name(null): the menu callbacks ignore their button argument.
static void call0(void *obj, const char *name) {
    void *m = method_of(obj, name, 0);
    if (m) { OLOG("-> %s()", name); invoke(m, obj, NULL); }
    else OLOG("no method %s", name);
}
static void call1(void *obj, const char *name, void *arg) {
    void *m = method_of(obj, name, 1);
    void *args[1] = { arg };
    if (m) { OLOG("-> %s(..)", name); invoke(m, obj, args); }
    else OLOG("no method %s", name);
}
static int get_bool(void *obj, const char *name) {
    void *m = method_of(obj, name, 0);
    void *r = m ? invoke(m, obj, NULL) : NULL;
    return r ? *(uint8_t *)il2cpp_object_unbox(r) : 0;
}

static void *m_find_all;
static void *k_gsm, *k_runner, *k_create, *k_join, *k_runtime;

// First instance of a class, inactive ones included.
static void *find_object(void *klass) {
    if (!klass || !m_find_all) return NULL;
    void *type = il2cpp_type_get_object(il2cpp_class_get_type(klass));
    void *args[1] = { type };
    void *arr = invoke(m_find_all, NULL, args);
    return arr && ARR_LEN(arr) ? ARR_PTR(arr, 0) : NULL;
}

static void str_of(void *s, char *out, int n) {
    out[0] = 0;
    if (!s) return;
    int len = *(int32_t *)((char *)s + 0x10);
    uint16_t *w = (uint16_t *)((char *)s + 0x14);
    int i; for (i = 0; i < len && i < n - 1; i++) out[i] = w[i] < 128 ? (char)w[i] : '?';
    out[i] = 0;
}

static void *runner_instance(void) {
    void *f = k_runner ? il2cpp_class_get_field_from_name(k_runner, "Instance") : NULL;
    void *o = NULL;
    if (f) il2cpp_field_static_get_value(f, &o);
    return UNITY_ALIVE(o) ? o : NULL;
}

// runner.GameSetupContext.RoomCode, "" without a running room.
static void current_room(void *runner, char *out, int n) {
    out[0] = 0;
    void *ctx = runner ? invoke(method_of(runner, "get_GameSetupContext", 0), runner, NULL) : NULL;
    if (!ctx) return;
    void *f = il2cpp_class_get_field_from_name(il2cpp_object_get_class(ctx), "RoomCode");
    void *s = NULL;
    if (f) il2cpp_field_get_value(ctx, f, &s);
    str_of(s, out, n);
}

static void mute_music(void) {
    static void *m_getvca, *k_vca;
    if (!m_getvca) {
        m_getvca = k_runtime ? find_method(k_runtime, "GetVCA", 1, NULL) : NULL;
        k_vca = find_class("FMOD.Studio", "VCA");
        if (!m_getvca || !k_vca) return;
    }
    void *args[1] = { il2cpp_string_new("vca:/Music") };
    void *boxed = invoke(m_getvca, NULL, args);
    if (!boxed) return;
    void *m = find_method(k_vca, "setVolume", 1, NULL);
    float zero = 0.0f;
    void *a2[1] = { &zero };
    // Value-type instance methods take a pointer to the unboxed value.
    if (m) invoke(m, il2cpp_object_unbox(boxed), a2);
}

// --- input and cover ----------------------------------------------------------

static void *k_isys, *k_idev;

// Devices this mod disabled, to enable exactly those again.
static void *off_dev[64]; static int n_off;

static void block_input(int block) {
    static void *m_devices, *m_disable, *m_enable, *m_isenabled;
    if (!m_devices) {
        if (!k_isys || !k_idev) return;
        m_devices = find_method(k_isys, "get_devices", 0, NULL);
        m_disable = find_method(k_isys, "DisableDevice", 2, NULL);
        m_enable = find_method(k_isys, "EnableDevice", 1, "UnityEngine.InputSystem.InputDevice");
        m_isenabled = find_method(k_idev, "get_enabled", 0, NULL);
        if (!m_devices || !m_disable || !m_enable || !m_isenabled) {
            OLOG("input blocking unavailable"); m_devices = NULL; k_isys = NULL; return;
        }
    }
    if (!block) {
        if (!n_off) return;
        for (int i = 0; i < n_off; i++) { void *a[1] = { off_dev[i] }; invoke(m_enable, NULL, a); }
        OLOG("input on (%d devices)", n_off);
        n_off = 0;
        return;
    }
    // ReadOnlyArray<InputDevice> { InputDevice[] array; int start, length; }
    void *boxed = invoke(m_devices, NULL, NULL);
    if (!boxed) return;
    char *v = il2cpp_object_unbox(boxed);
    void *arr = *(void **)v;
    int start = *(int32_t *)(v + 8), len = *(int32_t *)(v + 12), before = n_off;
    for (int i = start; arr && i < start + len; i++) {
        void *d = ARR_PTR(arr, i);
        void *r = d ? invoke(m_isenabled, d, NULL) : NULL;
        if (!r || !*(uint8_t *)il2cpp_object_unbox(r)) continue;
        uint8_t keep = 0;
        void *a[2] = { d, &keep };
        invoke(m_disable, NULL, a);
        int j; for (j = 0; j < n_off && off_dev[j] != d; j++) ;
        if (j == n_off && n_off < 64) off_dev[n_off++] = d;
    }
    if (!before && n_off) OLOG("input off (%d devices)", n_off);
}

static void *m_go_ctor, *m_addcomp, *m_get_tr, *m_setparent, *m_setactive;
static void *cover_go, *cover_text;

static void *type_of(void *klass) { return il2cpp_type_get_object(il2cpp_class_get_type(klass)); }

static void *new_go(const char *name) {
    void *k_go = find_class("UnityEngine", "GameObject");
    void *go = il2cpp_object_new(k_go);
    void *a[1] = { il2cpp_string_new(name) };
    invoke(m_go_ctor, go, a);
    return go;
}
static void *add_component(void *go, void *klass) {
    void *a[1] = { type_of(klass) };
    return invoke(m_addcomp, go, a);
}
static void set_prop(void *obj, const char *setter, void *value) {
    void *m = method_of(obj, setter, 1);
    void *a[1] = { value };
    if (m) invoke(m, obj, a); else OLOG("cover: no %s", setter);
}
// Fills its parent.
static void stretch(void *component) {
    void *rt = invoke(m_get_tr, component, NULL);
    float zero[2] = { 0, 0 }, one[2] = { 1, 1 };
    set_prop(rt, "set_anchorMin", zero);
    set_prop(rt, "set_anchorMax", one);
    set_prop(rt, "set_offsetMin", zero);
    set_prop(rt, "set_offsetMax", zero);
}
static void child_of(void *component, void *parent_tr) {
    void *tr = invoke(m_get_tr, component, NULL);
    uint8_t stay = 0;
    void *a[2] = { parent_tr, &stay };
    invoke(m_setparent, tr, a);
}

static void make_cover(void) {
    static int tried;
    if (tried) return;
    tried = 1;
    void *k_go = find_class("UnityEngine", "GameObject"), *k_obj = find_class("UnityEngine", "Object");
    void *k_comp = find_class("UnityEngine", "Component"), *k_tr = find_class("UnityEngine", "Transform");
    void *k_canvas = find_class("UnityEngine", "Canvas"), *k_image = find_class("UnityEngine.UI", "Image");
    void *k_tmp = find_class("TMPro", "TextMeshProUGUI");
    if (!k_go || !k_obj || !k_comp || !k_tr || !k_canvas || !k_image) { OLOG("cover unavailable"); return; }
    m_go_ctor = find_method(k_go, ".ctor", 1, "System.String");
    m_addcomp = find_method(k_go, "AddComponent", 1, "System.Type");
    m_setactive = find_method(k_go, "SetActive", 1, NULL);
    m_get_tr = find_method(k_comp, "get_transform", 0, NULL);
    m_setparent = find_method(k_tr, "SetParent", 2, NULL);
    void *m_keep = find_method(k_obj, "DontDestroyOnLoad", 1, NULL);
    if (!m_go_ctor || !m_addcomp || !m_setactive || !m_get_tr || !m_setparent || !m_keep) {
        OLOG("cover unavailable"); return;
    }
    void *root = new_go("JanusCover");
    void *canvas = add_component(root, k_canvas);
    if (!canvas) return;
    int32_t mode = 0, order = 32767;                  // screen space overlay, on top
    set_prop(canvas, "set_renderMode", &mode);
    set_prop(canvas, "set_sortingOrder", &order);
    void *a[1] = { root };
    invoke(m_keep, NULL, a);
    void *root_tr = invoke(m_get_tr, canvas, NULL);
    void *bg = add_component(new_go("bg"), k_image);
    float colour[4] = { 0.09f, 0.08f, 0.10f, 1.0f };
    if (bg) { child_of(bg, root_tr); stretch(bg); set_prop(bg, "set_color", colour); }
    if (k_tmp) {
        void *t = add_component(new_go("text"), k_tmp);
        if (t) {
            child_of(t, root_tr); stretch(t);
            int32_t centre = 514;                     // TextAlignmentOptions.Center
            float size = fmaxf(22.0f, screen_w() / 36.0f);
            set_prop(t, "set_alignment", &centre);
            set_prop(t, "set_fontSize", &size);
            cover_text = t;
        }
    }
    cover_go = root;
    OLOG("cover made");
}

static void cover(int show, const char *text) {
    if (show && !cover_go) make_cover();
    if (!cover_go) return;
    static int shown = -1;
    static const char *said;
    if (show && cover_text && text != said) { said = text; set_prop(cover_text, "set_text", il2cpp_string_new(text)); }
    if (show != shown) {
        uint8_t on = (uint8_t)show;
        void *a[1] = { &on };
        invoke(m_setactive, cover_go, a);
        shown = show;
        OLOG("cover %s", show ? "on" : "off");
    }
}

// --- the room -----------------------------------------------------------------

static void *k_props;

static void *session_info(void *runner) {
    void *nr = runner ? invoke(method_of(runner, "get_NetworkRunner", 0), runner, NULL) : NULL;
    return nr ? invoke(method_of(nr, "get_SessionInfo", 0), nr, NULL) : NULL;
}

static int get_int(void *obj, const char *name) {
    void *m = method_of(obj, name, 0);
    void *r = m ? invoke(m, obj, NULL) : NULL;
    return r ? *(int32_t *)il2cpp_object_unbox(r) : -1;
}

// What the live session says, "private" read back with the game's own parser.
static void log_session(void *info, const char *when) {
    int priv = -1;
    void *props = invoke(method_of(info, "get_Properties", 0), info, NULL);
    if (props && k_props) {
        void *o = il2cpp_object_new(k_props);
        void *ctor = find_method(k_props, ".ctor", 1, NULL);
        void *a[1] = { props };
        if (ctor) {
            invoke(ctor, o, a);
            void *f = il2cpp_class_get_field_from_name(k_props, "PrivateServer");
            uint8_t b = 0;
            if (f) { il2cpp_field_get_value(o, f, &b); priv = b; }
        }
    }
    OLOG("session %s: visible=%d open=%d private=%d players=%d/%d", when,
         get_bool(info, "get_IsVisible"), get_bool(info, "get_IsOpen"), priv,
         get_int(info, "get_PlayerCount"), get_int(info, "get_MaxPlayers"));
}

// Host: listed (as private) while players still have to join, then hidden.
static void hide_room(void *runner, int all_in) {
    static ULONGLONG next;
    static int hidden, logged;
    ULONGLONG now = GetTickCount64();
    if (now < next) return;
    next = now + 1000;
    void *info = session_info(runner);
    if (!info || !get_bool(info, "get_IsValid")) { logged = 0; return; }
    if (!logged) { logged = 1; hidden = 0; log_session(info, "created"); }
    static int last = -1;
    int sig = get_bool(info, "get_IsVisible") | get_bool(info, "get_IsOpen") << 1 |
              get_int(info, "get_PlayerCount") << 2;
    if (sig != last) { if (last >= 0) log_session(info, "now"); last = sig; }
    if (!private_room) return;
    int count = get_int(info, "get_PlayerCount");
    int want_hidden = count >= players && (all_in || hidden);
    int visible = get_bool(info, "get_IsVisible");
    uint8_t v;
    if (want_hidden && visible) v = 0;
    else if (hidden && count < players && !visible) v = 1;   // someone dropped: let them back
    else return;
    set_prop(info, "set_IsVisible", &v);
    hidden = !v;
    log_session(info, v ? "listed again" : "hidden");
}

// --- the flow -----------------------------------------------------------------

static char state_name[96];
static ULONGLONG state_since;
static int acted;                  // acted on this state already
static int hosted;                 // host: the automatic room was opened once
static int browser_wanted;         // we pressed Multiplayer
static char joined_code[64];       // joiner: the last room code we joined
static ULONGLONG next_join_try;
static int join_failures;          // joiner: failed joins dismissed
static int released;               // the menus are the players' again
static ULONGLONG started, waiting_since;

static void release(const char *why) {
    if (released) return;
    released = 1;
    OLOG("menus back: %s", why);
    if (is_host) {
        pthread_mutex_lock(&room_lock);
        go_flag = 1;
        pthread_mutex_unlock(&room_lock);
    }
}

#define BOOT_LIMIT_MS 120000       // host: no region page / joiner: no host
#define WAIT_LIMIT_MS 240000       // a room exists, not everyone in it

static void tick(void) {
    static ULONGLONG next, next_music;
    ULONGLONG now = GetTickCount64();
    if (now < next) return;
    next = now + 100;
    if (!started) started = now;

    if (!music_on && now >= next_music) { next_music = now + 2000; mute_music(); }

    // HybridSingleton<GameStateManager>.Instance (the getter would create one:
    // only once the game has its own).
    static void *m_inited, *m_instance;
    if (!m_instance) {
        m_inited = find_method(k_gsm, "Initialised", 0, NULL);
        m_instance = find_method(k_gsm, "get_Instance", 0, NULL);
    }
    void *ok = m_inited ? invoke(m_inited, NULL, NULL) : NULL;
    void *gsm = ok && *(uint8_t *)il2cpp_object_unbox(ok) ? invoke(m_instance, NULL, NULL) : NULL;
    void *st = gsm ? invoke(method_of(gsm, "PeekState", 0), gsm, NULL) : NULL;
    static int told;
    if (!st && !told && now > 30000 + state_since) {
        if (!state_since) state_since = now;
        else { told = 1; OLOG("no game state (init=%p/%p gsm=%p)", m_inited, ok, gsm); }
    }
    if (!st) {
        // Boot, or a game this mod no longer knows: never stay blocked.
        if (auto_on && !released) {
            if (now - started > BOOT_LIMIT_MS) release("no game state");
            else block_input(1);
        }
        if (released) { block_input(0); cover(0, ""); }
        return;
    }
    const char *name = il2cpp_class_get_name(il2cpp_object_get_class(st));
    if (strcmp(name, state_name) != 0) {
        snprintf(state_name, sizeof state_name, "%s", name);
        state_since = now; acted = 0;
        OLOG("state %s", name);
    }
    ULONGLONG age = now - state_since;

    // First-run pages: keep the game's defaults.
    if (!acted && age > 1500) {
        if (!strcmp(name, "StateAnalyticsConsent")) {
            call1(st, "EnableAnalyticsAndSave", &(uint8_t){ (uint8_t)analytics }); acted = 1;
        } else if (!strncmp(name, "StateInitial", 12)) {
            call0(st, "SubmitCallback"); acted = 1;
        }
    }
    if (!auto_on) return;

    void *runner = runner_instance();
    char code[64] = "";
    if (is_host) {
        current_room(runner, code, sizeof code);
        // Served once the room is really up (its lobby is on screen).
        static int up;
        // Player 1 can press through the lobby between two polls, so the map
        // screen counts too.
        if (!strcmp(name, "StateLobbyMenu") || !strcmp(name, "StateGame") ||
            !strcmp(name, "StateMapScreen")) up = 1;
        if (!strcmp(name, "StateMainMenu") || !strcmp(name, "StateServerBrowser")) up = 0;
        pthread_mutex_lock(&room_lock);
        if (up && strcmp(code, room_code) != 0) OLOG("room code %s", code);
        snprintf(room_code, sizeof room_code, "%s", up ? code : "");
        pthread_mutex_unlock(&room_lock);
    } else {
        link_poll(code, sizeof code, !strcmp(name, "StateLobbyMenu"));
    }

    // In the room = its lobby is on screen. StateGame comes before that, while
    // a join can still time out.
    int in_room = !strcmp(name, "StateLobbyMenu");
    // Player 1's own choices; the area page may go back to the region page.
    int choosing = is_host && (!strcmp(name, "StateRegionSelectionMenu") ||
                               !strcmp(name, "StateAreaSelectionMenu"));
    int all_in = 0;
    if (is_host) {
        pthread_mutex_lock(&room_lock);
        all_in = in_room && __builtin_popcount(arrived) >= players - 1;
        pthread_mutex_unlock(&room_lock);
        hide_room(runner, all_in || (released && in_room &&
                                     __builtin_popcount(arrived) >= players - 1));
    }
    if (!released) {
        static int reached;                      // host: got to the region page
        if (choosing) reached = 1;
        if ((!strcmp(name, "StatePlayerKickedNotice") || !strcmp(name, "StateGenericOneOptionModal")) &&
            age > 25000)
            release("an error nobody dismissed");
        if (is_host) {
            if (all_in) release("everyone is in");
            if (!reached && now - started > BOOT_LIMIT_MS) release("no room could be set up");
            if (in_room && !waiting_since) waiting_since = now;
        } else {
            if (host_go && (in_room || !code[0])) release(in_room ? "everyone is in" : "player 1 gave up");
            if (now > (host_heard ? host_heard : started) + BOOT_LIMIT_MS) // may be newer than now
                release("no answer from player 1");
            if (code[0] && !waiting_since) waiting_since = now;
            if (join_failures >= 6 && !strcmp(name, "StatePlayerKickedNotice")) release("joining failed");
        }
        if (waiting_since && now - waiting_since > WAIT_LIMIT_MS) release("timed out");
    }
    if (released) {
        block_input(0);
        cover(0, "");
        return;                                  // no more automatic presses
    }
    if (choosing) {
        // No backing out of the region page (into the server browser and menus).
        if (!strcmp(name, "StateRegionSelectionMenu")) {
            void *f = il2cpp_class_get_field_from_name(il2cpp_object_get_class(st), "CanPop");
            uint8_t no = 0;
            if (f) il2cpp_field_set_value(st, f, &no);
        }
        cover(0, "");
        if (age > 300) block_input(0);
    } else {
        block_input(1);
        cover(1, is_host ? (in_room ? "Waiting for the other players..." : "Setting up...")
                         : (in_room ? "Waiting for the other players..."
                            : code[0] ? "Joining player 1..."
                            : "Waiting for player 1 to pick a region and area..."));
    }

    if (!strcmp(name, "StateMainMenu")) {
        if (age < 2500) return;
        int go = is_host ? !hosted : code[0] && strcmp(code, joined_code) != 0;
        if (go && !acted) {
            acted = 1; browser_wanted = 1;
            call1(st, "FusionMultiplayerButtonPressed", NULL);
        }
    } else if (!strcmp(name, "StatePromptTutorial")) {
        // "Play the tutorial first?" on the first Multiplayer visit: Close.
        if (browser_wanted && !acted && age > 1000) { acted = 1; call1(st, "OptionTwoOnClickOrSubmit", NULL); }
    } else if (!strcmp(name, "StatePlayerKickedNotice")) {
        // A first join can time out while both games are still loading:
        // dismiss and try again. Never after having been in the room (a kick).
        if (!is_host && !joined_code[0] && !acted && age > 3000 && join_failures < 6) {
            acted = 1; join_failures++; browser_wanted = 1;
            call1(st, "OptionOneOnClickOrSubmit", NULL);
        }
        // Host: the connection dropped while the room was being set up (seen
        // on the region / area pages): dismiss and open the room again.
        if (is_host && !acted && age > 3000 && join_failures < 3) {
            acted = 1; join_failures++; browser_wanted = 1; hosted = 0;
            call1(st, "OptionOneOnClickOrSubmit", NULL);
        }
    } else if (!strcmp(name, "StateServerBrowser")) {
        if (!browser_wanted || age < 2000 || !runner || !get_bool(runner, "get_IsConnectedToLobby")) return;
        if (is_host) {
            if (hosted) return;
            // The Create tab must be shown first: its page fills its option
            // lists in Start(), without which CreateRoom() throws.
            static ULONGLONG shown;
            if (shown < state_since) {
                void *tab = method_of(st, "SelectContent", 1);
                int32_t one = 1; void *a[1] = { &one };
                if (tab) invoke(tab, st, a);
                shown = now;
                return;
            }
            if (now - shown < 1000) return;
            void *create = find_object(k_create);
            if (!create) return;
            void *f = il2cpp_class_get_field_from_name(k_create, "privacyOptionsSelectedIndex");
            int32_t idx = 0;                       // 0 = private, 1 = public
            if (private_room && f) il2cpp_field_set_value(create, f, &idx);
            hosted = 1; browser_wanted = 0;
            call0(st, "CreateRoom");
        } else if (code[0] && now >= next_join_try && age > 4000) {
            void *join = find_object(k_join);
            if (!join) return;
            next_join_try = now + 6000;
            void *f = il2cpp_class_get_field_from_name(k_join, "serverBrowser");
            if (f) il2cpp_field_set_value(join, f, st);
            OLOG("joining room %s", code);
            call1(join, "FindRoomByCode", il2cpp_string_new(code));
        }
    } else if (!is_host && in_room) {
        browser_wanted = 0;
        if (code[0]) snprintf(joined_code, sizeof joined_code, "%s", code);
    }
}

static void (*next_update)(void *, void *);
static void oth_update(void *self, void *method) {
    next_update(self, method);
    tick();
}

static void (*next_gi)(void *, void *);
static void oth_gi_update(void *self, void *method) {
    next_gi(self, method);
    tick();
}

static void *mod_main(void *arg) {
    (void)arg;
    HMODULE ga = NULL;
    for (int i = 0; i < 1200 && !(ga = GetModuleHandleA("GameAssembly")); i++) Sleep(100);
    if (!ga) { OLOG("GameAssembly never loaded"); return 0; }
    int scaling = factor > 1.0f || auto_factor;
    if (scaling) {
        // uiscale.c's thread hooks first; chain behind it.
        for (int i = 0; i < 2400; i++) {
            if (m_update && orig_update && FN(m_update) != (void *)orig_update) break;
            Sleep(250);
        }
    }
#define OGA(name) do { name = (t_##name)GetProcAddress(ga, #name); if (!name) { OLOG("lacks " #name); return 0; } } while (0)
    if (!scaling) {
        OGA(il2cpp_domain_get); OGA(il2cpp_domain_get_assemblies); OGA(il2cpp_assembly_get_image);
        OGA(il2cpp_class_from_name); OGA(il2cpp_class_get_methods); OGA(il2cpp_method_get_name);
        OGA(il2cpp_method_get_param_count); OGA(il2cpp_method_get_param); OGA(il2cpp_method_is_generic);
        OGA(il2cpp_type_get_name); OGA(il2cpp_class_get_field_from_name); OGA(il2cpp_field_get_value);
        OGA(il2cpp_field_set_value); OGA(il2cpp_thread_attach); OGA(il2cpp_class_get_type);
        OGA(il2cpp_type_get_object); OGA(il2cpp_free); OGA(il2cpp_class_get_parent);
        OGA(il2cpp_object_get_class);
        size_t n = 0, last = 0; int still = 0;
        for (int i = 0; i < 2400; i++) {
            Sleep(250);
            if (!il2cpp_domain_get()) continue;
            il2cpp_domain_get_assemblies(il2cpp_domain_get(), &n);
            if (n > 5 && n == last) { if (++still >= 8) break; } else still = 0;
            last = n;
        }
    }
    OGA(il2cpp_runtime_invoke); OGA(il2cpp_object_unbox); OGA(il2cpp_string_new);
    OGA(il2cpp_field_static_get_value); OGA(il2cpp_class_get_name);
    il2cpp_thread_attach(il2cpp_domain_get());
    k_gsm = find_class("FunCore.Managers", "GameStateManager");
    k_runner = find_class("", "OverlandNetworkRunner");
    k_create = find_class("", "ContextUICreateServer");
    k_join = find_class("", "ContextUIServerJoinByCode");
    k_runtime = find_class("FMODUnity", "RuntimeManager");
    k_isys = find_class("UnityEngine.InputSystem", "InputSystem");
    k_idev = find_class("UnityEngine.InputSystem", "InputDevice");
    k_props = find_class("", "OverlandRoomProperties");
    OGA(il2cpp_object_new);
    void *k_res = find_class("UnityEngine", "Resources");
    m_find_all = k_res ? find_method(k_res, "FindObjectsOfTypeAll", 1, "System.Type") : NULL;
    void *hooked = m_update;
    if (!hooked) {
        void *k_es = find_class("UnityEngine.EventSystems", "EventSystem");
        hooked = k_es ? find_method(k_es, "Update", 0, NULL) : NULL;
    }
    if (!hooked || !k_gsm || !m_find_all) {
        OLOG("game changed? update=%p gsm=%p find=%p runner=%p: not automating", hooked, k_gsm, m_find_all, k_runner);
        return 0;
    }
    next_update = (void (*)(void *, void *))FN(hooked);
    *(void **)hooked = (void *)oth_update;
    // The game switches its EventSystem off at times; its input manager always
    // runs, so the menus can't stay blocked because our clock stopped.
    void *k_gi = find_class("", "GameInput");
    void *gi = k_gi ? find_method(k_gi, "Update", 0, NULL) : NULL;
    if (gi) { next_gi = (void (*)(void *, void *))FN(gi); *(void **)gi = (void *)oth_gi_update; }
    OLOG("installed: auto=%d host=%d music=%d runner=%p create=%p join=%p", auto_on, is_host,
         music_on, k_runner, k_create, k_join);
    return 0;
}

static int find_ga(struct dl_phdr_info *info, size_t size, void *data) {
    (void)size; (void)data;
    const char *s = strrchr(info->dlpi_name, '/');
    if (s && !strcmp(s + 1, "GameAssembly.so")) { snprintf(ga_path, sizeof ga_path, "%s", info->dlpi_name); return 1; }
    return 0;
}

// GameAssembly.so is dlopened by UnityPlayer some time after start.
static void *start(void *arg) {
    for (int i = 0; i < 1200 && !ga_path[0]; i++) { dl_iterate_phdr(find_ga, NULL); if (!ga_path[0]) Sleep(100); }
    DllMain(NULL, DLL_PROCESS_ATTACH, NULL);   // uiscale.c
    mod_main(arg);
    for (;;) pause();          // attached to il2cpp: see shim/windows.h
    return NULL;
}

__attribute__((constructor)) static void oth_init(void) {
    char exe[PATH_MAX];
    ssize_t n = readlink("/proc/self/exe", exe, sizeof exe - 1);
    if (n <= 0) return;
    exe[n] = 0;
    const char *base = strrchr(exe, '/');
    if (!base || strcmp(base + 1, "over the hill.x86_64") != 0) return;   // gamescope, bwrap...
    const char *log = getenv("JANUS_OTH_LOG");
    if (log) olog = fopen(log, "w");
    auto_on = env_on("JANUS_OTH_AUTO", 1);
    music_on = env_on("JANUS_OTH_MUSIC", 1);
    private_room = env_on("JANUS_OTH_PRIVATE", 1);
    analytics = env_on("JANUS_OTH_ANALYTICS", 0);
    const char *v = getenv("JANUS_OTH_ROLE");
    is_host = !v || strcmp(v, "host") == 0;
    if ((v = getenv("JANUS_OTH_PORT"))) port = atoi(v);
    if ((v = getenv("JANUS_OTH_INSTANCE"))) instance = atoi(v);
    if ((v = getenv("JANUS_OTH_PLAYERS"))) players = atoi(v);
    snprintf(link_id, sizeof link_id, "%s", getenv("JANUS_OTH_ID") ? getenv("JANUS_OTH_ID") : "0");
    if (auto_on) link_start();
    pthread_t t;
    if (pthread_create(&t, NULL, start, NULL) == 0) pthread_detach(t);
}
