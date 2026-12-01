"""
A tiny stand-in for Supabase, for testing Tally locally without touching real data.

Run:   python dev/mock_server.py            (listens on http://localhost:5174)
Then in the browser console on http://localhost:5180:
       localStorage.setItem('tally.devApi', 'http://localhost:5174'); location.reload()
Undo:  localStorage.removeItem('tally.devApi'); then sign out.

Test accounts (password "test1234"): a@test.local and b@test.local are members;
c@test.local is signed-up but NOT a member (to check the "not on the list" message).
It mimics only what Tally uses: password/refresh sign-in, the member list, row-level
security, the last-write-wins trigger on tally_items, and the push tables. Data lives in memory.
The API key "service" acts as the service role (bypasses row-level security), like the
key the push function uses; see dev/push_dev_server.mjs.
"""
import json
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

USERS = {
    'a@test.local': '11111111-1111-1111-1111-111111111111',
    'b@test.local': '22222222-2222-2222-2222-222222222222',
    'c@test.local': '33333333-3333-3333-3333-333333333333',
}
EMAILS = {v: k for k, v in USERS.items()}
MEMBERS = [
    {'user_id': USERS['a@test.local'], 'name': 'Alex'},
    {'user_id': USERS['b@test.local'], 'name': 'Bea'},
]
ITEMS = {}  # tally_items: id -> row
SUBS = {}   # tally_push_subs: endpoint -> row
LOG = []    # tally_push_log rows
RESERVED = {'select', 'order', 'limit', 'on_conflict'}


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec='microseconds').replace('+00:00', 'Z')


def parse_ts(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00'))


def as_text(v):
    if isinstance(v, bool):
        return 'true' if v else 'false'
    return '' if v is None else str(v)


def matches(row, q):
    """A small subset of PostgREST filters: eq, gt (timestamps), is.null/true/false."""
    for col, vals in q.items():
        if col in RESERVED:
            continue
        op, _, val = vals[0].partition('.')
        cur = row.get(col)
        if op == 'eq' and as_text(cur) != val:
            return False
        if op == 'gt' and not (cur and parse_ts(cur) > parse_ts(val)):
            return False
        if op == 'is' and as_text(cur) != ('' if val == 'null' else val):
            return False
    return True


def shape(rows, q):
    if 'order' in q:
        col, _, direction = q['order'][0].partition('.')
        rows = sorted(rows, key=lambda r: as_text(r.get(col)), reverse=direction == 'desc')
    if 'limit' in q:
        rows = rows[:int(q['limit'][0])]
    cols = q.get('select', ['*'])[0]
    if cols != '*':
        keep = cols.split(',')
        rows = [{k: r.get(k) for k in keep} for r in rows]
    return rows


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send(self, code, body=None):
        data = b'' if body is None else json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'apikey, authorization, content-type, prefer')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
        self.end_headers()

    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        return json.loads(self.rfile.read(n) or b'{}')

    def service(self):
        return self.headers.get('apikey') == 'service' and not self.headers.get('Authorization', '').startswith('Bearer tok-')

    def uid(self):
        auth = self.headers.get('Authorization', '')
        tok = auth.removeprefix('Bearer ')
        return tok.removeprefix('tok-') if tok.startswith('tok-') else None

    def is_member(self, uid):
        return any(m['user_id'] == uid for m in MEMBERS)

    def session(self, email):
        uid = USERS[email]
        return {'access_token': f'tok-{uid}', 'refresh_token': f'ref-{email}', 'expires_in': 3600,
                'expires_at': int(time.time()) + 3600, 'user': {'id': uid, 'email': email}}

    def rls_denied(self):
        return self.send(403, {'message': 'new row violates row-level security policy'})

    # Who may touch a tally_push_subs row: its owner (a member), or the service role.
    def own_sub(self, row):
        uid = self.uid()
        return self.service() or (uid and self.is_member(uid) and row.get('user_id') == uid)

    def do_POST(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if u.path == '/auth/v1/token':
            b = self.body()
            if q.get('grant_type') == ['password']:
                if b.get('email') in USERS and b.get('password') == 'test1234':
                    return self.send(200, self.session(b['email']))
                return self.send(400, {'error_description': 'Invalid login credentials'})
            ref = b.get('refresh_token', '')
            email = ref.removeprefix('ref-')
            return self.send(200, self.session(email)) if email in USERS else self.send(400, {'error_description': 'Invalid refresh token'})
        if u.path == '/auth/v1/logout':
            return self.send(204)
        uid = self.uid()
        if not uid and not self.service():
            return self.send(401, {'message': 'JWT invalid'})
        rows = self.body()
        if u.path == '/rest/v1/tally_items':
            for r in rows:
                old = ITEMS.get(r['id'])
                allowed = self.is_member(uid) and r.get('owner') in (uid, None)
                if old is not None:
                    allowed = allowed and old.get('owner') in (uid, None)
                if not allowed:
                    return self.rls_denied()
                if old is not None and parse_ts(r['updated_at']) < parse_ts(old['updated_at']):
                    continue  # older edit: the trigger keeps the newer row
                time.sleep(0.001)
                ITEMS[r['id']] = {**r, 'modified_at': now_iso()}
            return self.send(201)
        if u.path == '/rest/v1/tally_push_subs':
            for r in rows:
                r.setdefault('user_id', uid)
                old = SUBS.get(r['endpoint'])
                if not self.own_sub(r) or (old is not None and not self.own_sub(old)):
                    return self.rls_denied()
                SUBS[r['endpoint']] = {'tz': 'America/Chicago', 'remind_hour': 20, 'updated_at': now_iso(), **(old or {}), **r}
            return self.send(201)
        if u.path == '/rest/v1/tally_push_log':
            if not self.service():
                return self.rls_denied()
            for r in rows:
                LOG.append({'id': len(LOG) + 1, 'from_user': None, 'day': None, 'at': now_iso(), **r})
            return self.send(201)
        self.send(404, {'message': 'not found'})

    def do_PATCH(self):
        u = urlparse(self.path)
        if u.path != '/rest/v1/tally_push_subs':
            return self.send(404, {'message': 'not found'})
        q = parse_qs(u.query)
        changes = self.body()
        for r in SUBS.values():
            if matches(r, q) and self.own_sub(r):
                r.update(changes)
        self.send(204)

    def do_DELETE(self):
        u = urlparse(self.path)
        if u.path != '/rest/v1/tally_push_subs':
            return self.send(404, {'message': 'not found'})
        q = parse_qs(u.query)
        for key in [k for k, r in SUBS.items() if matches(r, q) and self.own_sub(r)]:
            del SUBS[key]
        self.send(204)

    def do_PUT(self):
        if urlparse(self.path).path == '/auth/v1/user' and self.uid():
            return self.send(200, {'id': self.uid()})
        self.send(404, {'message': 'not found'})

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        uid = self.uid()
        if u.path == '/auth/v1/user':
            return self.send(200, {'id': uid, 'email': EMAILS.get(uid)}) if uid in EMAILS else self.send(401, {'message': 'invalid JWT'})
        if u.path == '/_dev/state':  # for tests: everything the server holds
            return self.send(200, {'subs': list(SUBS.values()), 'log': LOG, 'items': len(ITEMS)})
        service = self.service()
        if not uid and not service:
            return self.send(401, {'message': 'JWT invalid'})
        member = service or self.is_member(uid)
        if u.path == '/rest/v1/tally_members':
            return self.send(200, shape(MEMBERS, q) if member else [])
        if u.path == '/rest/v1/tally_items':
            if not member:
                return self.send(200, [])
            rows = sorted((r for r in ITEMS.values() if matches(r, q)), key=lambda r: r['modified_at'])
            return self.send(200, shape(rows, q))
        if u.path == '/rest/v1/tally_push_subs':
            return self.send(200, shape([r for r in SUBS.values() if matches(r, q) and self.own_sub(r)], q))
        if u.path == '/rest/v1/tally_push_log':
            return self.send(200, shape([r for r in LOG if matches(r, q)], q) if service else [])
        self.send(404, {'message': 'not found'})


if __name__ == '__main__':
    print('Mock Supabase on http://localhost:5174')
    ThreadingHTTPServer(('127.0.0.1', 5174), Handler).serve_forever()
