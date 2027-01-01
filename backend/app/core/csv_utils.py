"""Shared CSV formula neutralization and SQL LIKE escaping helpers."""


def csv_safe(value: object) -> str:
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def escape_like(term: str) -> str:
    """Escapes backslash, percent, and underscore for SQL LIKE with escape='\\'."""
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
