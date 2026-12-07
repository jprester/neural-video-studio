"""Tiny token-protected file server for the pod: PUT uploads, GET downloads (under /workspace/x)."""
import http.server, os, sys
ROOT, TOKEN = "/workspace/x", os.environ["XFER_TOKEN"]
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
os.makedirs(ROOT, exist_ok=True)
http.server.ThreadingHTTPServer(("0.0.0.0", 8000), H).serve_forever()
