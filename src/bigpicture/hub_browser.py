"""Handler hub for Big Picture mode (Y on the games screen).

The QML side is split into small popups (HubLayer.qml); this object holds
the state of each:

  menu      what to do: get the handlers for the games installed in Steam,
            for every game the account owns, update installed handlers,
            browse or search the hub (counts: `counts`, `updateCount`)
  browse    the hub's games (`rows`), searched, sorted, optionally only
            the library's games
  details   one game's handler before it is installed (cover, notes, recent
            changes, contributors and a QR code of its hub page, where the
            source is readable on a phone); `removing` asks to remove it
  batch     several handlers before they are installed, grouped by whether
            the game can be played straight away
  result    what an install / removal / lookup did, or why it couldn't

The version installed is the newest this Janus can run
(Game.minimumJanusVersion). Without the hub, the list comes from the last one
fetched (hub.cached_games). Network calls run on a worker thread; results
come back to the GUI thread through queued signals.
"""

import threading

from PySide6.QtCore import QObject, Property, Signal, Slot

import hub
import scripting

SORTS = list(hub.ORDERINGS)          # popular first: the default

# Which Steam games each "Get handlers for my … games" covers (hub.catalog's
# `where`).
SCOPES = {'installed': ('installed',), 'owned': ('installed', 'library')}


def _missing(r: dict, scope: str) -> bool:
    """A row whose game is in *scope* and has no handler here at all."""
    return r['status'] == '' and not r['handler'] and r['where'] in SCOPES[scope]


def _version_info(d: dict, where: str = '') -> dict:
    """What the details / batch popups show for one game: the version that
    would be installed (the newest this Janus runs; `version` 0 = none) and
    details."""
    latest = d['versions'][0]
    v = hub.pick_version(d) or {}
    counts: dict = {}
    for x in d['versions']:
        name = x['uploader'] or '(deleted account)'
        counts[name] = counts.get(name, 0) + 1
    return {'id': d['id'], 'name': d['name'], 'version': v.get('number', 0),
            'latest': latest['number'], 'where': where,
            'needs': latest.get('min_janus_version', '') if v is not latest else '',
            'uploader': v.get('uploader') or '(deleted account)',
            'changelog': v.get('changelog', ''), 'description': d.get('description', ''),
            'contributors': sorted(counts, key=lambda n: -counts[n]),
            'history': [{'number': x['number'], 'changelog': x['changelog'],
                         'date': x.get('uploaded_at', '')[:10],
                         'needs': x.get('min_janus_version', '')}
                        for x in d['versions'][:5]],
            'cover': d.get('cover_url') or d.get('portrait_url') or '',
            'qr': d.get('qr_url', ''),
            'url': hub.page_url(d['id'])}


def _offline_note() -> str:
    import time
    t = hub.cache_time()
    when = time.strftime(' from %d %b', time.localtime(t)) if t else ''
    return f"The hub can't be reached: this is its list{when}. Installing needs the hub."


def _list_rows(query: str, ordering: str) -> list[dict]:
    """The hub's games matching *query* in the hub's *ordering*, with what
    this machine has (hub.catalog)."""
    keep = ('id', 'key', 'name', 'status', 'version', 'where', 'handler', 'wanted',
            'installs')
    return [{**{k: r[k] for k in keep}, 'latest': r['latest_version'],
             'needs': r['needs'], 'offline': r['offline']}
            for r in hub.catalog(query, ordering, offline_ok=True)]


def _hub_state(games) -> tuple[list, list]:
    """(keys of every game the hub has a handler for, keys of the games
    whose installed hub handler has a newer version), from the hub's list
    *games*."""
    local = hub.installed()
    return ([k for k in map(hub.game_key, games) if k],
            [hub.game_key(g) for g in games if hub.status(g, local) == 'update'])


class HubBrowser(QObject):
    changed = Signal()
    _done = Signal(object)           # worker -> GUI thread: a callable to run

    def __init__(self, parent=None):
        super().__init__(parent)
        self._rows: list[dict] = []
        self._query = ''
        self._sort = SORTS[0]
        self._mine = False           # only games in the Steam library / from the hub
        self._updates: list = []     # keys with a handler update on the hub
        self._suggested: list = []   # hub games to offer (hub.suggestions)
        self._available: list = []   # keys of every game with a handler on the hub
        self._counts = {'installed': 0, 'owned': 0}   # handlers to get, per scope
        self._where: dict = {}       # hub id -> hub.catalog's `where`, last seen
        self._again = False          # a reload was asked for while busy
        self._busy = ''              # the action being done ('' = none): a popup says so
        self._loading = False        # the list is being reloaded (no popup)
        self._error = ''             # the list couldn't be loaded
        self._notice = ''            # about the list (offline)
        self._details = None         # one game: _version_info + 'have'
        self._removing = False       # ... asking to remove its handler
        self._batch = None           # {'title', 'groups': [{'label', 'note', 'items'}]}
        self._result = None          # {'title', 'text', 'groups': [{'label', 'names'}], 'error'}
        self._pending: list[dict] = []   # hub details behind `details` / `batch`
        self._done.connect(lambda fn: fn())

    def _run(self, busy, work, then, quiet=False):
        """Run work() on a thread, then then(result) on the GUI thread. An
        action (*busy* says what it does) shows a busy popup and ends in a
        result popup on a HubError; a list reload (*quiet*) is separate, so an
        action can start while the list loads, and its error goes to
        `error`. One of each at a time."""
        if self._loading if quiet else self._busy:
            return
        if quiet:
            self._loading, self._error = True, ''
        else:
            self._busy = busy
        self.changed.emit()

        def worker():
            try:
                res, err = work(), ''
            except hub.HubError as e:
                res, err = None, str(e)

            def finish():
                if quiet:
                    self._loading = False
                else:
                    self._busy = ''
                if err and quiet:
                    self._error = err
                elif err:
                    self._result = {'title': "Couldn't reach the handler hub", 'text': err,
                                    'groups': [], 'error': True}
                else:
                    then(res)
                self.changed.emit()
                if quiet and self._again:
                    self._again = False
                    self.reload()
            self._done.emit(finish)
        threading.Thread(target=worker, daemon=True).start()

    def _show_result(self, title, text='', groups=(), error=False):
        self._result = {'title': title, 'text': text, 'error': error,
                        'groups': [g for g in groups if g['names']]}

    # --- the list (browse / search) and the menu's counts ----------------

    @Slot()
    def reload(self):
        if self._loading:
            self._again = True       # e.g. typing a search: run once it's done
            return
        query, sort = self._query, self._sort
        self._run('Loading…', lambda: _list_rows(query, sort), self._set_rows, quiet=True)

    def _set_rows(self, rows):
        self._rows = rows
        self._notice = _offline_note() if rows and rows[0].get('offline') else ''
        self._where.update({r['id']: r['where'] for r in rows})
        if not self._query:          # the whole hub: refresh the totals too
            self._set_totals(rows)

    def _set_totals(self, every):
        """Update / to-get counts from the unfiltered list."""
        self._updates = [r['key'] for r in every if r['status'] == 'update']
        self._counts = {s: sum(1 for r in every if _missing(r, s)) for s in SCOPES}
        self._available = [r['key'] for r in every]
        self._where.update({r['id']: r['where'] for r in every})

    @Slot()
    def openMenu(self):
        """The menu opened: forget the last search and count what's missing."""
        self._query, self._mine, self._error = '', False, ''
        self.reload()

    @Slot(str)
    def search(self, text):
        if text.strip() == self._query:
            return
        self._query = text.strip()
        self.reload()

    @Property(str, notify=changed)
    def query(self):
        return self._query

    @Slot(int)
    def cycleSort(self, step):
        self._sort = SORTS[(SORTS.index(self._sort) + step) % len(SORTS)]
        self.reload()

    @Property(str, notify=changed)
    def sortLabel(self):
        return hub.ORDERINGS[self._sort]

    @Slot()
    def toggleMine(self):
        self._mine = not self._mine
        self.changed.emit()

    @Property(bool, notify=changed)
    def mine(self):
        return self._mine

    @Property('QVariantList', notify=changed)
    def rows(self):
        if self._mine:
            return [r for r in self._rows if r['status'] or r['where'] in ('installed', 'library')]
        return self._rows

    @Property('QVariant', notify=changed)
    def counts(self):
        """Handlers to get: {'installed': for games installed in Steam,
        'owned': for every game in the Steam library}."""
        return self._counts

    @Property(str, constant=True)
    def hubUrl(self):
        """The hub's address, for "read the source on <hub>"."""
        return hub.base_url()

    @Property(str, notify=changed)
    def busy(self):
        return self._busy

    @Property(bool, notify=changed)
    def loading(self):
        """The list is being reloaded (no popup for that)."""
        return self._loading

    @Property(str, notify=changed)
    def error(self):
        return self._error

    @Property(str, notify=changed)
    def notice(self):
        return self._notice

    # --- updates (checked at startup, shown on the games screen) ----------

    @Slot()
    def checkUpdates(self):
        """Ask the hub, on a thread, which games it has handlers for, which
        installed handlers have newer versions and which handlers to suggest;
        quietly does nothing when the hub can't be reached. The cached list
        answers the first two at once."""
        cached = hub.cached_games()
        if cached:
            self._available, self._updates = _hub_state(cached)
            self.changed.emit()

        def worker():
            try:
                games = hub.list_games()
                available, updates = _hub_state(games)
                suggested = hub.suggestions(games)
            except hub.HubError as e:
                print(f'[bigpicture] hub check: {e}', flush=True)
                return

            def finish():
                self._available, self._updates = available, updates
                self._suggested = suggested
                self.changed.emit()
            self._done.emit(finish)
        threading.Thread(target=worker, name='janus-hub-updates', daemon=True).start()

    @Property('QVariantList', notify=changed)
    def updates(self):
        return self._updates

    def available(self) -> set:
        """Keys of the games the hub has a handler for (as last seen)."""
        return set(self._available)

    @Property(int, notify=changed)
    def updateCount(self):
        return len(self._updates)

    # --- suggested at startup (hub.suggestions) ----------------------------

    @Property(int, notify=changed)
    def suggestedCount(self):
        return len(self._suggested)

    @Slot()
    def dismissSuggested(self):
        """Don't offer these: the Handlers menu is already showing."""
        hub.mark_offered([hub.game_key(g) for g in self._suggested])
        self._suggested = []
        self.changed.emit()

    @Slot()
    def askSuggested(self):
        """Offer them in the batch popup, once."""
        if self._busy or not self._suggested:
            return
        games, self._suggested = self._suggested, []
        # Some may have been got from the Handlers menu since the check.
        games = [g for g in games if scripting.find_handler(hub.game_key(g)) is None]
        if not games:
            self.changed.emit()
            return

        sort = self._sort

        def work():
            # The list says which games are installed (the popup's groups).
            return _list_rows('', sort), [hub.game_detail(g['id']) for g in games]

        def then(res):
            every, details = res
            self._set_totals(every)
            hub.mark_offered([hub.game_key(d) for d in details])
            self._ask_batch(details, 'New handlers for your games')
        self._run('Looking at new handlers…', work, then)

    # --- asking first: one game (details) or several (batch) ---------------

    def _infos(self, details: list) -> tuple[list, list]:
        """(installable (detail, info) pairs, names of the games none of
        whose versions this Janus can run, with what they need)."""
        local = hub.installed()
        ok, too_new = [], []
        for d in details:
            i = _version_info(d, self._where.get(d['id'], ''))
            rec = local.get(hub.game_key(d)) or {}   # the hub's version installed here, 0 = none
            i['have'] = rec.get('version', 0) if rec.get('id') == d['id'] else 0
            if i['version']:
                ok.append((d, i))
            else:
                too_new.append(f"{i['name']} (needs Janus {i['needs'] or '?'})")
        return ok, too_new

    def _too_new_result(self, too_new):
        self._show_result('Janus needs an update',
                          'These handlers need a newer Janus than this one. '
                          'Update Janus to get them.',
                          [{'label': 'Needs a newer Janus', 'names': too_new}], error=True)

    def _ask_one(self, d):
        ok, too_new = self._infos([d])
        if not ok:
            self._too_new_result(too_new)
            return
        self._pending, self._details, self._removing = [d], ok[0][1], False

    def _ask_batch(self, details, title, updates=False):
        ok, too_new = self._infos(details)
        if not ok:
            self._too_new_result(too_new)
            return
        items = [i for _, i in ok]
        if updates:
            groups = [{'label': f'Updates ({len(items)})', 'note': '', 'items': items}]
        else:
            ready = [i for i in items if i['where'] in ('installed', 'janus')]
            later = [i for i in items if i['where'] not in ('installed', 'janus')]
            groups = [
                {'label': f'Ready to play ({len(ready)})', 'note': '', 'items': ready},
                {'label': f'Install the game in Steam first ({len(later)})',
                 'note': 'You own these but they aren\'t installed. The handler waits '
                         'until you install the game.', 'items': later}]
            groups = [g for g in groups if g['items']]
        if too_new:
            groups.append({'label': 'Left out: needs a newer Janus', 'note': '',
                           'items': [{'name': n, 'version': 0, 'have': 0} for n in too_new]})
        self._pending = [d for d, _ in ok]
        self._batch = {'title': title, 'count': len(items), 'groups': groups}

    @Slot(int)
    def ask(self, game_id):
        """One game from the list: fetch its versions and show its details."""
        self._run('Loading the handler…', lambda: hub.game_detail(game_id), self._ask_one)

    @Slot('QVariant', str)
    def askFor(self, key, name):
        """A game without a handler was picked on the games screen (Steam
        appid or non-Steam id): show its hub handler, or say there's none."""
        sort = self._sort
        if isinstance(key, float):
            key = int(key)

        def work():
            g = hub.find_game(key)
            return _list_rows('', sort), hub.game_detail(g['id']) if g else None

        def then(res):
            every, d = res
            self._set_totals(every)
            if d is None or not d.get('versions'):
                self._show_result(f'No handler for {name} yet',
                                  f"The hub has no handler for {name} yet, so Janus "
                                  "can't play it.")
                return
            self._ask_one(d)
        self._run('Looking for a handler…', work, then)

    @Slot(str)
    def askGet(self, scope):
        """Every missing handler for the Steam games installed ('installed')
        or owned ('owned'), from the whole hub whatever the list shows."""
        sort = self._sort

        def work():
            every = _list_rows('', sort)
            return every, [hub.game_detail(r['id']) for r in every if _missing(r, scope)]

        def then(res):
            every, details = res
            self._set_totals(every)
            if not details:
                what = 'installed' if scope == 'installed' else 'owned'
                self._show_result('Nothing to get',
                                  f'Every game you have {what} that the hub knows already '
                                  'has a handler.')
                return
            self._ask_batch(details, f'Get {len(details)} handler'
                                     + ('s' if len(details) != 1 else '') + '?')
        self._run('Checking your games…', work, then)

    @Slot()
    def askUpdates(self):
        """Every newer version of a handler the hub installed."""
        sort = self._sort

        def work():
            every = _list_rows('', sort)
            return every, [hub.game_detail(r['id']) for r in every if r['status'] == 'update']

        def then(res):
            every, details = res
            self._set_totals(every)
            if not details:
                self._show_result('Up to date', 'Every handler is up to date.')
                return
            self._ask_batch(details, f'Update {len(details)} handler'
                                     + ('s' if len(details) != 1 else '') + '?', updates=True)
        self._run('Checking for updates…', work, then)

    @Property('QVariant', notify=changed)
    def details(self):
        return self._details

    @Property(bool, notify=changed)
    def removing(self):
        return self._removing

    @Property('QVariant', notify=changed)
    def batch(self):
        return self._batch

    @Property('QVariant', notify=changed)
    def result(self):
        return self._result

    @Slot()
    def askRemove(self):
        """From one game's details: ask to remove the handler the hub
        installed for it."""
        if self._details and self._details.get('have'):
            self._removing = True
            self.changed.emit()

    @Slot()
    def back(self):
        """B: from the remove question back to the details, else close the
        details / batch."""
        if self._removing:
            self._removing = False
        else:
            self._details, self._batch, self._pending = None, None, []
        self.changed.emit()

    @Slot()
    def dismissResult(self):
        self._result = None
        self.changed.emit()

    # --- doing it -----------------------------------------------------------

    def _refresh_after(self):
        """(full list, the current list) after a change, or (None, None)."""
        query, sort = self._query, self._sort
        try:
            every = _list_rows('', sort)
            return every, _list_rows(query, sort) if query else every
        except hub.HubError:
            return None, None

    def _remove(self):
        d = self._pending[0]
        self._details, self._removing, self._pending = None, False, []

        def work():
            return (hub.uninstall(hub.game_key(d)),) + self._refresh_after()

        def then(res):
            gone, every, rows = res
            if every is not None:
                self._set_totals(every)
                self._rows = rows
            if gone:
                self._show_result(f"Removed the {d['name']} handler",
                                  f"Janus can't play {d['name']} without it. You can get it "
                                  "again from the handler hub at any time. The game's "
                                  "settings and the players' saves are kept.")
            else:
                self._show_result('Nothing removed',
                                  f"{d['name']} has no handler from the hub to remove.")
        self._run('Removing…', work, then)

    @Slot()
    def accept(self):
        """A on the details (install / update / remove) or the batch."""
        if self._busy:
            return
        if self._removing:
            self._remove()
            return
        details = self._pending
        if not details:
            return
        where = {i['id']: i['where'] for i in
                 ([self._details] if self._details else
                  [i for g in self._batch['groups'] for i in g['items'] if 'id' in i])}
        self._details, self._batch, self._pending = None, None, []

        def work():
            ok, errors = [], []
            for d in details:
                try:
                    hub.install(d['id'], detail=d)
                    ok.append(d)
                except hub.HubError as e:
                    errors.append(f"{d['name']}: {e}")
            return (ok, errors) + self._refresh_after()

        def then(res):
            ok, errors, every, rows = res
            if every is not None:
                self._set_totals(every)
                self._rows = rows
            ready = [d['name'] for d in ok if where.get(d['id']) in ('installed', 'janus')]
            later = [d['name'] for d in ok if where.get(d['id']) not in ('installed', 'janus')]
            if len(details) == 1 and ok:
                name = ok[0]['name']
                title = f'Got the {name} handler'
                text = (f'{name} is ready on the games screen.' if ready
                        else f'Install {name} in Steam to play it. It then shows up on '
                             'the games screen.')
                self._show_result(title, text)
                return
            n = len(ok)
            self._show_result(
                f"Got {n} handler{'s' if n != 1 else ''}" if ok else 'Nothing was installed',
                '' if not errors else f"{len(errors)} couldn't be installed.",
                [{'label': 'Ready to play', 'names': ready},
                 {'label': 'Install these in Steam to play them', 'names': later},
                 {'label': "Couldn't be installed", 'names': errors}],
                error=not ok)
        self._run('Installing…', work, then)
