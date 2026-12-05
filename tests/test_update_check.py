#!/usr/bin/env python3
"""update_check.py: is a newer Janus released, asked of a fake GitHub."""
import http.server
import json
import os
import sys
import tempfile
import threading
import time
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'src' / 'host'))
import update_check  # noqa: E402
import version  # noqa: E402


class FakeGitHub(http.server.BaseHTTPRequestHandler):
    status = 200
    body = {'tag_name': 'v1.0.2'}
    hits = 0

    def do_GET(self):
        FakeGitHub.hits += 1
        data = (self.body if isinstance(self.body, bytes)
                else json.dumps(self.body).encode())
        self.send_response(self.status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):
        pass


server = http.server.HTTPServer(('127.0.0.1', 0), FakeGitHub)
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/repos/x/y/releases/latest'


def fresh(body=None, status=200, current='1.0.1'):
    """A clean cache/config dir, the fake answering *body*, Janus at *current*."""
    d = tempfile.mkdtemp()
    os.environ.update(XDG_CACHE_HOME=f'{d}/cache', XDG_CONFIG_HOME=f'{d}/config',
                      JANUS_RELEASES_URL=URL)
    os.environ.pop('JANUS_NO_UPDATE_CHECK', None)
    FakeGitHub.body = {'tag_name': 'v1.0.2'} if body is None else body
    FakeGitHub.status = status
    FakeGitHub.hits = 0
    return mock.patch.object(version, 'janus_version', return_value=current)


def test_newer_found():
    with fresh():
        assert update_check.available() == '1.0.2'
        assert 'Janus 1.0.2 is available (you have 1.0.1)' in update_check.message('1.0.2')
        assert update_check.DOWNLOAD_PAGE in update_check.hint('1.0.2')


def test_same_or_older_not_offered():
    with fresh({'tag_name': 'v1.0.1'}):
        assert update_check.available() is None
    with fresh({'tag_name': 'v1.0.0'}):
        assert update_check.available() is None
    with fresh({'tag_name': 'v1.0.1'}, current='1.0.1+git20261205.abc.dirty'):
        assert update_check.available() is None      # a build of the same version


def test_numeric_compare():
    assert update_check.newer('1.0.10', '1.0.9')
    assert not update_check.newer('1.0.9', '1.0.10')
    assert update_check.newer('1.1', '1.0.9')
    assert not update_check.newer('1.0', '1.0.0')
    assert not update_check.newer(None, '1.0.0')
    assert not update_check.newer('garbage', '1.0.0')


def test_bad_answers_say_nothing():
    for body, status in (({'tag_name': 'v9.9.9', 'draft': True}, 200),
                         ({'tag_name': 'v9.9.9', 'prerelease': True}, 200),
                         ({'tag_name': 'nightly'}, 200),
                         ({'message': 'Not Found'}, 404),
                         ({'message': 'API rate limit exceeded'}, 403),
                         (b'<html>not json', 200),
                         ([1, 2], 200)):
        with fresh(body, status):
            assert update_check.available() is None, (body, status)


def test_unreachable_is_quiet_and_quick():
    with fresh():
        os.environ['JANUS_RELEASES_URL'] = 'http://127.0.0.1:9/nothing'   # port 9: closed
        t = time.monotonic()
        assert update_check.available() is None
        assert time.monotonic() - t < 3


def test_cached_for_a_day():
    with fresh():
        assert update_check.available() == '1.0.2' and FakeGitHub.hits == 1
        FakeGitHub.body = {'tag_name': 'v1.0.3'}
        assert update_check.available() == '1.0.2' and FakeGitHub.hits == 1   # cached
        assert update_check.cached_available() == '1.0.2'
        assert update_check.available(force=True) == '1.0.3' and FakeGitHub.hits == 2
        # A day later it asks again.
        with mock.patch.object(update_check.time, 'time', return_value=time.time() + 25 * 3600):
            FakeGitHub.body = {'tag_name': 'v1.0.4'}
            assert update_check.available() == '1.0.4' and FakeGitHub.hits == 3


def test_failure_keeps_last_answer():
    with fresh():
        assert update_check.available() == '1.0.2'
        FakeGitHub.status = 500
        assert update_check.available(force=True) == '1.0.2'


def test_cache_is_per_url():
    with fresh():
        assert update_check.available() == '1.0.2'
        os.environ['JANUS_RELEASES_URL'] = URL + '?other'
        FakeGitHub.body = {'tag_name': 'v1.0.1'}
        assert update_check.cached_available() is None
        assert update_check.available() is None and FakeGitHub.hits == 2


def test_updated_janus_stops_hint():
    with fresh():
        assert update_check.available() == '1.0.2'
    with mock.patch.object(version, 'janus_version', return_value='1.0.2'):
        assert update_check.cached_available() is None
        assert update_check.available() is None


def test_popup_once_per_version():
    with fresh():
        assert update_check.should_notify('1.0.2')
        update_check.dismiss('1.0.2')
        assert not update_check.should_notify('1.0.2')
        assert update_check.should_notify('1.0.3')        # the next release: again
        assert not update_check.should_notify(None)


def test_switched_off():
    with fresh():
        os.environ['JANUS_NO_UPDATE_CHECK'] = '1'
        assert update_check.available() is None and FakeGitHub.hits == 0
        assert update_check.cached_available() is None


if __name__ == '__main__':
    for name, f in list(globals().items()):
        if name.startswith('test_'):
            f()
    print('all passed')
