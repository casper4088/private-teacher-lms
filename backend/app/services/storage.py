"""Object storage abstraction: MinIO/S3 in production, local filesystem for dev/tests.

Files are never exposed by a permanent public link: clients only get short-lived
presigned URLs (MinIO) or HMAC-signed URLs served by the API (local backend).
"""

from __future__ import annotations

import io
import shutil
from datetime import timedelta
from pathlib import Path
from typing import BinaryIO, Protocol
from urllib.parse import quote

from app.core.config import settings
from app.core.security import sign_file_url


class Storage(Protocol):
    def put_file(self, key: str, path: str | Path, content_type: str | None = None) -> None: ...
    def put_bytes(self, key: str, data: bytes, content_type: str | None = None) -> None: ...
    def put_stream(self, key: str, stream: BinaryIO, content_type: str | None = None) -> int: ...
    def get_bytes(self, key: str) -> bytes: ...
    def download(self, key: str, dest: str | Path) -> None: ...
    def exists(self, key: str) -> bool: ...
    def delete_prefix(self, prefix: str) -> None: ...
    def presigned_url(self, key: str, expires_minutes: int | None = None, download_name: str | None = None) -> str: ...


class LocalStorage:
    def __init__(self, root: str):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if not str(p).startswith(str(self.root.resolve())):
            raise ValueError("invalid key")
        return p

    def put_file(self, key, path, content_type=None):
        dest = self._path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, dest)

    def put_bytes(self, key, data, content_type=None):
        dest = self._path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)

    def put_stream(self, key, stream, content_type=None):
        dest = self._path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open("wb") as f:
            shutil.copyfileobj(stream, f)
        return dest.stat().st_size

    def get_bytes(self, key):
        return self._path(key).read_bytes()

    def download(self, key, dest):
        shutil.copyfile(self._path(key), dest)

    def exists(self, key):
        return self._path(key).exists()

    def delete_prefix(self, prefix):
        p = self._path(prefix)
        if p.is_dir():
            shutil.rmtree(p)
        elif p.exists():
            p.unlink()

    def local_path(self, key: str) -> Path:
        return self._path(key)

    def presigned_url(self, key, expires_minutes=None, download_name=None):
        exp, sig = sign_file_url(key, (expires_minutes or settings.presigned_minutes) * 60)
        url = f"{settings.public_api_url}{settings.api_prefix}/files/{quote(key)}?exp={exp}&sig={sig}"
        if download_name:
            url += f"&name={quote(download_name)}"
        return url


class MinioStorage:
    def __init__(self):
        from minio import Minio

        self.bucket = settings.minio_bucket
        self.client = Minio(
            settings.minio_endpoint,
            access_key=settings.minio_access_key,
            secret_key=settings.minio_secret_key,
            secure=settings.minio_secure,
        )
        # A second client pointed at the browser-reachable host signs URLs for clients.
        public = settings.minio_public_endpoint or settings.minio_endpoint
        self.public_client = Minio(
            public,
            access_key=settings.minio_access_key,
            secret_key=settings.minio_secret_key,
            secure=settings.minio_secure if settings.minio_public_secure is None else settings.minio_public_secure,
            region="us-east-1",  # avoids a network round-trip to discover the region when signing
        )
        if not self.client.bucket_exists(self.bucket):
            self.client.make_bucket(self.bucket)

    def put_file(self, key, path, content_type=None):
        self.client.fput_object(self.bucket, key, str(path), content_type=content_type or "application/octet-stream")

    def put_bytes(self, key, data, content_type=None):
        self.client.put_object(
            self.bucket, key, io.BytesIO(data), len(data), content_type=content_type or "application/octet-stream"
        )

    def put_stream(self, key, stream, content_type=None):
        result = self.client.put_object(
            self.bucket, key, stream, length=-1, part_size=10 * 1024 * 1024,
            content_type=content_type or "application/octet-stream",
        )
        stat = self.client.stat_object(self.bucket, result.object_name)
        return stat.size or 0

    def get_bytes(self, key):
        resp = self.client.get_object(self.bucket, key)
        try:
            return resp.read()
        finally:
            resp.close()
            resp.release_conn()

    def download(self, key, dest):
        self.client.fget_object(self.bucket, key, str(dest))

    def exists(self, key):
        from minio.error import S3Error

        try:
            self.client.stat_object(self.bucket, key)
            return True
        except S3Error:
            return False

    def delete_prefix(self, prefix):
        from minio.deleteobjects import DeleteObject

        objs = [DeleteObject(o.object_name) for o in self.client.list_objects(self.bucket, prefix=prefix, recursive=True)]
        if objs:
            for _ in self.client.remove_objects(self.bucket, objs):
                pass

    def presigned_url(self, key, expires_minutes=None, download_name=None):
        headers = None
        if download_name:
            headers = {"response-content-disposition": f"attachment; filename*=UTF-8''{quote(download_name)}"}
        return self.public_client.presigned_get_object(
            self.bucket, key, expires=timedelta(minutes=expires_minutes or settings.presigned_minutes),
            response_headers=headers,
        )


_storage: Storage | None = None


def get_storage() -> Storage:
    global _storage
    if _storage is None:
        _storage = MinioStorage() if settings.storage_backend == "minio" else LocalStorage(settings.local_storage_dir)
    return _storage


def set_storage(storage: Storage | None) -> None:
    global _storage
    _storage = storage
