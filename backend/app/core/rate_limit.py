import ipaddress
import time
from collections import defaultdict, deque
from typing import Deque, Dict

from fastapi import HTTPException, Request

from app.core.config import settings


class SlidingWindowRateLimiter:
    def __init__(self, max_requests: int, window_seconds: int, max_keys: int = 10_000):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._last_prune = 0.0

    def _prune(self, now: float) -> None:
        if now - self._last_prune < self.window_seconds and len(self._hits) < self.max_keys:
            return
        self._last_prune = now
        cutoff = now - self.window_seconds
        stale_keys = [k for k, bucket in self._hits.items() if not bucket or bucket[-1] < cutoff]
        for k in stale_keys:
            self._hits.pop(k, None)
        if len(self._hits) >= self.max_keys:
            # Evict oldest buckets first under churn to cap memory
            ordered = sorted(self._hits.items(), key=lambda kv: kv[1][-1] if kv[1] else 0.0)
            for k, _ in ordered[: len(self._hits) - self.max_keys + 1]:
                self._hits.pop(k, None)

    def check(self, key: str) -> None:
        if settings.is_test_runtime:
            return
        now = time.monotonic()
        self._prune(now)
        bucket = self._hits[key]
        cutoff = now - self.window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            retry_after = max(1, int(self.window_seconds - (now - bucket[0])))
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please wait a moment and try again.",
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now)


auth_rate_limiter = SlidingWindowRateLimiter(max_requests=20, window_seconds=60)
demo_rate_limiter = SlidingWindowRateLimiter(max_requests=20, window_seconds=60)
demo_op_rate_limiter = SlidingWindowRateLimiter(max_requests=15, window_seconds=60)
ai_rate_limiter = SlidingWindowRateLimiter(max_requests=30, window_seconds=60)
upload_rate_limiter = SlidingWindowRateLimiter(max_requests=15, window_seconds=60)
export_rate_limiter = SlidingWindowRateLimiter(max_requests=15, window_seconds=60)


def _valid_ip(candidate: str) -> str | None:
    raw = candidate.strip()
    if not raw:
        return None
    try:
        return str(ipaddress.ip_address(raw))
    except ValueError:
        return None


def client_ip(request: Request) -> str:
    # Prefer platform-verified headers on Vercel before generic proxy headers
    for header_name in ("x-vercel-forwarded-for", "x-real-ip"):
        val = request.headers.get(header_name, "")
        if val:
            ip = _valid_ip(val.split(",")[-1])
            if ip:
                return ip
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        # Use rightmost entry appended by the nearest trusted proxy hop
        ip = _valid_ip(forwarded.split(",")[-1])
        if ip:
            return ip
    if request.client and request.client.host:
        return _valid_ip(request.client.host) or "unknown"
    return "unknown"
