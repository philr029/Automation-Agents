"""Shared, hostile-input-safe helpers used by the parsers.

Everything here assumes the input was crafted by an attacker: sizes are capped, control and
bidirectional-override characters are stripped, and no value is ever evaluated.
"""

from __future__ import annotations

import csv
import io
import ipaddress
import json
import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any, BinaryIO

MAX_FIELD = 1024
MAX_CSV_FIELD = 1024 * 1024
MAX_CSV_COLUMNS = 512
MAX_FLAT_KEYS = 256


class ParseFailure(Exception):
    """The input cannot be parsed. The message is safe to show: it never quotes file content."""


# C0/C1 controls plus zero-width and bidirectional overrides that can disguise displayed text.
_UNSAFE = re.compile("[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]")
_SURROGATES = re.compile("[\ud800-\udfff]")


def clean(value: Any, limit: int = MAX_FIELD) -> str | None:
    """Return a bounded, display-safe single-line string, or None when there is no value."""
    if value is None:
        return None
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, dict | list):
        try:
            value = json.dumps(value, default=str)
        except (ValueError, RecursionError):
            return None
    text = str(value)[: limit * 2]
    text = _SURROGATES.sub("\ufffd", _UNSAFE.sub(" ", text.replace("\n", " ").replace("\r", " "))).strip()
    if not text or text in {"-", "null", "N/A"}:
        return None
    return text if len(text) <= limit else text[: limit - 1] + "\u2026"


def read_bounded(source: bytes | BinaryIO, max_bytes: int) -> bytes:
    data = source if isinstance(source, bytes) else source.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ParseFailure(f"The file is larger than the {max_bytes // (1024 * 1024) or 1} MB limit.")
    if not data.strip(b"\x00 \t\r\n"):
        raise ParseFailure("The file is empty.")
    return data


def decode(data: bytes) -> tuple[str, str | None]:
    """Decode text, honouring a BOM. Returns (text, warning)."""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16", "replace"), None
    if data.startswith(b"\xef\xbb\xbf"):
        data = data[3:]
    try:
        return data.decode("utf-8"), None
    except UnicodeDecodeError:
        return data.decode("utf-8", "replace"), "Some bytes were not valid UTF-8 and were replaced."


def load_json(text: str) -> Any:
    try:
        return json.loads(text, parse_constant=lambda _c: None)
    except RecursionError:
        raise ParseFailure("The JSON is nested too deeply.") from None
    except ValueError:
        raise ParseFailure("The file is not valid JSON.") from None


def json_records(doc: Any) -> list[Any]:
    """Find the record list in a JSON export (bare list, Graph 'value', or a common wrapper)."""
    if isinstance(doc, list):
        return doc
    if isinstance(doc, dict):
        for key in ("value", "records", "Records", "events", "Events", "data", "results", "Results"):
            if isinstance(doc.get(key), list):
                return doc[key]
        return [doc]
    raise ParseFailure("The JSON does not contain any records.")


def csv_dicts(text: str, problems: list[str]) -> Iterator[tuple[int, dict[str, str] | None]]:
    """Yield (line number, row). A row that cannot be read yields None instead of raising."""
    csv.field_size_limit(MAX_CSV_FIELD)
    head = text[:4096].split("\n", 1)[0]
    delimiter = max(",;\t", key=head.count)
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)
    header: list[str] | None = None
    while True:
        try:
            row = next(reader)
        except StopIteration:
            return
        except csv.Error:
            if "Some CSV rows were malformed." not in problems:
                problems.append("Some CSV rows were malformed.")
            yield reader.line_num, None
            continue
        if not row or not any(cell.strip() for cell in row):
            continue
        if header is None:
            if len(row) > MAX_CSV_COLUMNS:
                raise ParseFailure("The CSV has too many columns.")
            header = [clean(cell, 128) or f"column{i}" for i, cell in enumerate(row)]
            continue
        yield reader.line_num, dict(zip(header, row, strict=False))


def norm_key(key: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(key).lower())


def flatten(record: dict[str, Any], depth: int = 4) -> dict[str, Any]:
    """Flatten nested dicts to dotted keys, bounded in depth and count. Lists are kept as values."""
    out: dict[str, Any] = {}

    def walk(node: dict[str, Any], prefix: str, left: int) -> None:
        for key, value in node.items():
            if len(out) >= MAX_FLAT_KEYS:
                return
            name = f"{prefix}{str(key)[:128]}"
            if isinstance(value, dict) and left > 0:
                walk(value, name + ".", left - 1)
            else:
                out[name] = value

    walk(record, "", depth)
    return out


class Lookup:
    """Case- and punctuation-insensitive access to a record's fields."""

    def __init__(self, record: dict[str, Any]):
        self.data: dict[str, Any] = {}
        for key, value in record.items():
            self.data.setdefault(norm_key(key), value)

    def raw(self, *names: str) -> Any:
        for name in names:
            value = self.data.get(norm_key(name))
            if value is not None and value != "":
                return value
        return None

    def get(self, *names: str, limit: int = MAX_FIELD) -> str | None:
        for name in names:
            value = clean(self.data.get(norm_key(name)), limit)
            if value is not None:
                return value
        return None

    def has(self, *names: str) -> bool:
        return any(norm_key(name) in self.data for name in names)


def parse_ip(value: Any) -> str | None:
    """Return a canonical IP, accepting 'ip:port' and '[v6]:port'. Anything else is None."""
    if not isinstance(value, str):
        return None
    text = value.strip()[:80]
    if text.startswith("["):
        text = text[1:].split("]", 1)[0]
    elif text.count(":") == 1:
        text = text.split(":", 1)[0]
    try:
        ip = ipaddress.ip_address(text.split("%", 1)[0])
    except ValueError:
        return None
    mapped = getattr(ip, "ipv4_mapped", None)
    return str(mapped or ip)


_US_FORMATS = ("%m/%d/%Y %I:%M:%S %p", "%m/%d/%Y %H:%M:%S", "%m/%d/%Y %I:%M %p", "%m/%d/%Y %H:%M",
               "%m/%d/%Y, %I:%M:%S %p", "%m/%d/%Y")
_FRACTION = re.compile(r"(\.\d{6})\d+")
AMBIGUOUS_DATE = "Slash-separated dates were read as month/day/year."
NAIVE_TIME = "Timestamps without a time zone were read as UTC."


def parse_time(value: Any, notes: set[str] | None = None) -> datetime | None:
    """Parse ISO 8601, epoch (s/ms/us/ns) or US-style timestamps to UTC. Never raises."""
    if value is None or isinstance(value, bool):
        return None
    try:
        if isinstance(value, int | float) or (
            isinstance(value, str) and re.fullmatch(r"\d{9,19}(\.\d{1,9})?", value.strip())
        ):
            number = float(value)
            while number > 1e11:
                number /= 1000
            result = datetime.fromtimestamp(number, UTC)
        elif isinstance(value, str):
            text = value.strip()[:64]
            if "/" in text[:6]:
                for fmt in _US_FORMATS:
                    try:
                        result = datetime.strptime(text, fmt).replace(tzinfo=UTC)
                        break
                    except ValueError:
                        continue
                else:
                    return None
                if notes is not None:
                    notes.update((AMBIGUOUS_DATE, NAIVE_TIME))
            else:
                text = _FRACTION.sub(r"\1", text.removesuffix(" UTC"))
                result = datetime.fromisoformat(text)
                if result.tzinfo is None:
                    if notes is not None and not value.strip().endswith("UTC"):
                        notes.add(NAIVE_TIME)
                    result = result.replace(tzinfo=UTC)
                result = result.astimezone(UTC)
        else:
            return None
    except (ValueError, OverflowError, OSError):
        return None
    return result if 1990 <= result.year <= 2100 else None


def utcnow() -> datetime:
    return datetime.now(UTC)


def days_between(later: datetime, earlier: datetime) -> int:
    return (later - earlier) // timedelta(days=1)


def safe_url(value: Any) -> str | None:
    """Only plain http(s) URLs may reach the interface."""
    text = clean(value, 2048)
    if text and re.match(r"https?://[^\s\"'<>]+$", text, re.I):
        return text
    return None


def truthy(value: Any) -> bool | None:
    """Interpret an exported yes/no field; None when it is absent or unrecognised."""
    if isinstance(value, bool):
        return value
    text = norm_key(str(value)) if value is not None else ""
    if text in {"true", "yes", "1", "enabled", "registered", "capable", "compliant"}:
        return True
    if text in {"false", "no", "0", "disabled", "notregistered", "notcapable", "noncompliant", "notcompliant"}:
        return False
    return None
