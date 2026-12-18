/* JanusKenshi: makes Kenshi's window its tile's size, and keeps it so.
 *
 * Kenshi's launcher turns a window taller than wide into a square one and
 * refuses screens 600 px tall or less, and Wine ignores resizing a game's
 * window from outside. Kenshi itself copes with any size: its windowResized
 * handler rebuilds the whole interface ("WINDOW RESIZED" in kenshi_info.log).
 * So this resizes the window from inside the game: to JANUS_KENSHI_SIZE (WxH)
 * first, then to what $JANUS_SIZE_FILE says whenever Janus re-flows the tiles.
 *
 * An Ogre plugin (a line in Plugins_x64.cfg), so it needs neither injection nor
 * RE_Kenshi. No game addresses: works with every Kenshi version.
 * Log: janus_kenshi.log beside the exe.
 */
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>

static char size_file[MAX_PATH + 8];
static float ui_max = 2.0f;     /* JANUS_UI_SCALE: 1 = leave the layouts alone */

static void logf_(const char *fmt, ...)
{
    FILE *f = fopen("janus_kenshi.log", "a");
    va_list ap;
    if (!f)
        return;
    va_start(ap, fmt);
    vfprintf(f, fmt, ap);
    va_end(ap);
    fputc('\n', f);
    fclose(f);
}

/* ---- layouts ------------------------------------------------------------
 *
 * Kenshi's interface is MyGUI layouts (data/gui/layout, XML) in fractions of the
 * screen, drawn for 1920x1080: in half a screen everything is half as wide or
 * as high. write_layouts() writes them again for the window's size, from the
 * originals the handler copied to janus_layout/:
 *  - windows and panels of their own get the size they have on a whole 1080p
 *    screen, as far as they fit;
 *  - the HUD's bar, which is as wide as the screen already: in a tall window
 *    two rows (squad and speed above, character and orders below), in a wide
 *    one a higher bar.
 */
typedef struct { float x, y, w, h; } Box;
typedef struct { const char *name; Box b; } Place;

static float minf(float a, float b) { return a < b ? a : b; }
static float maxf(float a, float b) { return a > b ? a : b; }

/* A panel of its own: bigger, at most nearly the whole screen. */
static void grow(Box *b, float sx, float sy)
{
    b->w = maxf(b->w, minf(b->w * sx, 0.97f));
    b->h = maxf(b->h, minf(b->h * sy, 0.94f));
}

/* Bigger around its middle, kept on screen. */
static void grow_mid(Box *b, float sx, float sy)
{
    float cx = b->x + b->w / 2, cy = b->y + b->h / 2;
    grow(b, sx, sy);
    b->x = maxf(0, minf(cx - b->w / 2, 1 - b->w));
    b->y = maxf(0, minf(cy - b->h / 2, 1 - b->h));
}

static int is(const char *a, const char *b) { return !strcmp(a, b); }

#define BAR 0.241f              /* the HUD bar's height in the original */

static void hud(const char *n, Box *b, float sx, float sy, int tall, int h)
{
    if (!tall) {                /* a higher bar, from the bottom */
        float k = minf(sy, 1.5f);
        if (is(n, "BiomeTextPanel"))
            return;
        if (b->y > 0.45f) {
            b->y = 1 - (1 - b->y) * k;
            b->h *= k;
        } else {
            grow_mid(b, sx, k);
        }
        return;
    }
    {
        float s = minf(sx, 1.75f);
        float k = minf(1, 270.0f / (BAR * h));     /* the lower row: 270 pixels */
        float row = BAR * k;
        float ku = minf(1, 215.0f / (BAR * h)), up = BAR * ku;     /* the upper */
        float top = 1 - row - up - 0.05f * k;      /* the lower row has tabs above it */
        float col = 0.775f;                        /* right of the squad */
        if (is(n, "InformationPanel") || is(n, "MedicalPanel")) {
            b->x *= s; b->w *= s;
            b->y = 1 - (1 - b->y) * k; b->h *= k;
        } else if (is(n, "OrdersPanel")) {
            b->w *= s; b->x = 1 - b->w;
            b->y = 1 - row; b->h = row;
        } else if (is(n, "SquadPanel")) {
            b->x = 0; b->w *= s;
            b->y = top; b->h = up;
        } else if (is(n, "ShortcutsPanel")) {
            b->x = 0.397f * s; b->w *= s;
            b->y = top; b->h = up;
        } else if (is(n, "SpeedButtonsPanel")) {
            b->x = col; b->w = 1 - col;
            b->y = top; b->h *= ku;
        } else if (is(n, "TimeMoneyPanel")) {
            b->x = col; b->w = 1 - col;
            b->y = top + 0.075f * ku; b->h *= ku;
        } else if (is(n, "FloorPanel")) {
            b->x = col; b->w *= s;
            b->y = top + 0.138f * ku; b->h *= ku;
        } else if (is(n, "BuildPanel")) {
            b->w *= s; b->x = 1 - b->w;
            b->y = top + 0.15f * ku; b->h *= ku;
        } else if (is(n, "TooltipPanel") || is(n, "MessagePanel")) {
            b->w *= s; b->x = (1 - b->w) / 2;
            b->y = top - b->h;
        } else if (is(n, "TownPanel")) {
            b->w *= s; b->x = 1 - b->w;
            b->y = top - b->h;
        } else if (!is(n, "BiomeTextPanel")) {
            grow_mid(b, s, 1);
        }
    }
}

/* depth: 0 = the layout's root widgets, 1 = their children, ... */
static void place(const char *file, const char *n, int depth, int full, Box *b, int w, int h)
{
    float sx = maxf(1, minf(1920.0f / w, ui_max)), sy = maxf(1, minf(1080.0f / h, ui_max));
    int tall = w * 10 < h * 13;
    if (depth == 0) {
        if (b->w < 0.99f)
            grow(b, sx, sy);
        return;
    }
    if (is(file, "Kenshi_MainMenu")) {
        if (depth == 2)
            grow_mid(b, sx, 1);
        return;
    }
    if (depth != 1 || !full)
        return;
    if (is(file, "Kenshi_MainMenuPopupPanel")) {    /* the pause menu */
        grow_mid(b, sx, sy);
        return;
    }
    if (is(file, "Kenshi_MainPanel")) {
        hud(n, b, sx, sy, tall, h);
    } else if (is(file, "Kenshi_ConversationPanel")) {
        float s = minf(sx, 1.85f);
        b->x = 0.497f + (b->x - 0.497f) * s;
        b->w *= s;
        if (sy > 1) {
            float k = minf(sy, 1.5f);
            b->y = 1 - (1 - b->y) * k;
            b->h *= k;
        }
    } else if (is(file, "Kenshi_CharacterEditor")) {
        b->w *= b->x > 0.5f ? minf(sx, 1.3f) : minf(sx, 1.5f);
        if (b->x > 0.5f)
            b->x = 1 - b->w;
    } else if (is(file, "Kenshi_BuildWindow")) {
        if (tall) {
            float s = minf(sx, 1.75f);
            static const Place p[] = {
                {"MainPanel", {0, 0.718f, 0, 0}}, {"CommandsPanel", {-1, 0.472f, 0, 0}},
                {"ButtonPanel", {-1, 0.4f, 0, 0}}, {"MessagePanel", {0.003f, 0.645f, 0, 0}},
                {"", {0.6f, 0.612f, 0, 0}}};
            unsigned i;
            b->w = minf(b->w * s, 0.995f);
            for (i = 0; i < sizeof p / sizeof *p; i++)
                if (is(n, p[i].name)) {
                    b->x = p[i].b.x < 0 ? 1 - b->w : p[i].b.x;
                    b->y = p[i].b.y;
                }
        } else {
            float k = minf(sy, 1.5f);
            b->y = 1 - (1 - b->y) * k;
            b->h *= k;
        }
    } else if (is(file, "Kenshi_TutorialPanel")) {
        grow(b, sx, is(n, "TooltipsPanel") ? 1 : sy);
        if (is(n, "TooltipsPanel") && sy > 1)
            b->h *= 0.8f;       /* ends above the HUD and conversations */
    }
}

static int attr(const char *tag, const char *end, const char *key, char *out, int n)
{
    const char *p = tag, *e;
    int k = (int)strlen(key);
    out[0] = 0;
    for (; p + k < end; p++)
        if (p[0] == ' ' && !strncmp(p + 1, key, k) && p[1 + k] == '=' && p[2 + k] == '"') {
            p += k + 3;
            for (e = p; e < end && *e != '"' && e - p < n - 1; e++)
                ;
            memcpy(out, p, e - p);
            out[e - p] = 0;
            return (int)(p - tag);
        }
    return 0;
}

static void write_layout(const char *name, int w, int h)
{
    char path[MAX_PATH], tmp[MAX_PATH], file[128], *d, *p, *end;
    long n;
    int depth = 0, full = 0;
    FILE *f, *o;
    snprintf(path, sizeof path, "janus_layout\\%s", name);
    if (!(f = fopen(path, "rb")))
        return;
    fseek(f, 0, SEEK_END);
    n = ftell(f);
    rewind(f);
    d = calloc(1, n + 1);
    if (!d || fread(d, 1, n, f) != (size_t)n) {
        free(d);
        fclose(f);
        return;
    }
    fclose(f);
    snprintf(file, sizeof file, "%s", name);
    if ((p = strrchr(file, '.')))
        *p = 0;
    snprintf(tmp, sizeof tmp, "janus_layout\\%s.tmp", name);
    snprintf(path, sizeof path, "data\\gui\\layout\\%s", name);
    if (!(o = fopen(tmp, "wb"))) {
        free(d);
        return;
    }
    for (p = d; *p;) {
        char pos[128], id[96];
        int at;
        Box b;
        char *t = strchr(p, '<');
        if (!t || !(end = strchr(t, '>')))
            break;
        if (!strncmp(t, "</Widget>", 9))
            depth--;
        if (strncmp(t, "<Widget ", 8)) {
            fwrite(p, 1, end + 1 - p, o);
            p = end + 1;
            continue;
        }
        at = attr(t, end, "position_real", pos, sizeof pos);
        if (at && sscanf(pos, "%f %f %f %f", &b.x, &b.y, &b.w, &b.h) == 4) {
            if (depth == 0)
                full = b.w > 0.99f && b.h > 0.99f;
            attr(t, end, "name", id, sizeof id);
            if (ui_max > 1)
                place(file, id, depth, full, &b, w, h);
            fwrite(p, 1, t + at - p, o);
            fprintf(o, "%.6f %.6f %.6f %.6f", b.x, b.y, b.w, b.h);
            p = t + at + strlen(pos);
        }
        fwrite(p, 1, end + 1 - p, o);
        if (end[-1] != '/')
            depth++;
        p = end + 1;
    }
    fputs(p, o);
    fclose(o);
    free(d);
    if (!MoveFileExA(tmp, path, MOVEFILE_REPLACE_EXISTING))
        logf_("%s: not written (error %lu)", name, GetLastError());
}

static void write_layouts(int w, int h)
{
    WIN32_FIND_DATAA e;
    HANDLE f = FindFirstFileA("janus_layout\\*.layout", &e);
    int n = 0;
    if (f == INVALID_HANDLE_VALUE)
        return;
    do {
        write_layout(e.cFileName, w, h);
        n++;
    } while (FindNextFileA(f, &e));
    FindClose(f);
    logf_("%d layouts for %dx%d, scale up to %.2f", n, w, h, ui_max);
}

/* The game's window: ours, visible, not the launcher dialog or a message box. */
static BOOL CALLBACK pick(HWND w, LPARAM out)
{
    DWORD pid;
    char cls[64];
    GetWindowThreadProcessId(w, &pid);
    if (pid != GetCurrentProcessId() || !IsWindowVisible(w) || GetWindow(w, GW_OWNER))
        return TRUE;
    if (!GetClassNameA(w, cls, sizeof cls) || strncmp(cls, "Ogre", 4))
        return TRUE;
    *(HWND *)out = w;
    return FALSE;
}

static void read_file(char *buf, int n)
{
    FILE *f = size_file[0] ? fopen(size_file, "r") : NULL;
    buf[0] = 0;
    if (f) {
        if (!fgets(buf, n, f))
            buf[0] = 0;
        fclose(f);
    }
}

/* JANUS_KENSHI_SIZE until Janus writes a new size: what the file says at the
 * start may be left from an earlier session. */
static int wanted(int *w, int *h)
{
    static char first[64];
    static int init, moved;
    char buf[64];
    const char *env = getenv("JANUS_KENSHI_SIZE");
    read_file(buf, sizeof buf);
    if (!init) {
        strcpy(first, buf);
        init = 1;
    }
    if (buf[0] && strcmp(buf, first))
        moved = 1;
    if (!(moved && sscanf(buf, "%dx%d", w, h) == 2) &&
        (!env || sscanf(env, "%dx%d", w, h) != 2))
        return 0;
    return *w >= 320 && *h >= 200 && *w <= 16384 && *h <= 16384;
}

/* ---- MyGUI, on the game's main thread --------------------------------------
 * Called by the exported C++ names; the types crossing are pointers and ints. */
typedef struct { int left, top, width, height; } Coord;
typedef struct { void *first; void **cur, **end; } Enumerator;   /* bool + 2 iterators */
typedef struct { union { char buf[16]; const char *ptr; } u; size_t size, cap; } VcString;

static struct {
    void *(*gui)(void);
    void *(*enumerate)(void *gui, Enumerator *ret);
    const Coord *(*coord)(void *w);
    char (*visible)(void *w);
    const VcString *(*name)(void *w);
    void (*move)(void *w, int x, int y);
    void *(*resources)(void);
    void *(*find)(void *rm, const VcString *name);
    void (*drop)(void *rm, void *res);
} mg;

#define SYM(field, name) ((mg.field = (void *)GetProcAddress(m, name)) != NULL)
static int mygui(void)
{
    static int state;
    if (!state) {
        HMODULE m = GetModuleHandleA("MyGUIEngine_x64.dll");
        if (!m)
            return 0;
        state = SYM(gui, "?getInstancePtr@?$Singleton@VGui@MyGUI@@@MyGUI@@SAPEAVGui@2@XZ") &&
            SYM(enumerate, "?getEnumerator@Gui@MyGUI@@QEBA?AV?$Enumerator@V?$vector@PEAVWidget@MyGUI@@V?$allocator@PEAVWidget@MyGUI@@@std@@@std@@@2@XZ") &&
            SYM(coord, "?getCoord@ICroppedRectangle@MyGUI@@QEBAAEBU?$TCoord@H@types@2@XZ") &&
            SYM(visible, "?getInheritedVisible@Widget@MyGUI@@QEBA_NXZ") &&
            SYM(name, "?getName@Widget@MyGUI@@QEBAAEBV?$basic_string@DU?$char_traits@D@std@@V?$allocator@D@2@@std@@XZ") &&
            SYM(move, "?setPosition@Widget@MyGUI@@QEAAXHH@Z") &&
            SYM(resources, "?getInstancePtr@?$Singleton@VResourceManager@MyGUI@@@MyGUI@@SAPEAVResourceManager@2@XZ") &&
            SYM(find, "?findByName@ResourceManager@MyGUI@@QEBAPEAVIResource@2@AEBV?$basic_string@DU?$char_traits@D@std@@V?$allocator@D@2@@std@@@Z") &&
            SYM(drop, "?removeResource@ResourceManager@MyGUI@@QEAAXPEAVIResource@2@@Z")
            ? 1 : -1;
        if (state < 0)
            logf_("MyGUI's functions not found: windows aren't kept on screen");
    }
    return state > 0;
}

/* getCoord is ICroppedRectangle's, Widget's second base: after IObject's vtable. */
static const Coord *coord_of(void *w)
{
    return mg.coord((char *)w + sizeof(void *));
}

/* JANUS_UI_DUMP=1: every root widget that shows, when they change. */
static void dump(void *gui)
{
    static unsigned last;
    unsigned sum = 0;
    int pass;
    if (!getenv("JANUS_UI_DUMP"))
        return;
    for (pass = 0; pass < 2; pass++) {
        Enumerator e = {0};
        mg.enumerate(gui, &e);
        for (; e.cur && e.cur < e.end; e.cur++) {
            const Coord *c = coord_of(*e.cur);
            const VcString *n = mg.name(*e.cur);
            if (!mg.visible(*e.cur))
                continue;
            if (pass)
                logf_("  %s %d,%d %dx%d", n->cap < 16 ? n->u.buf : n->u.ptr,
                      c->left, c->top, c->width, c->height);
            sum = sum * 31 + c->left + c->top * 7 + c->width * 13 + c->height;
        }
        if (!pass) {
            if (sum == last)
                return;
            last = sum;
            logf_("root widgets:");
        }
    }
}

/* Kenshi puts many windows at fixed places (or remembers them), where bigger
 * ones would run off the screen. */
static void keep_on_screen(int vw, int vh)
{
    Enumerator e = {0};
    void *gui;
    if (ui_max <= 1 || !mygui() || !(gui = mg.gui()))
        return;
    dump(gui);
    mg.enumerate(gui, &e);
    for (; e.cur && e.cur < e.end; e.cur++) {
        const Coord *c = *e.cur ? coord_of(*e.cur) : NULL;
        int x, y;
        if (!c || c->width < vw / 8 || c->height < vh / 10 ||
            c->width > vw || c->height > vh || !mg.visible(*e.cur))
            continue;
        x = max(0, min(c->left, vw - c->width));
        y = max(0, min(c->top, vh - c->height));
        if (x != c->left || y != c->top)
            mg.move(*e.cur, x, y);
    }
}

/* MyGUI keeps the layouts it has read: forget them, so the interface Kenshi
 * builds again at the new size comes from the files just written. */
static void forget_layouts(void)
{
    WIN32_FIND_DATAA e;
    HANDLE f;
    void *rm;
    int n = 0;
    if (!mygui() || !(rm = mg.resources()))
        return;
    f = FindFirstFileA("janus_layout\\*.layout", &e);
    if (f == INVALID_HANDLE_VALUE)
        return;
    do {
        VcString s = {0};
        void *r;
        s.size = strlen(e.cFileName);
        s.cap = s.size < 16 ? 15 : s.size;
        if (s.size < 16)
            strcpy(s.u.buf, e.cFileName);
        else
            s.u.ptr = e.cFileName;
        if ((r = mg.find(rm, &s))) {
            mg.drop(rm, r);
            n++;
        }
    } while (FindNextFileA(f, &e));
    FindClose(f);
    logf_("%d layouts to be read again", n);
}

/* Kenshi's own "UI scale" (inventory grids, list rows, borders of the skins) is
 * the window's size divided by the size of the picture Kenshi_UI.png, 1920x1080.
 * Answering that question with a smaller picture makes them bigger, as much as
 * the windows around them grew. */
typedef struct { int w, h; } Size;
static const Size *(*texture_size)(const VcString *name, char cache);
static int out_w, out_h;            /* the size the layouts are written for */

static const Size *my_texture_size(const VcString *name, char cache)
{
    const Size *real = texture_size(name, cache);
    const char *n = name->cap < 16 ? name->u.buf : name->u.ptr;
    if (ui_max > 1 && out_w && out_h && !strcmp(n, "Kenshi_UI.png")) {
        static Size s;
        float sx = out_w / 1920.0f, sy = out_h / 1080.0f, k;
        sx *= maxf(1, minf(1 / sx, ui_max));
        sy *= maxf(1, minf(1 / sy, minf(ui_max, 1.62f)));  /* a tall window's limit */
        k = minf(sx, sy);
        s.w = (int)(out_w / k + 0.5f);
        s.h = (int)(out_h / k + 0.5f);
        logf_("UI scale %.2f", k);
        return &s;
    }
    return real;
}

/* Lists of settings (Options, the AI tab) get rows as high as a fixed part of the
 * screen, 16 pixels in 540, and the labels' skin has some 9 of them transparent:
 * in a low window what's left is flatter than the text. There the labels get
 * higher; only their transparent edges overlap. */
typedef void *(*CreateWidget)(void *parent, const VcString *type, const VcString *skin,
                              const Coord *c, int align, const VcString *name);
static CreateWidget create_widget;

static void *my_create_widget(void *parent, const VcString *type, const VcString *skin,
                              const Coord *c, int align, const VcString *name)
{
    Coord r = *c;
    const char *n = skin->cap < 16 ? skin->u.buf : skin->u.ptr;
    if (ui_max > 1 && out_h && out_h < 900 && r.height > 4 && r.height <= out_h / 24 &&
        (is(n, "Kenshi_GenericTextBoxFlat") || is(n, "Kenshi_ComboBox"))) {
        int more = r.height * 45 / 100;
        r.top -= more / 2;
        r.height += more;
    }
    return create_widget(parent, type, skin, &r, align, name);
}

/* Replace an import of the game's exe, by name. */
static void *hook_import(const char *name, void *fn)
{
    char *base = (char *)GetModuleHandleA(NULL);
    IMAGE_NT_HEADERS *nt = (void *)(base + ((IMAGE_DOS_HEADER *)base)->e_lfanew);
    IMAGE_IMPORT_DESCRIPTOR *d = (void *)(base +
        nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT].VirtualAddress);
    for (; d->Name; d++) {
        IMAGE_THUNK_DATA *n = (void *)(base + d->OriginalFirstThunk);
        IMAGE_THUNK_DATA *t = (void *)(base + d->FirstThunk);
        if (!d->OriginalFirstThunk)
            continue;
        for (; n->u1.AddressOfData; n++, t++) {
            void *old = (void *)t->u1.Function;
            DWORD prot;
            if (IMAGE_SNAP_BY_ORDINAL(n->u1.Ordinal) ||
                strcmp(((IMAGE_IMPORT_BY_NAME *)(base + n->u1.AddressOfData))->Name, name))
                continue;
            if (!VirtualProtect(t, sizeof *t, PAGE_READWRITE, &prot))
                return NULL;
            t->u1.Function = (ULONGLONG)fn;
            VirtualProtect(t, sizeof *t, prot, &prot);
            return old;
        }
    }
    return NULL;
}

#define WM_JANUS (WM_APP + 0x4a)
static WNDPROC game_proc;

static LRESULT CALLBACK proc(HWND win, UINT msg, WPARAM wp, LPARAM lp)
{
    if (msg == WM_JANUS) {
        RECT r, o = {0, 0, (int)wp, (int)lp};
        GetClientRect(win, &r);
        if (!wp) {
            keep_on_screen(r.right, r.bottom);
            return 0;
        }
        logf_("window %ldx%ld -> %dx%d", r.right, r.bottom, (int)wp, (int)lp);
        if (out_w != (int)wp || out_h != (int)lp) {
            write_layouts(out_w = (int)wp, out_h = (int)lp);
            forget_layouts();
        }
        AdjustWindowRectEx(&o, GetWindowLongW(win, GWL_STYLE), FALSE,
                           GetWindowLongW(win, GWL_EXSTYLE));
        SetWindowPos(win, NULL, 0, 0, o.right - o.left, o.bottom - o.top,
                     SWP_NOZORDER | SWP_NOACTIVATE);
        return 0;
    }
    return CallWindowProcW(game_proc, win, msg, wp, lp);
}

static DWORD WINAPI run(LPVOID unused)
{
    int tries = 0, lw = 0, lh = 0;
    (void)unused;
    for (;;) {
        static HWND hooked;
        HWND win = NULL;
        RECT r;
        DWORD_PTR ret;
        int w, h;
        Sleep(200);
        EnumWindows(pick, (LPARAM)&win);
        if (!win || !GetClientRect(win, &r))
            continue;
        if (win != hooked) {
            game_proc = (WNDPROC)GetWindowLongPtrW(win, GWLP_WNDPROC);
            SetWindowLongPtrW(win, GWLP_WNDPROC, (LONG_PTR)proc);
            hooked = win;
        }
        if (wanted(&w, &h) && (w != lw || h != lh)) {
            lw = w, lh = h;
            tries = 0;
        }
        /* One message at a time: a game that is loading reads none. */
        if (lw && (r.right != lw || r.bottom != lh) && tries < 10) {
            tries++;
            SendMessageTimeoutW(win, WM_JANUS, lw, lh, SMTO_NORMAL, 60000, &ret);
        } else {
            SendMessageTimeoutW(win, WM_JANUS, 0, 0, SMTO_NORMAL, 60000, &ret);
        }
    }
    return 0;
}

__declspec(dllexport) void dllStartPlugin(void)
{
    const char *f = getenv("JANUS_SIZE_FILE");
    const char *u = getenv("JANUS_UI_SCALE");
    HANDLE t;
    int w, h;
    if (u && atof(u) >= 1)
        ui_max = (float)atof(u);
    if (f && *f)          /* a Linux path: Wine's Z: is / */
        snprintf(size_file, sizeof size_file, "%s%s", f[0] == '/' ? "Z:" : "", f);
    if (wanted(&w, &h))             /* before the game loads them */
        write_layouts(out_w = w, out_h = h);
    texture_size = hook_import("?getTextureSize@texture_utility@MyGUI@@YAAEBU?$TSize@H@types@2@"
                               "AEBV?$basic_string@DU?$char_traits@D@std@@V?$allocator@D@2@@std@@_N@Z",
                               my_texture_size);
    if (!texture_size)
        logf_("getTextureSize not found: inventory grids stay small");
    create_widget = hook_import("?createWidgetT@Widget@MyGUI@@QEAAPEAV12@AEBV?$basic_string@DU?$char_traits@D@std@@"
                                "V?$allocator@D@2@@std@@0AEBU?$TCoord@H@types@2@UAlign@2@0@Z", my_create_widget);
    if (!create_widget)
        logf_("createWidgetT not found: labels in lists stay flat");
    t = CreateThread(NULL, 0, run, NULL, 0, NULL);
    if (t)
        CloseHandle(t);
}

__declspec(dllexport) void dllStopPlugin(void) {}
