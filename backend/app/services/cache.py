"""Redis helpers: catalog cache and fixed-window rate limiting (both degrade gracefully without Redis)."""

from __future__ import annotations

import json
import logging
import time
from collections import defaultdict
from typing import Any

from fastapi import HTTPException, Request, status

from app.core.config import settings

log = logging.getLogger(__name__)
_client = None
_disabled = False
_memory_counters: dict[str, int] = defaultdict(int)


def redis_client():
    global _client, _disabled
    if _disabled:
        return None
    if _client is None:
        try:
            import redis

            _client = redis.Redis.from_url(settings.redis_url, socket_connect_timeout=1, socket_timeout=1)
            _client.ping()
        except Exception:
            log.warning("Redis unavailable; cache and rate limits fall back to memory")
            _client, _disabled = None, True
    return _client


def cache_get(key: str) -> Any | None:
    r = redis_client()
    if r is None:
        return None
    try:
        raw = r.get(key)
        return json.loads(raw) if raw else None
    except Exception:
        return None


def cache_set(key: str, value: Any, ttl: int) -> None:
    r = redis_client()
    if r is None:
        return
    try:
        r.setex(key, ttl, json.dumps(value, default=str))
    except Exception:
        pass


def cache_bump(namespace: str) -> None:
    """Invalidate a namespace by bumping its version counter."""
    r = redis_client()
    if r is None:
        return
    try:
        r.incr(f"ver:{namespace}")
    except Exception:
        pass


def cache_version(namespace: str) -> int:
    r = redis_client()
    if r is None:
        return 0
    try:
        return int(r.get(f"ver:{namespace}") or 0)
    except Exception:
        return 0


def hit_rate_limit(bucket: str, limit: int, window: int = 60) -> bool:
    """Returns True when the limit is exceeded."""
    slot = int(time.time() // window)
    key = f"rl:{bucket}:{slot}"
    r = redis_client()
    if r is None:
        _memory_counters[key] += 1
        return _memory_counters[key] > limit
    try:
        pipe = r.pipeline()
        pipe.incr(key)
        pipe.expire(key, window + 1)
        count, _ = pipe.execute()
        return int(count) > limit
    except Exception:
        return False


def rate_limit(name: str, limit_attr: str):
    def dependency(request: Request):
        ip = request.client.host if request.client else "unknown"
        if hit_rate_limit(f"{name}:{ip}", getattr(settings, limit_attr)):
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Juda ko'p so'rov. Birozdan so'ng urinib ko'ring.")

    return dependency


def reset_memory_counters() -> None:
    _memory_counters.clear()
