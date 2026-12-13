"""Severity from fixed rules.

No model and no generated text: the same answers always give the same result, so a doctor
can check this table once. The version string goes into every case's log.
"""

from __future__ import annotations

from dataclasses import dataclass

from .models import Cap, Severity

RULES_VERSION = "triage v0.1 (draft, to be checked by [doctor])"


@dataclass(frozen=True, slots=True)
class Answers:
    """The four yes/no questions on the report screen. None means "don't know"."""

    awake: bool | None = None
    breathing: bool | None = None
    heavy_bleeding: bool | None = None
    trapped: bool | None = None


def triage(a: Answers) -> tuple[Severity, Cap, list[str]]:
    """Returns (severity, what the hospital must have, notes for the operator)."""
    needs = Cap(0)
    flags: list[str] = []
    unknown = all(v is None for v in (a.awake, a.breathing, a.heavy_bleeding, a.trapped))

    if a.breathing is False or a.awake is False:
        severity = Severity.CRITICAL
        needs |= Cap.TRAUMA_TEAM | Cap.ICU | Cap.CT
        if a.awake is False:
            needs |= Cap.NEURO
    elif unknown:
        severity = Severity.CRITICAL
        needs |= Cap.TRAUMA_TEAM | Cap.ICU | Cap.CT
        flags.append("No answers yet: treated as critical until someone checks")
    elif a.heavy_bleeding or a.trapped:
        severity = Severity.SERIOUS
        needs |= Cap.TRAUMA_TEAM
    else:
        severity = Severity.MINOR

    if a.heavy_bleeding:
        needs |= Cap.BLOOD
    if a.trapped:
        needs |= Cap.ORTHO
        flags.append("Trapped: may need cutting tools (fire service)")
    return severity, needs, flags
