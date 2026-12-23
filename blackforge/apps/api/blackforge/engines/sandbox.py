"""Run an allowlisted parser over an untrusted file in a short-lived, constrained subprocess.

What the child gets: an already-open read-only descriptor for the one input file, an empty
environment, hard CPU, memory, file-size (zero: it cannot write files), descriptor, process and
core-dump limits, and, when the kernel allows unprivileged user namespaces, a network namespace
with no interfaces.

What this does not claim: the child runs as the same OS user, so code execution inside a parser
could still *read* files that user can read. Run the worker as a dedicated low-privilege user.
RLIMIT_NPROC is not enforced by Linux for root. ``isolation`` in every result says which
protections were really applied, so callers can show it or refuse to continue.
"""

from __future__ import annotations

import json
import os
import selectors
import signal
import stat
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from ._runner import ENTRIES

RUNNER = Path(__file__).with_name("_runner.py")
MIN_MEMORY_MB = 128


class SandboxError(Exception):
    """Base class. Messages are always safe to display."""


class SandboxTimeout(SandboxError):
    """The wall-clock limit was reached and the parser was killed."""


class SandboxLimit(SandboxError):
    """A CPU, memory or output limit was reached."""


class ParserError(SandboxError):
    """The parser rejected the file or crashed."""


def _kill(process: subprocess.Popen[bytes]) -> None:
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        process.kill()


def _collect(process: subprocess.Popen[bytes], deadline: float, cap: int) -> bytes:
    """Read stdout without ever holding more than ``cap`` bytes or passing the deadline."""
    assert process.stdout is not None
    chunks: list[bytes] = []
    size = 0
    with selectors.DefaultSelector() as selector:
        selector.register(process.stdout, selectors.EVENT_READ)
        while True:
            left = deadline - time.monotonic()
            if left <= 0 or not selector.select(left):
                raise SandboxTimeout("Parsing took too long and was stopped.")
            chunk = os.read(process.stdout.fileno(), 1 << 20)
            if not chunk:
                break
            size += len(chunk)
            if size > cap:
                raise SandboxLimit("The parsed result was too large.")
            chunks.append(chunk)
    try:
        process.wait(max(0.1, deadline - time.monotonic()))
    except subprocess.TimeoutExpired:
        raise SandboxTimeout("Parsing took too long and was stopped.") from None
    return b"".join(chunks)


def run_isolated(
    entry: str,
    input_path: str | os.PathLike[str],
    args: dict[str, Any] | None = None,
    *,
    cpu_seconds: int = 30,
    wall_seconds: float = 45,
    memory_mb: int = 1024,
    max_output_bytes: int = 64 * 1024 * 1024,
) -> dict[str, Any]:
    """Parse ``input_path`` with the allowlisted ``entry`` and return
    ``{"result": ..., "isolation": {"network": bool, "rlimits": bool}}``.

    Raises SandboxTimeout, SandboxLimit or ParserError. ValueError means caller misuse.
    """
    if entry not in ENTRIES:
        raise ValueError(f"Unknown parser entry: {entry!r}")
    if cpu_seconds < 1 or wall_seconds <= 0 or max_output_bytes < 1024:
        raise ValueError("Sandbox limits must be positive.")
    try:
        # O_NONBLOCK so that a FIFO cannot hang the worker; O_NOFOLLOW so a symlink cannot redirect it.
        fd = os.open(input_path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    except OSError:
        raise ParserError("The file could not be opened.") from None
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ParserError("The input is not a regular file.")
        job = json.dumps(
            {
                "entry": entry,
                "args": args or {},
                "fd": fd,
                "cpu_seconds": int(cpu_seconds),
                "memory_mb": max(MIN_MEMORY_MB, int(memory_mb)),
                "max_output_bytes": int(max_output_bytes),
            }
        ).encode()
        if len(job) > 32 * 1024:  # must fit in the pipe buffer, so that writing can never block
            raise ValueError("Sandbox arguments are too large.")
        deadline = time.monotonic() + wall_seconds
        process = subprocess.Popen(  # noqa: S603 - fixed argv, no shell
            [sys.executable, "-I", "-B", str(RUNNER)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            env={},
            cwd="/",
            pass_fds=(fd,),
            start_new_session=True,
        )
    finally:
        os.close(fd)
    try:
        assert process.stdin is not None
        try:
            process.stdin.write(job)
            process.stdin.close()
        except BrokenPipeError:
            pass
        # Allow a little room for the envelope around the result.
        output = _collect(process, deadline, max_output_bytes + 4096)
    finally:
        # Also reaps anything left in the child's process group.
        _kill(process)
        process.wait()
        assert process.stdout is not None
        process.stdout.close()

    if process.returncode in (-signal.SIGXCPU, -signal.SIGKILL):
        raise SandboxLimit("The parser used too much processor time or memory.")
    if process.returncode != 0:
        raise ParserError("The parser stopped unexpectedly while reading the file.")
    try:
        reply = json.loads(output)
        ok = reply["ok"]
    except (ValueError, KeyError, TypeError):
        raise ParserError("The parser returned an unreadable result.") from None
    if not ok:
        raise (SandboxLimit if reply.get("kind") == "limit" else ParserError)(str(reply.get("message"))[:300])
    return {"result": reply["result"], "isolation": reply["isolation"]}


def sandbox_status() -> dict[str, bool]:
    """Report which protections this host really provides, for a settings or health page."""
    return run_isolated("selftest.probe", __file__, {}, cpu_seconds=5, wall_seconds=10, memory_mb=256)["isolation"]
