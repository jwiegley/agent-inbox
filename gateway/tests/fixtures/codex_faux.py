"""A scripted stand-in for the Responses API, for a real Codex CLI in a pane of a test's own
(`tests/test_codex_live.py`; the contracts' C8.27): no model is called, and nothing leaves the loopback address.

Usage: codex_faux.py PORT SCRIPT LOG

SCRIPT is a JSON file that holds a list of turns, each a list of output items as the Responses API names them (a
`function_call`, a `message`). Each request for a turn takes the first turn of the file, which is then written
back without it; with none left the answer is one plain message, which ends the session's turn. A request that
offers no tools, as the one by which Codex names a thread, is answered with a plain message and takes no turn.
LOG gains one line a request: its path, its size and the names of the tools it offered, and never a word of a
prompt. The process's id is written to LOG.pid."""
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT, SCRIPT, LOG = int(sys.argv[1]), sys.argv[2], sys.argv[3]
OVER = "Fixture turn over."
_lock = threading.Lock()
_served = 0


def _said(text: str, number: int) -> dict:
    return {"type": "message", "role": "assistant", "id": f"msg_fixture_{number}",
            "content": [{"type": "output_text", "text": text}]}


def _next_turn(number: int) -> list[dict]:
    with _lock:
        try:
            with open(SCRIPT, encoding="utf-8") as file:
                turns = json.load(file)
        except (OSError, ValueError):
            turns = []
        if not isinstance(turns, list) or not turns:
            return [_said(OVER, number)]
        with open(SCRIPT, "w", encoding="utf-8") as file:
            json.dump(turns[1:], file)
        return turns[0]


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        return

    def _json(self, code: int, body: dict) -> None:
        raw = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path.split("?")[0].rstrip("/").endswith("/models"):
            self._json(200, {"object": "list", "data": [], "models": []})
        else:
            self._json(404, {"error": {"message": "not found"}})

    def do_POST(self):
        global _served
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            body = {}
        tools = [tool.get("name") or tool.get("type") for tool in body.get("tools") or [] if isinstance(tool, dict)]
        with _lock:
            _served += 1
            number = _served
            with open(LOG, "a", encoding="utf-8") as log:
                log.write(json.dumps({"path": self.path.split("?")[0], "bytes": len(raw), "tools": tools}) + "\n")
        if not self.path.split("?")[0].rstrip("/").endswith("/responses"):
            return self._json(404, {"error": {"message": "not found"}})
        turn = _next_turn(number) if tools else [_said("Fixture", number)]
        rid = f"resp_fixture_{number}"
        events = [("response.created", {"type": "response.created", "response": {"id": rid}})]
        for index, item in enumerate(turn):
            events.append(("response.output_item.added",
                           {"type": "response.output_item.added", "output_index": index, "item": item}))
            events.append(("response.output_item.done",
                           {"type": "response.output_item.done", "output_index": index, "item": item}))
        events.append(("response.completed", {"type": "response.completed", "response": {
            "id": rid, "output": [],
            "usage": {"input_tokens": 10, "input_tokens_details": {"cached_tokens": 0}, "output_tokens": 5,
                      "output_tokens_details": {"reasoning_tokens": 0}, "total_tokens": 15}}}))
        payload = "".join(f"event: {name}\ndata: {json.dumps(data)}\n\n" for name, data in events).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(payload)
        self.wfile.flush()
        self.close_connection = True


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    with open(LOG + ".pid", "w", encoding="utf-8") as pid:
        pid.write(str(os.getpid()))
    server.serve_forever()
