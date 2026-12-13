"""First-aid cards, loaded from a file.

The engine never writes advice itself: it only picks the card for a severity and language.
A card set with no "checked_by" is served with draft=True, and the app shows a draft badge.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

DEFAULT_PATH = Path(__file__).resolve().parent.parent / "data" / "first_aid_cards.json"


class FirstAidCards:
    def __init__(self, data: dict[str, Any]) -> None:
        self._data = data

    @classmethod
    def load(cls, path: Path | str = DEFAULT_PATH) -> FirstAidCards:
        with open(path, encoding="utf-8") as f:
            return cls(json.load(f))

    load_default = load

    def get(self, severity: str, lang: str = "en") -> dict[str, Any]:
        cards = self._data["cards"]
        if severity not in cards:
            raise ValueError(f"severity must be one of {', '.join(cards)}")
        by_lang = cards[severity]
        card = by_lang.get(lang)
        fallback = card is None
        if fallback:
            card = by_lang["en"]
        return {
            "severity": severity,
            "lang": "en" if fallback else lang,
            "fallback": fallback,
            "title": card["title"],
            "steps": card["steps"],
            "source": self._data.get("source"),
            "checked_by": self._data.get("checked_by"),
            "draft": not self._data.get("checked_by"),
        }
