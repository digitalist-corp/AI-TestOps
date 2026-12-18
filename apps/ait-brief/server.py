"""Local adapter between the Spring API (AitBriefService) and Deep Agents + the review gate.

Loopback only, shared token required. Spring sends sanitized evidence; unknown fields are dropped.
Model mode is fixed per process: mock by default, real Claude only with --live and AIT_MODEL set.

    AIT_TOKEN=... python -m server --port 8765 --db brief-web.sqlite [--live]
"""

import argparse
import hmac
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

from agent import decide
from review import DECISIONS, Review

FIELDS = ("id", "expected", "check", "assertion", "step", "result", "owner")
OUTCOME = {"묶음": "BUNDLED", "침묵": "SILENT", "보류": "DEFERRED", "정정": "CORRECTED"}
MAX_BODY = 64 * 1024


def pick(data):
    return {k: data.get(k) if isinstance(data.get(k), str) else None for k in FIELDS}


def analyze(review, body, live):
    rid = body["requestId"]
    known = review.status(rid)
    if known:
        return known  # same evidence again: never a second card or a re-ask after rejection
    history = [dict(pick(h), time=i, status="기록") for i, h in enumerate(body.get("history") or [])]
    row = dict(pick(body["evidence"]), time=len(history), status="기록", eventId=rid, manual=None)
    card = decide((row, [*history, row]), body.get("pref", "핵심"), live)
    if card["action"] != "즉시":
        # ponytail: non-decision outcomes are not stored; clicking analyze again re-runs the agent
        return {"status": OUTCOME[card["action"]], "saved": False, "card": card}
    review.start(rid, card)
    return review.status(rid)


def handler(review, token, live):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            if not hmac.compare_digest(self.headers.get("X-AIT-Token", ""), token):
                return self.reply(401, {"error": "unauthorized"})
            size = int(self.headers.get("Content-Length") or 0)
            if size > MAX_BODY:
                return self.reply(413, {"error": "too large"})
            if self.path not in ("/analyze", "/state", "/decide"):
                return self.reply(404, {"error": "not found"})
            try:
                body = json.loads(self.rfile.read(size))
                rid = body["requestId"]
                if not isinstance(rid, str) or not rid:
                    raise ValueError("requestId")
                if self.path == "/analyze":
                    return self.reply(200, analyze(review, body, live))
                if self.path == "/state":
                    return self.reply(200, review.status(rid) or {"status": "NOT_ANALYZED"})
                if self.path == "/decide":
                    if body["decision"] not in DECISIONS:
                        return self.reply(400, {"error": "decision"})
                    auth, cur = body["authorized"] is True, body["current"] is True
                    saved = review.resume(rid, body["decision"], lambda c: auth, lambda c: cur)
                    state = review.status(rid) or {"status": "NOT_ANALYZED"}
                return self.reply(200, dict(state, savedNow=saved))
            except (KeyError, TypeError, ValueError):
                return self.reply(400, {"error": "bad request"})
            except Exception as error:  # type name only: never echo evidence or paths
                return self.reply(500, {"error": type(error).__name__})

        def reply(self, code, data):
            raw = json.dumps(data, ensure_ascii=False, default=str).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, *args):
            pass  # no request logs: bodies may hold evidence text

    return Handler


def make_server(db, token, live=False, port=0):
    # ponytail: single-threaded server serializes analyses and decisions; threads only if latency matters
    return HTTPServer(("127.0.0.1", port), handler(Review(db), token, live))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--db", default="brief-web.sqlite")
    p.add_argument("--live", action="store_true")
    args = p.parse_args()
    token = os.getenv("AIT_TOKEN", "")
    if len(token) < 16:
        raise SystemExit("AIT_TOKEN(16자 이상) 설정 필요")
    if args.live:
        from model import configured

        configured()  # fail fast without printing secrets
    srv = make_server(args.db, token, args.live, args.port)
    print(f"AIT Brief adapter on 127.0.0.1:{args.port} ({'실모델' if args.live else '모의'})", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
