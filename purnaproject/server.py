import http.server
import socketserver
import json
import os
import time

PORT = 8000
DIRECTORY = os.path.dirname(os.path.abspath(__file__))

active_rooms = {}

class CustomHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def send_no_cache_headers(self):
        # Tüm oyuncuların (host dahil) her zaman güncel HTML/CSS/JS görmesi için
        # cache'i tamamen kapat — server.js'deki davranışın birebir aynısı.
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')

    def end_headers(self):
        self.send_no_cache_headers()
        super().end_headers()

    def do_GET(self):
        # Clean old rooms (heartbeat > 25 seconds)
        now = time.time()
        for code in list(active_rooms.keys()):
            if now - active_rooms[code]['lastSeen'] > 25:
                del active_rooms[code]

        if self.path == '/api/rooms':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            rooms_list = []
            for r in active_rooms.values():
                rooms_list.append({
                    'code': r['code'],
                    'hostName': r['hostName'],
                    'lobbyName': r['lobbyName'],
                    'playerCount': r['playerCount']
                })
            self.wfile.write(json.dumps(rooms_list).encode('utf-8'))
        else:
            # Check if path is a file, else serve index.html (SPA routing)
            clean_path = self.path.split('?')[0].split('#')[0]
            local_path = os.path.join(DIRECTORY, clean_path.lstrip('/'))
            if not os.path.exists(local_path) or os.path.isdir(local_path):
                self.path = '/index.html'
            super().do_GET()

    def do_POST(self):
        if self.path == '/api/rooms':
            content_length = int(self.headers.get('Content-Length', 0))
            post_data = self.rfile.read(content_length)
            try:
                data = json.loads(post_data.decode('utf-8'))
                code = data.get('code')
                host_name = data.get('hostName')
                lobby_name = data.get('lobbyName')
                player_count = data.get('playerCount', 1)

                if code and host_name and lobby_name:
                    active_rooms[code] = {
                        'code': code,
                        'hostName': host_name,
                        'lobbyName': lobby_name,
                        'playerCount': player_count,
                        'lastSeen': time.time()
                    }
                    self.send_response(200)
                    self.send_header('Content-Type', 'application/json')
                    self.end_headers()
                    self.wfile.write(json.dumps({'success': True}).encode('utf-8'))
                    return
            except Exception as e:
                print("Error registering room:", e)

            self.send_response(400)
            self.end_headers()
        else:
            self.send_response(404)
            self.end_headers()

    def do_DELETE(self):
        if self.path.startswith('/api/rooms/'):
            code = self.path.split('/')[-1]
            if code in active_rooms:
                del active_rooms[code]
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({'success': True}).encode('utf-8'))
        else:
            self.send_response(404)
            self.end_headers()

# Allow address reuse
socketserver.TCPServer.allow_reuse_address = True

with socketserver.TCPServer(("", PORT), CustomHandler) as httpd:
    print(f"Serving at port {PORT}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
