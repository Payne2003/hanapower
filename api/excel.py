"""Vercel Python Serverless Function for HANA Media Excel exports (Python + XlsxWriter).

Protected by HMAC-SHA256 using SUPABASE_SERVICE_ROLE_KEY so only the Next.js server can invoke it.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
for candidate in (ROOT / "scripts", Path.cwd() / "scripts"):
    if candidate.exists() and str(candidate) not in sys.path:
        sys.path.insert(0, str(candidate))

from excel_export import generate_xlsx_bytes  # noqa: E402


def verify_signature(ts_raw: str, sig_raw: str, body: bytes) -> bool:
    secret = (os.environ.get("EXCEL_HMAC_SECRET") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not secret or not ts_raw or not sig_raw:
        return False
    try:
        ts = int(ts_raw)
    except ValueError:
        return False
    if abs(int(time.time()) - ts) > 180:
        return False
    msg = f"{ts}.".encode("utf-8") + body
    expected = hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig_raw.strip().lower())


class handler(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        try:
            length = int(self.headers.get("content-length") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > 25 * 1024 * 1024:
            self.send_response(400)
            self.end_headers()
            self.wfile.write(b"Invalid payload length")
            return

        body = self.rfile.read(length)
        ts_hdr = self.headers.get("x-hana-ts") or ""
        sig_hdr = self.headers.get("x-hana-sig") or ""
        if not verify_signature(ts_hdr, sig_hdr, body):
            self.send_response(403)
            self.end_headers()
            self.wfile.write(b"Forbidden")
            return

        try:
            spec = json.loads(body.decode("utf-8"))
            xlsx_bytes = generate_xlsx_bytes(spec)
        except Exception as exc:
            self.send_response(500)
            self.end_headers()
            self.wfile.write(str(exc).encode("utf-8"))
            return

        self.send_response(200)
        self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        self.send_header("Content-Length", str(len(xlsx_bytes)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(xlsx_bytes)
