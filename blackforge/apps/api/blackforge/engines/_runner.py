"""Child process for sandbox.run_isolated. Started by path with ``python -I``; not an API.

Order matters: the job is read and the network and resource limits are applied *before* any
parser module is imported or a single byte of the untrusted file is read.
"""

from __future__ import annotations

import ctypes
import importlib
import importlib.util
import json
import os
import resource
import sys

# The only code that may be asked to touch an untrusted file.
ENTRIES: dict[str, tuple[str, str]] = {
    "logs.parse": ("logs", "sandbox_entry"),
    "pcap.summarise": ("pcap", "sandbox_entry"),
    "msft.normalise": ("msft", "sandbox_entry"),
    "selftest.probe": ("_selftest", "probe"),
    "selftest.spin": ("_selftest", "spin"),
    "selftest.sleep": ("_selftest", "sleep"),
    "selftest.allocate": ("_selftest", "allocate"),
    "selftest.output": ("_selftest", "output"),
    "selftest.crash": ("_selftest", "crash"),
    "selftest.error": ("_selftest", "error"),
}

CLONE_NEWUSER = 0x10000000
CLONE_NEWNET = 0x40000000
PR_SET_NO_NEW_PRIVS = 38


def remove_network() -> bool:
    try:
        libc = ctypes.CDLL(None, use_errno=True)
        libc.prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)
        return libc.unshare(CLONE_NEWUSER | CLONE_NEWNET) == 0
    except (OSError, AttributeError):
        return False


def apply_limits(cpu_seconds: int, memory_mb: int) -> bool:
    memory = memory_mb * 1024 * 1024
    wanted = [
        (resource.RLIMIT_CORE, 0, 0),
        (resource.RLIMIT_FSIZE, 0, 0),
        (resource.RLIMIT_NOFILE, 64, 64),
        (resource.RLIMIT_NPROC, 0, 0),
        (resource.RLIMIT_CPU, cpu_seconds, cpu_seconds + 1),
        (resource.RLIMIT_AS, memory, memory),
    ]
    complete = True
    for which, soft, hard in wanted:
        try:
            current = resource.getrlimit(which)[1]
            if current != resource.RLIM_INFINITY:
                hard = min(hard, current)
                soft = min(soft, hard)
            resource.setrlimit(which, (soft, hard))
        except (OSError, ValueError):
            complete = False
    return complete


def load(module: str):
    """Load the engines package by path so the surrounding application is never imported."""
    here = os.path.dirname(os.path.abspath(__file__))
    name = "blackforge_engines_sandboxed"
    spec = importlib.util.spec_from_file_location(
        name, os.path.join(here, "__init__.py"), submodule_search_locations=[here]
    )
    package = importlib.util.module_from_spec(spec)
    sys.modules[name] = package
    spec.loader.exec_module(package)
    return importlib.import_module(f"{name}.{module}"), importlib.import_module(f"{name}._common")


def main() -> int:
    job = json.loads(sys.stdin.buffer.read())
    # Keep the real stdout private so nothing a library prints can corrupt the result.
    out = os.dup(1)
    null = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2):
        os.dup2(null, fd)

    isolation = {"network": remove_network(), "rlimits": apply_limits(job["cpu_seconds"], job["memory_mb"])}
    cap = job["max_output_bytes"]

    def reply(body: dict) -> bytes:
        return json.dumps({**body, "isolation": isolation}, separators=(",", ":")).encode()

    failure: type[BaseException] | None = None
    try:
        module_name, function = ENTRIES[job["entry"]]
        module, common = load(module_name)
        failure = common.ParseFailure
        with os.fdopen(job["fd"], "rb") as handle:
            result = getattr(module, function)(handle, job["args"])
        payload = reply({"ok": True, "result": result})
        if len(payload) > cap:
            payload = reply({"ok": False, "kind": "limit", "message": "The parsed result was too large."})
    except MemoryError:
        result = None
        payload = reply({"ok": False, "kind": "limit", "message": "The parser ran out of memory."})
    except RecursionError:
        payload = reply({"ok": False, "kind": "parser", "message": "The file is nested too deeply."})
    except Exception as exc:
        # Only our own ParseFailure text is safe to show; other messages may quote file content.
        if failure is not None and isinstance(exc, failure):
            message = str(exc)
        else:
            message = f"The file could not be parsed ({type(exc).__name__})."
        payload = reply({"ok": False, "kind": "parser", "message": message})
    view = memoryview(payload)
    while view:
        view = view[os.write(out, view) :]
    return 0


if __name__ == "__main__":
    # Skip interpreter teardown: large results make it slow and it can only fail.
    os._exit(main())
