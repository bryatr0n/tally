"""
A tiny stand-in for Supabase, for testing Tally locally without touching real data.

Run:   python dev/mock_server.py            (listens on http://localhost:5174)
Then in the browser console on http://localhost:5180:
       localStorage.setItem('tally.devApi', 'http://localhost:5174'); location.reload()
Undo:  localStorage.removeItem('tally.devApi'); then sign out.

Test accounts (password "test1234"): a@test.local and b@test.local are members;
c@test.local is signed-up but NOT a member (to check the "not on the list" message).
It mimics only what Tally uses: password/refresh sign-in, the member list,
row-level security on tally_items, and the last-write-wins trigger. Data lives in memory.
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
MEMBERS = [
    {'user_id': USERS['a@test.local'], 'name': 'Alex'},
    {'user_id': USERS['b@test.local'], 'name': 'Bea'},
]
ITEMS = {}  # id -> row


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec='microseconds').replace('+00:00', 'Z')


def parse_ts(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00'))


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
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS')
        self.end_headers()

    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        return json.loads(self.rfile.read(n) or b'{}')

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
        if u.path == '/rest/v1/tally_items':
            uid = self.uid()
            if not uid:
                return self.send(401, {'message': 'JWT invalid'})
            rows = self.body()
            for r in rows:
                old = ITEMS.get(r['id'])
                allowed = self.is_member(uid) and r.get('owner') in (uid, None)
                if old is not None:
                    allowed = allowed and old.get('owner') in (uid, None)
                if not allowed:
                    return self.send(403, {'message': 'new row violates row-level security policy for table "tally_items"'})
                if old is not None and parse_ts(r['updated_at']) < parse_ts(old['updated_at']):
                    continue  # older edit: the trigger keeps the newer row
                time.sleep(0.001)
                ITEMS[r['id']] = {**r, 'modified_at': now_iso()}
            return self.send(201)
        self.send(404, {'message': 'not found'})

    def do_PUT(self):
        if urlparse(self.path).path == '/auth/v1/user' and self.uid():
            return self.send(200, {'id': self.uid()})
        self.send(404, {'message': 'not found'})

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        uid = self.uid()
        if not uid:
            return self.send(401, {'message': 'JWT invalid'})
        member = self.is_member(uid)
        if u.path == '/rest/v1/tally_members':
            return self.send(200, sorted(MEMBERS, key=lambda m: m['name']) if member else [])
        if u.path == '/rest/v1/tally_items':
            if not member:
                return self.send(200, [])
            since = parse_ts(q['modified_at'][0].removeprefix('gt.'))
            limit = int(q.get('limit', ['1000'])[0])
            rows = sorted((r for r in ITEMS.values() if parse_ts(r['modified_at']) > since), key=lambda r: r['modified_at'])
            return self.send(200, rows[:limit])
        self.send(404, {'message': 'not found'})


if __name__ == '__main__':
    print('Mock Supabase on http://localhost:5174')
    ThreadingHTTPServer(('127.0.0.1', 5174), Handler).serve_forever()
