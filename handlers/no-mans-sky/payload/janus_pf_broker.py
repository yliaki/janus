#!/usr/bin/env python3
"""Janus's local PlayFab broker for No Man's Sky split screen.

The game's PlayFab DLLs are replaced by Janus's stand-ins (src/nms_playfab):
lobbies (PlayFab Multiplayer) and networks (PlayFab Party) between the
instances on this PC live here instead of in Microsoft's cloud. One broker
per session (Janus.spawn from the handler), on 127.0.0.1:PORT.

Frames: u32 length of what follows, u16 type, fields (little-endian):
u8/u32/u64/i32, str = u16 length + UTF-8, blob = u32 length + bytes.

Client -> broker
  1  HELLO       str title, str persona, u64 steamid, str who
  10 L_CREATE    u32 req, str owner, u32 max, u32 access, kv search, kv lobby, kv member
  11 L_JOIN      u32 req, str member, str connstr, kv member
  12 L_FIND      u32 req, str searcher, str filter
  13 L_UPDATE    u32 req, str lobby, str member, u8 has_owner, str owner, u8 has_max,
                 u32 max, u8 has_access, u32 access, u8 has_lock, u32 lock,
                 kvn search, kvn lobby, kvn member
  14 L_LEAVE     u32 req, str lobby, str member
  15 L_KICK      u32 req, str lobby, str target
  16 L_JOIN_ARRANGED u32 req, str member, str arrangement, u32 max, u32 access, kv member
  40 MM_CREATE   u32 req, str ticket, str queue, u32 timeout, u32 n, (str entity, str attrs)*n
  41 MM_CANCEL   u32 req, str ticket
  20 P_CREATE    u32 req, str net (the id the client chose)
  21 P_CONNECT   u32 req, str net
  22 P_CREATE_EP u32 req, str net, str entity
  23 P_SEND      str net, u32 from_ep, u32 options, u32 n, u32 ep*n, blob data
  24 P_LEAVE     u32 req, str net
  25 P_DESTROY_EP u32 req, str net, u32 ep
  30 NAME_Q      u32 req, str title
Broker -> client
  100 L_RESULT   u32 req, i32 hr, u8 has, [snapshot]
  101 L_FOUND    u32 req, u32 n, summary*n
  102 L_EVENT    u32 0, u8 kind (1 added, 2 removed, 3 updated, 4 deleted), str subject,
                 u32 reason, snapshot, u8 owner_chg, u8 max_chg, u8 access_chg,
                 u8 lock_chg, strs search_keys, strs lobby_keys,
                 u32 n, (str member, strs keys)*n
  140 MM_STATUS  u32 0, str ticket, u32 status (3 waiting, 4 matched, 5 canceled, 6 failed),
                 [matched: str match_id, str arrangement, u32 n, (str entity, str attrs)*n]
  120 P_CREATED  u32 req, str net
  121 P_CONNECTED u32 req, u8 ok, u32 mydev, u32 n, u32 dev*n, u32 m, (u32 ep, u32 dev, str entity)*m
  122 P_EP_CREATED u32 req (0 unless yours), str net, u32 ep, u32 dev, str entity
  123 P_MSG      u32 0, str net, u32 from_ep, u32 options, u32 n, u32 ep*n, blob data
  124 P_LEFT     u32 req, str net
  125 P_EP_DESTROYED u32 req, str net, u32 ep
  126 P_DEV_LEFT u32 0, str net, u32 dev
  127 P_DEV_JOINED u32 0, str net, u32 dev
  130 NAME_A     u32 req, str persona
kv = u32 n, (str k, str v)*n; kvn = u32 n, (str k, u8 isnull, str v)*n;
strs = u32 n, str*n. snapshot = str id, str connstr, str owner, u32 max,
u32 access, u32 lock, kv search, kv lobby, u32 n, (str member, kv props)*n.
summary = str id, str connstr, str owner, u32 max, u32 count, kv search,
strs friends, u32 lock.
"""

import argparse
import json
import asyncio
import re
import struct
import sys
import time
import uuid

E_FAIL = -2147467259                 # 0x80004005
E_NOT_FOUND = -2147023728            # HRESULT_FROM_WIN32(ERROR_NOT_FOUND)
E_FULL = -2147024809                 # E_INVALIDARG-ish: lobby full/locked


TRACE = None                         # --trace FILE: every game message (debugging)
stats = {}


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, file=sys.stderr, flush=True)


class R:
    def __init__(self, b):
        self.b, self.i = b, 0

    def u8(self):
        v = self.b[self.i]; self.i += 1; return v

    def u32(self):
        v = struct.unpack_from('<I', self.b, self.i)[0]; self.i += 4; return v

    def u64(self):
        v = struct.unpack_from('<Q', self.b, self.i)[0]; self.i += 8; return v

    def str(self):
        n = struct.unpack_from('<H', self.b, self.i)[0]; self.i += 2
        v = self.b[self.i:self.i + n].decode('utf-8', 'replace'); self.i += n; return v

    def blob(self):
        n = self.u32(); v = self.b[self.i:self.i + n]; self.i += n; return v

    def kv(self):
        return {self.str(): self.str() for _ in range(self.u32())}

    def kvn(self):
        out = []
        for _ in range(self.u32()):
            k = self.str(); isnull = self.u8(); v = self.str()
            out.append((k, None if isnull else v))
        return out


class W:
    def __init__(self, t):
        self.p = [struct.pack('<H', t)]

    def u8(self, v): self.p.append(struct.pack('<B', v)); return self
    def u32(self, v): self.p.append(struct.pack('<I', v & 0xffffffff)); return self
    def i32(self, v): self.p.append(struct.pack('<i', v)); return self

    def str(self, s):
        b = (s or '').encode('utf-8')[:65535]
        self.p.append(struct.pack('<H', len(b)) + b); return self

    def blob(self, b): self.p.append(struct.pack('<I', len(b)) + bytes(b)); return self

    def kv(self, d):
        self.u32(len(d))
        for k, v in d.items():
            self.str(k).str(v)
        return self

    def strs(self, v):
        self.u32(len(v))
        for s in v:
            self.str(s)
        return self

    def frame(self):
        b = b''.join(self.p)
        return struct.pack('<I', len(b)) + b


class Client:
    next_dev = 1

    def __init__(self, writer):
        self.w = writer
        self.title = self.persona = self.who = ''
        self.steamid = 0
        self.dev = Client.next_dev
        Client.next_dev += 1

    def send(self, w):
        try:
            self.w.write(w.frame())
        except Exception:
            pass


clients = []                         # Client
lobbies = {}                         # id -> Lobby
networks = {}                        # id -> Network


class Lobby:
    def __init__(self, owner, maxm, access, search, props):
        self.id = str(uuid.uuid4())
        self.conn = 'janus-lobby:' + self.id
        self.owner, self.max, self.access, self.lock = owner, maxm, access, 0
        self.search, self.props = dict(search), dict(props)
        self.members = {}            # title -> {'props': {}, 'client': Client}

    def snap(self, w):
        w.str(self.id).str(self.conn).str(self.owner).u32(self.max).u32(self.access).u32(self.lock)
        w.kv(self.search).kv(self.props).u32(len(self.members))
        for t, m in self.members.items():
            w.str(t).kv(m['props'])
        return w

    def event(self, kind, subject='', reason=0, chg=(0, 0, 0, 0), skeys=(), lkeys=(), mupd=(), to=None):
        for t, m in list(self.members.items()) if to is None else to:
            w = W(102).u32(0).u8(kind).str(subject).u32(reason)
            self.snap(w)
            for c in chg:
                w.u8(c)
            w.strs(list(skeys)).strs(list(lkeys)).u32(len(mupd))
            for mem, keys in mupd:
                w.str(mem).strs(list(keys))
            m['client'].send(w)


class Network:
    def __init__(self):
        self.id = str(uuid.uuid4())
        self.devices = {}            # dev -> Client
        self.eps = {}                # ep -> (dev, entity)
        self.next_ep = 1


tickets = {}                         # id -> Ticket


class Ticket:
    def __init__(self, c, tid, queue, timeout, users):
        self.c, self.id, self.queue, self.users = c, tid, queue, users
        self.deadline = time.time() + (timeout or 600)
        self.status = 3
        try:
            a = json.loads(users[0][1]) if users and users[0][1] else {}
        except ValueError:
            a = {}
        # Players at the same universe address, same game version and mode,
        # are put in one session (NMS's "Ambient" queues).
        self.key = (queue, a.get('UA'), a.get('matchmakingVersion'), a.get('gamemode'))

    def entities(self):
        return [e for e, _ in self.users]


def mm_status(t, status, match=None):
    t.status = status
    w = W(140).u32(0).str(t.id).u32(status)
    if match:
        mid, arr, members = match
        w.str(mid).str(arr).u32(len(members))
        for e, a in members:
            w.str(e).str(a)
    t.c.send(w)


def try_match(new):
    busy = {e for t in tickets.values() if t.status == 4 for e in t.entities()}
    if busy & set(new.entities()):
        return                       # already matched elsewhere (other queue)
    group = [t for t in tickets.values()
             if t.status == 3 and t.key == new.key and t is not new
             and not (set(t.entities()) & busy) and not (set(t.entities()) & set(new.entities()))]
    if not group:
        return
    group = [new] + group[:3]
    members = [u for t in group for u in t.users]
    mid = str(uuid.uuid4())
    arr = 'janus-arranged:' + mid
    log(f'match {mid[:8]} in {new.queue}: {[e for e, _ in members]}')
    for t in group:
        mm_status(t, 4, (mid, arr, members))
    # Their tickets in the other queues won't match any more.
    ents = {e for e, _ in members}
    for t in tickets.values():
        if t.status == 3 and set(t.entities()) & ents:
            t.status = 7             # held: never matched, left to the game to cancel


async def mm_timeouts():
    while True:
        await asyncio.sleep(5)
        now = time.time()
        for t in list(tickets.values()):
            if t.status in (3, 7) and now > t.deadline:
                mm_status(t, 6)
            if t.status in (4, 5, 6) and now > t.deadline + 60:
                tickets.pop(t.id, None)


def find_member_client(title):
    for c in clients:
        if c.title == title:
            return c
    return None


# ---- lobby filter: "a eq 'x' and b ne 2" (PlayFab's OData subset) ---------
CLAUSE = re.compile(r"\s*([\w/]+)\s+(eq|ne|gt|ge|lt|le)\s+('(?:[^']|'')*'|[-\d.]+|true|false)\s*", re.I)


def matches(lobby, filt, searcher):
    if not filt or not filt.strip():
        return True
    special = {
        'lobby/memberCount': str(len(lobby.members)),
        'lobby/memberCountRemaining': str(lobby.max - len(lobby.members)),
        'lobby/amMember': 'true' if searcher in lobby.members else 'false',
        'lobby/amOwner': 'true' if lobby.owner == searcher else 'false',
        'lobby/membershipLock': 'Locked' if lobby.lock else 'Unlocked',
    }
    for part in re.split(r'\s+and\s+', filt.strip(), flags=re.I):
        m = CLAUSE.fullmatch(part)
        if not m:
            log('filter: ignoring clause', repr(part))
            continue
        key, op, val = m.group(1), m.group(2).lower(), m.group(3)
        if val.startswith("'"):
            val = val[1:-1].replace("''", "'")
        have = special.get(key, lobby.search.get(key))
        if have is None:
            return False
        try:
            a, b = float(have), float(val)
        except ValueError:
            a, b = have, val
        ok = {'eq': a == b, 'ne': a != b, 'gt': a > b, 'ge': a >= b, 'lt': a < b, 'le': a <= b}[op]
        if not ok:
            return False
    return True


def remove_member(lobby, title, reason):
    if title not in lobby.members:
        return
    m = lobby.members.pop(title)
    log(f'lobby {lobby.id[:8]}: {title} left ({reason})')
    if not lobby.members:
        lobbies.pop(lobby.id, None)
        log(f'lobby {lobby.id[:8]}: deleted (empty)')
        return
    owner_chg = 0
    if lobby.owner == title:
        lobby.owner = next(iter(lobby.members))
        owner_chg = 1
    lobby.event(2, title, 2)         # RemoteUserLeftLobby
    if owner_chg:
        lobby.event(3, chg=(1, 0, 0, 0))
    return m


def leave_network(c, net):
    if c.dev not in net.devices:
        return
    del net.devices[c.dev]
    gone = [ep for ep, (d, _) in net.eps.items() if d == c.dev]
    for ep in gone:
        del net.eps[ep]
    for other in net.devices.values():
        for ep in gone:
            other.send(W(125).u32(0).str(net.id).u32(ep))
        other.send(W(126).u32(0).str(net.id).u32(c.dev))
    log(f'network {net.id[:8]}: device {c.dev} ({c.persona}) left, {len(net.devices)} left')
    if not net.devices:
        networks.pop(net.id, None)


def handle(c, t, r):
    if t == 1:
        c.title, c.persona, c.steamid, c.who = r.str(), r.str(), r.u64(), r.str()
        log(f'hello {c.who} {c.persona} title={c.title} dev={c.dev}')
    elif t == 10:
        req, owner, maxm, access = r.u32(), r.str(), r.u32(), r.u32()
        search, props, mprops = r.kv(), r.kv(), r.kv()
        lb = Lobby(owner, maxm, access, search, props)
        lb.members[owner] = {'props': mprops, 'client': c}
        lobbies[lb.id] = lb
        log(f'lobby {lb.id[:8]}: created by {c.persona}, max {maxm}, search={search}')
        c.send(lb.snap(W(100).u32(req).i32(0).u8(1)))
    elif t == 11:
        req, member, connstr, mprops = r.u32(), r.str(), r.str(), r.kv()
        lid = connstr.split(':', 1)[-1]
        lb = lobbies.get(lid) or next((l for l in lobbies.values() if l.conn == connstr), None)
        if not lb:
            c.send(W(100).u32(req).i32(E_NOT_FOUND).u8(0))
            return
        if member not in lb.members and (lb.lock or len(lb.members) >= lb.max):
            c.send(W(100).u32(req).i32(E_FULL).u8(0))
            return
        others = list(lb.members.items())
        lb.members[member] = {'props': mprops, 'client': c}
        log(f'lobby {lb.id[:8]}: {c.persona} joined ({len(lb.members)} members)')
        c.send(lb.snap(W(100).u32(req).i32(0).u8(1)))
        lb.event(1, member, to=others)
    elif t == 12:
        req, searcher, filt = r.u32(), r.str(), r.str()
        found = [lb for lb in lobbies.values() if matches(lb, filt, searcher)]
        log(f'find by {c.persona} filter={filt!r}: {len(found)} of {len(lobbies)}')
        w = W(101).u32(req).u32(len(found))
        for lb in found:
            w.str(lb.id).str(lb.conn).str(lb.owner).u32(lb.max).u32(len(lb.members))
            w.kv(lb.search).strs([m for m in lb.members if m != searcher]).u32(lb.lock)
        c.send(w)
    elif t == 13:
        req, lid, member = r.u32(), r.str(), r.str()
        has_owner, owner = r.u8(), r.str()
        has_max, maxm = r.u8(), r.u32()
        has_access, access = r.u8(), r.u32()
        has_lock, lock = r.u8(), r.u32()
        search, props, mprops = r.kvn(), r.kvn(), r.kvn()
        lb = lobbies.get(lid)
        if not lb or member not in lb.members:
            c.send(W(100).u32(req).i32(E_NOT_FOUND).u8(0))
            return
        chg = [0, 0, 0, 0]
        if has_owner and owner in lb.members and owner != lb.owner:
            lb.owner, chg[0] = owner, 1
        if has_max:
            lb.max, chg[1] = maxm, 1
        if has_access:
            lb.access, chg[2] = access, 1
        if has_lock:
            lb.lock, chg[3] = lock, 1

        def apply(d, kvs):
            keys = []
            for k, v in kvs:
                if v is None:
                    d.pop(k, None)
                else:
                    d[k] = v
                keys.append(k)
            return keys
        skeys = apply(lb.search, search)
        lkeys = apply(lb.props, props)
        mkeys = apply(lb.members[member]['props'], mprops)
        c.send(W(100).u32(req).i32(0).u8(0))
        lb.event(3, member, chg=chg, skeys=skeys, lkeys=lkeys, mupd=[(member, mkeys)] if mkeys else [])
    elif t == 14:
        req, lid, member = r.u32(), r.str(), r.str()
        lb = lobbies.get(lid)
        if lb:
            remove_member(lb, member, 'left')
        c.send(W(100).u32(req).i32(0).u8(0))
    elif t == 15:
        req, lid, target = r.u32(), r.str(), r.str()
        lb = lobbies.get(lid)
        if lb and target in lb.members:
            lb.event(2, target, 1, to=[(target, lb.members[target])])     # LocalUserForciblyRemoved
            remove_member(lb, target, 'kicked')
        c.send(W(100).u32(req).i32(0).u8(0))
    elif t == 16:
        req, member, arr, maxm, access, mprops = r.u32(), r.str(), r.str(), r.u32(), r.u32(), r.kv()
        lb = next((l for l in lobbies.values() if l.conn == arr), None)
        if not lb:
            lb = Lobby(member, maxm or 4, access, {}, {})
            lb.conn = arr
            lobbies[lb.id] = lb
            log(f'lobby {lb.id[:8]}: arranged ({arr[15:23]}), owner {c.persona}')
        others = list(lb.members.items())
        lb.members[member] = {'props': mprops, 'client': c}
        log(f'lobby {lb.id[:8]}: {c.persona} joined arranged ({len(lb.members)} members)')
        c.send(lb.snap(W(100).u32(req).i32(0).u8(1)))
        lb.event(1, member, to=others)
    elif t == 40:
        req, tid, queue, timeout = r.u32(), r.str(), r.str(), r.u32()
        users = [(r.str(), r.str()) for _ in range(r.u32())]
        tk = Ticket(c, tid, queue, timeout, users)
        tickets[tid] = tk
        mm_status(tk, 3)
        try_match(tk)
    elif t == 41:
        req, tid = r.u32(), r.str()
        tk = tickets.get(tid)
        if tk and tk.status in (3, 7):
            mm_status(tk, 5)
    elif t == 20:
        req, nid = r.u32(), r.str()
        net = Network()
        if nid:
            net.id = nid
        networks[net.id] = net
        log(f'network {net.id[:8]}: created by {c.persona}')
        c.send(W(120).u32(req).str(net.id))
    elif t == 21:
        req, nid = r.u32(), r.str()
        net = networks.get(nid)
        if not net:
            c.send(W(121).u32(req).u8(0).u32(c.dev).u32(0).u32(0))
            return
        others = dict(net.devices)
        net.devices[c.dev] = c
        w = W(121).u32(req).u8(1).u32(c.dev).u32(len(others))
        for d in others:
            w.u32(d)
        w.u32(len(net.eps))
        for ep, (d, ent) in net.eps.items():
            w.u32(ep).u32(d).str(ent)
        c.send(w)
        for o in others.values():
            o.send(W(127).u32(0).str(nid).u32(c.dev))
        log(f'network {nid[:8]}: {c.persona} connected as device {c.dev} ({len(net.devices)} devices)')
    elif t == 22:
        req, nid, ent = r.u32(), r.str(), r.str()
        net = networks.get(nid)
        if not net or c.dev not in net.devices:
            c.send(W(122).u32(req).str(nid).u32(0).u32(c.dev).str(ent))
            return
        ep = net.next_ep
        net.next_ep += 1
        net.eps[ep] = (c.dev, ent)
        for d, o in net.devices.items():
            o.send(W(122).u32(req if o is c else 0).str(nid).u32(ep).u32(c.dev).str(ent))
        log(f'network {nid[:8]}: endpoint {ep} for {ent} on device {c.dev}')
    elif t == 23:
        nid, src, opts = r.str(), r.u32(), r.u32()
        n = r.u32()
        targets = [r.u32() for _ in range(n)]
        data = r.blob()
        net = networks.get(nid)
        if not net:
            return
        k = (c.dev, tuple(targets))
        stats[k] = stats.get(k, 0) + len(data)
        if TRACE:
            TRACE.write(f'{time.time():.3f} dev{c.dev} ep{src}->{targets or "all"} opt={opts} n={len(data)} {bytes(data if len(data) != 25 else data[:48]).hex()}\n')
        if not targets:
            targets = [ep for ep in net.eps if ep != src]
        bydev = {}
        for ep in targets:
            if ep in net.eps:
                bydev.setdefault(net.eps[ep][0], []).append(ep)
        for d, eps in bydev.items():
            o = net.devices.get(d)
            if o:
                w = W(123).u32(0).str(nid).u32(src).u32(opts).u32(len(eps))
                for ep in eps:
                    w.u32(ep)
                o.send(w.blob(data))
    elif t == 24:
        req, nid = r.u32(), r.str()
        net = networks.get(nid)
        if net:
            leave_network(c, net)
        c.send(W(124).u32(req).str(nid))
    elif t == 25:
        req, nid, ep = r.u32(), r.str(), r.u32()
        net = networks.get(nid)
        if net and ep in net.eps and net.eps[ep][0] == c.dev:
            del net.eps[ep]
            for o in net.devices.values():
                o.send(W(125).u32(req if o is c else 0).str(nid).u32(ep))
        else:
            c.send(W(125).u32(req).str(nid).u32(ep))
    elif t == 30:
        req, title = r.u32(), r.str()
        o = find_member_client(title)
        c.send(W(130).u32(req).str(o.persona if o else ''))
    else:
        log('unknown message', t)


async def serve(reader, writer):
    c = Client(writer)
    clients.append(c)
    try:
        while True:
            hdr = await reader.readexactly(4)
            n = struct.unpack('<I', hdr)[0]
            body = await reader.readexactly(n)
            t = struct.unpack_from('<H', body)[0]
            try:
                handle(c, t, R(body[2:]))
            except Exception as e:
                log(f'error handling {t} from {c.persona}: {e!r}')
            await writer.drain()
    except (asyncio.IncompleteReadError, ConnectionError):
        pass
    finally:
        clients.remove(c)
        log(f'bye {c.who} {c.persona}')
        for lb in list(lobbies.values()):
            for t, m in list(lb.members.items()):
                if m['client'] is c:
                    remove_member(lb, t, 'disconnected')
        for net in list(networks.values()):
            leave_network(c, net)
        for tk in list(tickets.values()):
            if tk.c is c:
                tickets.pop(tk.id, None)
        writer.close()


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=47731)
    ap.add_argument('--trace')
    a = ap.parse_args()
    global TRACE
    if a.trace:
        TRACE = open(a.trace, 'w', buffering=1)

    async def report():
        while True:
            await asyncio.sleep(30)
            if stats and TRACE:
                log('traffic (bytes/30s):', ', '.join(f'dev{d}->{list(t) or "all"}: {n}' for (d, t), n in stats.items()))
                stats.clear()
    asyncio.ensure_future(report())
    asyncio.ensure_future(mm_timeouts())
    srv = await asyncio.start_server(serve, '127.0.0.1', a.port)
    log(f'Janus PlayFab broker on 127.0.0.1:{a.port}')
    async with srv:
        await srv.serve_forever()


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except OSError as e:
        log(f'cannot listen: {e}')
        sys.exit(1)
