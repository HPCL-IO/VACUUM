"""Does the entry answer like a TechEmpower plaintext/json server should?"""

import re
import socket

HOST = ("127.0.0.1", 8080)
PLAINTEXT = (
    b"GET /plaintext HTTP/1.1\r\nHost: tfb-server\r\n"
    b"Accept: text/plain,text/html;q=0.9,application/xhtml+xml;q=0.9,application/xml;q=0.8,*/*;q=0.7\r\n"
    b"Connection: keep-alive\r\n\r\n"
)
JSON = b"GET /json HTTP/1.1\r\nHost: tfb-server\r\nAccept: application/json\r\nConnection: keep-alive\r\n\r\n"
WANT = {
    "plaintext": (PLAINTEXT, b"text/plain", b"Hello, World!"),
    "unpipelined": (PLAINTEXT, b"text/plain", b"Hello, World!"),
    "json": (JSON, b"application/json", b'{"message":"Hello, World!"}'),
}
DATE = re.compile(rb"[A-Z][a-z]{2}, \d\d [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d GMT")
HEAD = re.compile(rb"HTTP/1\.1 (\d{3}) [^\r]*\r\n((?:[^\r]+\r\n)*)\r\n")


def read_responses(s, n):
    buf, out = b"", []
    while len(out) < n:
        m = HEAD.match(buf)
        if m:
            heads = {}
            for line in m.group(2).split(b"\r\n"):
                if line:
                    k, v = line.split(b":", 1)
                    heads[k.strip().lower()] = v.strip()
            cl = int(heads.get(b"content-length", b"-1"))
            if cl < 0:
                raise ValueError("no Content-Length")
            if len(buf) >= m.end() + cl:
                out.append((int(m.group(1)), heads, buf[m.end():m.end() + cl]))
                buf = buf[m.end() + cl:]
                continue
        d = s.recv(1 << 20)
        if not d:
            raise EOFError(f"connection closed after {len(out)} of {n} responses")
        buf += d
    return out, buf


def check(test, pipeline=1):
    """[] if fine, else a list of what is wrong. After the first answer the same
    connection gets `pipeline` more requests in one write; 1 only asks for
    keep-alive, so a server that doesn't pipeline passes every other test."""
    req, ctype, body = WANT[test]
    problems = []
    try:
        with socket.create_connection(HOST, timeout=3) as s:
            s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            s.sendall(req)
            [(status, heads, got)], _ = read_responses(s, 1)
            if status != 200:
                problems.append(f"status {status}")
            if got != body:
                problems.append(f"body {got[:60]!r}")
            if not heads.get(b"content-type", b"").startswith(ctype):
                problems.append(f"Content-Type {heads.get(b'content-type')!r}")
            if b"server" not in heads:
                problems.append("no Server header")
            if not DATE.fullmatch(heads.get(b"date", b"")):
                problems.append(f"Date {heads.get(b'date')!r}")
            s.sendall(req * pipeline)
            out, rest = read_responses(s, pipeline)
            if rest or any(st != 200 or b != body for st, _, b in out):
                problems.append(f"{pipeline} pipelined requests came back wrong" if pipeline > 1
                                else "the second request on a connection came back wrong")
    except (OSError, ValueError, EOFError) as e:
        problems.append(str(e))
    return problems
