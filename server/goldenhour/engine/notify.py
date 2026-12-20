"""Outgoing SMS and the closed-case log. Both run on the I/O thread pool."""

from __future__ import annotations

import base64
import json
import logging
import threading
import urllib.request
from collections.abc import Iterable
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)


class SmsGateway:
    """One-way SMS through SMS Gateway for Android (sms-gate.app).

    Only numbers on the allow-list (the team's own phones) are ever messaged. Anything else
    is dropped and logged. With SMS off, the text is only logged.
    """

    def __init__(
        self,
        url: str = "",
        user: str = "",
        password: str = "",
        allowlist: Iterable[str] = (),
        enabled: bool = False,
        timeout_s: float = 5.0,
    ) -> None:
        self.url = url
        self.allowlist = frozenset(n.strip() for n in allowlist if n.strip())
        self.enabled = enabled
        self.timeout_s = timeout_s
        token = base64.b64encode(f"{user}:{password}".encode()).decode()
        self._auth = f"Basic {token}"

    @property
    def online(self) -> bool:
        return self.enabled and bool(self.url)

    def send(self, numbers: Iterable[str], text: str) -> list[str]:
        try:
            return self._send(numbers, text)
        except Exception:
            log.exception("SMS: sending failed")
            return []

    def _send(self, numbers: Iterable[str], text: str) -> list[str]:
        wanted = set(numbers)
        allowed = sorted(n for n in wanted if n in self.allowlist and not never_text(n))
        if len(allowed) < len(wanted):
            log.warning("SMS: %d number(s) not on the team allow-list were skipped", len(wanted) - len(allowed))
        if not allowed:
            return []
        if not self.online:
            log.info("[SMS off] would text %d phone(s): %s", len(allowed), text)
            return []
        body = json.dumps({"message": text, "phoneNumbers": allowed}).encode()
        req = urllib.request.Request(
            self.url,
            data=body,
            method="POST",
            headers={"Content-Type": "application/json", "Authorization": self._auth},
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
                resp.read()
            return allowed
        except OSError as exc:
            log.warning("SMS gateway unreachable: %s", exc)
            return []


EMERGENCY_NUMBERS = frozenset({"100", "101", "102", "108", "112", "1033", "1073", "1091", "1098"})


def never_text(number: str) -> bool:
    """Emergency and other short numbers are never texted, even if put on the allow-list."""
    digits = "".join(ch for ch in number if ch.isdigit())
    return len(digits) < 10 or digits in EMERGENCY_NUMBERS


class CaseLog:
    """Append-only JSON-lines file of closed cases, for the response-time numbers."""

    # leaf lock, shared by every instance: each visitor's world has its own log object, and
    # all of them append to the same file
    _lock = threading.Lock()

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)

    def write(self, record: dict[str, Any]) -> None:
        line = json.dumps(record, ensure_ascii=False)
        with self._lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.path, "a", encoding="utf-8") as f:
                f.write(line + "\n")
