"""Private file storage, and the short-lived links used to reach it.

Uploads go straight from the browser to the API with a signed ticket (Vercel functions cap
request bodies at 4.5 MB). Files are only ever served as attachments.
"""
import asyncio
import hashlib
import hmac
import json
import os
import re
import secrets
import tempfile
import time
from base64 import urlsafe_b64decode, urlsafe_b64encode
from collections.abc import AsyncIterator
from functools import lru_cache
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from .config import settings

# Stored bytes are never executed or rendered; this list limits what is worth keeping.
ALLOWED = {".pcap", ".pcapng", ".cap", ".evtx", ".xml", ".json", ".ndjson", ".jsonl", ".csv", ".tsv", ".log", ".txt", ".md", ".eml", ".msg", ".pdf", ".docx", ".xlsx",
           ".png", ".jpg", ".jpeg", ".gif", ".webp", ".heic", ".zip", ".gz", ".7z", ".tar", ".yaml", ".yml", ".conf", ".cfg", ".ini", ".pem", ".cer", ".crt", ".der", ".raw", ".dd", ".e01", ".mem", ".bin"}
MAGIC = {".pdf": b"%PDF-", ".png": b"\x89PNG", ".jpg": b"\xff\xd8\xff", ".jpeg": b"\xff\xd8\xff", ".gif": b"GIF8", ".zip": b"PK", ".docx": b"PK", ".xlsx": b"PK", ".gz": b"\x1f\x8b", ".evtx": b"ElfFile", ".7z": b"7z\xbc\xaf"}


def safe_name(name: str) -> str:
    name = re.sub(r"[\x00-\x1f\x7f/\\:*?\"<>|\u202a-\u202e\u2066-\u2069]", "_", name).strip(" .")
    stem, ext = os.path.splitext(name)
    return (stem[: 200] + ext[:20]) or "file"


def check_name(name: str) -> str:
    ext = os.path.splitext(name.lower())[1]
    if ext not in ALLOWED: raise HTTPException(422, f"{ext or 'Files without an extension'} cannot be uploaded. Put unusual evidence in a .zip or rename raw data to .bin.")
    return ext


def sign(payload: dict[str, Any], ttl: int) -> str:
    body = urlsafe_b64encode(json.dumps({**payload, "exp": int(time.time()) + ttl, "n": secrets.token_hex(8)}, separators=(",", ":")).encode()).rstrip(b"=")
    mac = hmac.new(settings().signing_key.get_secret_value().encode(), body, hashlib.sha256).digest()
    return f"{body.decode()}.{urlsafe_b64encode(mac).rstrip(b'=').decode()}"


def unsign(token: str, purpose: str) -> dict[str, Any]:
    bad = HTTPException(403, "This link is invalid or has expired")
    try:
        body, _, mac = token.partition(".")
        want = urlsafe_b64encode(hmac.new(settings().signing_key.get_secret_value().encode(), body.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
        if not hmac.compare_digest(mac, want): raise bad
        data = json.loads(urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except (ValueError, UnicodeError): raise bad from None
    if data.get("p") != purpose or data["exp"] < time.time(): raise bad
    return data


async def receive(chunks: AsyncIterator[bytes], limit: int, ext: str) -> tuple[Path, int, str]:
    """Stream to a temporary file, enforcing the limit on bytes actually received."""
    digest, size, head = hashlib.sha256(), 0, b""
    fd, name = tempfile.mkstemp(prefix="bf-")
    path = Path(name)
    try:
        with os.fdopen(fd, "wb") as out:
            async for chunk in chunks:
                size += len(chunk)
                if size > limit: raise HTTPException(413, "This file is larger than the limit for this upload")
                if len(head) < 16: head += chunk[:16]
                digest.update(chunk); out.write(chunk)
        if not size: raise HTTPException(422, "This file is empty")
        if ext in MAGIC and not head.startswith(MAGIC[ext]): raise HTTPException(422, f"The contents of this file do not match its {ext} extension")
        return path, size, digest.hexdigest()
    except BaseException:
        path.unlink(missing_ok=True); raise


class LocalStorage:
    def __init__(self, root: Path): self.root = root
    def _p(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if not p.is_relative_to(self.root.resolve()): raise ValueError("Invalid storage key")
        return p
    async def put(self, key: str, path: Path) -> None:
        import shutil
        target = self._p(key); target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        if target.exists(): raise FileExistsError(key)
        await asyncio.to_thread(shutil.copyfile, path, target); target.chmod(0o400)
    async def fetch(self, key: str, path: Path) -> None:
        import shutil
        await asyncio.to_thread(shutil.copyfile, self._p(key), path)
    async def delete(self, key: str) -> None: self._p(key).unlink(missing_ok=True)
    async def check(self) -> None: self.root.mkdir(parents=True, exist_ok=True)


class R2Storage:
    """Cloudflare R2 through its S3 API. Not exercised against a live bucket yet; see docs/TESTING.md."""
    def __init__(self) -> None:
        import boto3
        from botocore.config import Config
        s = settings()
        self.bucket = s.r2_bucket
        self.s3 = boto3.client("s3", endpoint_url=s.r2_endpoint, aws_access_key_id=s.r2_access_key_id.get_secret_value(), aws_secret_access_key=s.r2_secret_access_key.get_secret_value(),
                               region_name="auto", config=Config(signature_version="s3v4", retries={"max_attempts": 3}))
    async def put(self, key: str, path: Path) -> None:
        # IfNoneMatch refuses to overwrite an existing object.
        def go():
            with path.open("rb") as f: self.s3.put_object(Bucket=self.bucket, Key=key, Body=f, IfNoneMatch="*")
        await asyncio.to_thread(go)
    async def fetch(self, key: str, path: Path) -> None: await asyncio.to_thread(self.s3.download_file, self.bucket, key, str(path))
    async def delete(self, key: str) -> None: await asyncio.to_thread(self.s3.delete_object, Bucket=self.bucket, Key=key)
    async def check(self) -> None: await asyncio.to_thread(self.s3.head_bucket, Bucket=self.bucket)


@lru_cache
def storage() -> LocalStorage | R2Storage:
    return R2Storage() if settings().storage == "r2" else LocalStorage(settings().storage_dir)


def new_key(org_id: str) -> str:
    return f"{org_id}/{time.strftime('%Y/%m')}/{secrets.token_hex(20)}"
