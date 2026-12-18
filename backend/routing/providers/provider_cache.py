"""Short-lived provider caches and protection against repeated 429 requests."""

from datetime import datetime, timezone
from email.message import Message
from email.utils import parsedate_to_datetime
from hashlib import sha256

from django.core.cache import cache


def cache_key(namespace: str, *parts: object) -> str:
    digest = sha256(repr(parts).encode()).hexdigest()
    return f"routeguard:{namespace}:{digest}"


def is_rate_limited(provider: str, credential: str = "") -> bool:
    return bool(cache.get(cache_key("rate-limit", provider, credential)))


def remember_rate_limit(provider: str, headers: Message | None, credential: str = "") -> None:
    # Honor Retry-After when supplied. Without it, pause requests for a minute.
    delay = 60
    retry_after = headers.get("Retry-After") if headers else None
    if retry_after:
        try:
            delay = int(retry_after)
        except ValueError:
            try:
                until = parsedate_to_datetime(retry_after)
                if until.tzinfo is not None:
                    delay = int((until - datetime.now(timezone.utc)).total_seconds()) + 1
            except (TypeError, ValueError, OverflowError):
                pass
    cache.set(cache_key("rate-limit", provider, credential), True, timeout=max(1, delay))
