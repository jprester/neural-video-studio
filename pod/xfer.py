"""Token-protected file server for a GPU pod (serves /workspace/x on port 8000).

PUT /path uploads, GET /path downloads, header X-Token. POST /run/post starts
post.sh (the only runnable script) on /workspace/x/final.mp4 + cuts.txt, logging
to /workspace/x/post.log. Start: XFER_TOKEN=... nohup python3 xfer.py &
"""
import http.server, os, subprocess
ROOT, TOKEN = "/workspace/x", os.environ["XFER_TOKEN"]
POST = ["bash", "/workspace/post.sh", f"{ROOT}/final.mp4", f"{ROOT}/cuts.txt", f"{ROOT}/final-up.mp4"]


class H(http.server.BaseHTTPRequestHandler):
    def _path(self):
        if self.headers.get("X-Token") != TOKEN:
            self.send_error(403); return None
        p = os.path.normpath(os.path.join(ROOT, self.path.lstrip("/")))
        if not p.startswith(ROOT): self.send_error(400); return None
        return p

    def do_PUT(self):
        p = self._path()
        if not p: return
        os.makedirs(os.path.dirname(p), exist_ok=True)
        n = int(self.headers["Content-Length"])
        with open(p, "wb") as f:
            while n > 0:
                b = self.rfile.read(min(n, 1 << 20)); f.write(b); n -= len(b)
        self.send_response(201); self.end_headers()

    def do_GET(self):
        p = self._path()
        if not p: return
        if not os.path.isfile(p): self.send_error(404); return
        self.send_response(200); self.send_header("Content-Length", str(os.path.getsize(p))); self.end_headers()
        with open(p, "rb") as f:
            while b := f.read(1 << 20): self.wfile.write(b)

    def do_POST(self):
        if self.headers.get("X-Token") != TOKEN: self.send_error(403); return
        if self.path != "/run/post": self.send_error(404); return
        with open(f"{ROOT}/post.log", "wb") as log:
            subprocess.Popen(POST, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        self.send_response(202); self.end_headers()


os.makedirs(ROOT, exist_ok=True)
http.server.ThreadingHTTPServer(("0.0.0.0", 8000), H).serve_forever()
