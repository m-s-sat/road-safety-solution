class NotFound(LookupError):
    """No such case, ambulance or hospital."""


class Conflict(RuntimeError):
    """The request no longer fits the case (for example, an offer that already timed out)."""
