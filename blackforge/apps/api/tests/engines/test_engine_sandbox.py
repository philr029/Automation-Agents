import os
import time

import pytest

from blackforge.engines import ParserError, SandboxLimit, SandboxTimeout, run_isolated, sandbox_status


@pytest.fixture
def sample(tmp_path):
    path = tmp_path / "input.bin"
    path.write_bytes(b"hello")
    return path


def run(entry, path, args=None, **limits):
    defaults = {"cpu_seconds": 5, "wall_seconds": 10, "memory_mb": 256}
    return run_isolated(entry, path, args, **{**defaults, **limits})


def test_child_has_no_environment_writes_or_network(sample, monkeypatch):
    monkeypatch.setenv("SECRET_TOKEN", "do-not-leak")
    reply = run("selftest.probe", sample)
    result = reply["result"]
    assert result["bytes"] == 5
    assert "SECRET_TOKEN" not in result["env"]
    assert set(result["env"]) <= {"LC_CTYPE"}  # Python may set this itself
    assert result["writable"] is False
    assert (result["nofile"], result["core"]) == (64, 0)
    assert reply["isolation"]["rlimits"] is True
    if reply["isolation"]["network"]:
        assert result["route"] is False
        assert set(result["interfaces"]) <= {"lo"}


def test_status_reports_both_protections():
    assert set(sandbox_status()) == {"network", "rlimits"}


def test_wall_timeout_kills_the_child(sample):
    start = time.monotonic()
    with pytest.raises(SandboxTimeout):
        run("selftest.sleep", sample, wall_seconds=0.7)
    assert time.monotonic() - start < 5


def test_cpu_limit(sample):
    with pytest.raises(SandboxLimit):
        run("selftest.spin", sample, cpu_seconds=1)


def test_memory_limit(sample):
    with pytest.raises(SandboxLimit, match="memory"):
        run("selftest.allocate", sample)


def test_output_limit(sample):
    with pytest.raises(SandboxLimit, match="too large"):
        run("selftest.output", sample, {"size": 100_000}, max_output_bytes=50_000)


def test_crash_and_unsafe_errors_do_not_leak(sample):
    with pytest.raises(ParserError):
        run("selftest.crash", sample)
    with pytest.raises(ParserError) as error:
        run("selftest.error", sample)
    assert "secret" not in str(error.value)
    with pytest.raises(ParserError, match="A safe message"):
        run("selftest.error", sample, {"safe": True})


@pytest.mark.parametrize("entry", ["os.system", "logs.parse_log", "../evil", ""])
def test_only_allowlisted_entries(sample, entry):
    with pytest.raises(ValueError, match="Unknown parser"):
        run(entry, sample)


def test_only_regular_files(tmp_path, sample):
    link = tmp_path / "link"
    link.symlink_to(sample)
    fifo = tmp_path / "fifo"
    os.mkfifo(fifo)
    for path in (link, fifo, tmp_path, tmp_path / "missing"):
        with pytest.raises(ParserError):
            run("selftest.probe", path)
