#!/usr/bin/python3
"""Open the WebSocket and read the VNC greeting, so both servers must answer."""
import socket

with socket.create_connection(("127.0.0.1", 6901), timeout=3) as s:
    s.sendall(
        b"GET /websockify HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\n"
        b"Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
        b"Sec-WebSocket-Protocol: binary\r\n"
        b"Sec-WebSocket-Key: Y2tuZS1oZWFsdGhjaGVjaw==\r\n\r\n"
    )
    seen = b""
    while b"RFB 003." not in seen:
        chunk = s.recv(1024)
        if not chunk:
            raise SystemExit("connection closed before the VNC greeting")
        seen += chunk
