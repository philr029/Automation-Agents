"""Deliberately misbehaving entries that prove the sandbox limits hold. Used by tests and status."""

from __future__ import annotations

import os
import resource
import socket
import time
from typing import Any, BinaryIO

from ._common import ParseFailure


def probe(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    interfaces = [name for _, name in socket.if_nameindex()] if hasattr(socket, "if_nameindex") else []
    connected = False
    try:
        # A UDP connect sends nothing; it only succeeds when a route exists.
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("192.0.2.1", 9))
            connected = True
    except OSError:
        pass
    writable = False
    try:
        with open(f"/tmp/blackforge-probe-{os.getpid()}", "wb", buffering=0) as target:  # noqa: S108
            name = target.name
            try:
                writable = target.write(b"x") > 0
            finally:
                os.unlink(name)
    except OSError:
        pass
    return {
        "env": sorted(os.environ),
        "interfaces": interfaces,
        "route": connected,
        "writable": writable,
        "nofile": resource.getrlimit(resource.RLIMIT_NOFILE)[0],
        "core": resource.getrlimit(resource.RLIMIT_CORE)[0],
        "bytes": len(handle.read(1024)),
    }


def spin(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    while True:
        pass


def sleep(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    time.sleep(3600)
    return {}


def allocate(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    blocks = []
    while True:
        blocks.append(bytearray(16 * 1024 * 1024))


def output(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    return {"data": "x" * int(args.get("size", 1))}


def crash(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    os.abort()


def error(handle: BinaryIO, args: dict[str, Any]) -> dict[str, Any]:
    if args.get("safe"):
        raise ParseFailure("A safe message.")
    raise ValueError("secret file content")
