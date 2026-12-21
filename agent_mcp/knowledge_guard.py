"""ACL для графа знаний: запрет доступа к заметкам с is_private=1 (для MCP)."""
from __future__ import annotations

import re
import sqlite3
from collections import deque
from typing import Iterable

FORBIDDEN_ROOT_NORM = "forbidden"


class KnowledgeForbidden(PermissionError):
    """Запрошенная заметка закрыта ACL."""


def normalize_title(title: str) -> str:
    return re.sub(r"\s+", " ", (title or "").strip()).casefold()


def ensure_schema(conn: sqlite3.Connection) -> None:
    """Добавить is_private и один раз перенести старое дерево forbidden → флаг."""
    cols = {
        str(row[1])
        for row in conn.execute("PRAGMA table_info(knowledge_notes)").fetchall()
    }
    if not cols or "is_private" in cols:
        return

    conn.execute(
        "ALTER TABLE knowledge_notes ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0"
    )
    root = conn.execute(
        """
        SELECT id FROM knowledge_notes WHERE title_norm = ?
        """,
        (FORBIDDEN_ROOT_NORM,),
    ).fetchone()
    if root:
        blocked_ids: set[int] = {int(root["id"])}
        queue: deque[int] = deque([int(root["id"])])
        while queue:
            source_id = queue.popleft()
            links = conn.execute(
                """
                SELECT target_id
                FROM knowledge_links
                WHERE source_id = ? AND target_id IS NOT NULL
                """,
                (source_id,),
            ).fetchall()
            for link in links:
                target_id = int(link["target_id"])
                if target_id not in blocked_ids:
                    blocked_ids.add(target_id)
                    queue.append(target_id)
        conn.executemany(
            "UPDATE knowledge_notes SET is_private = 1 WHERE id = ?",
            [(note_id,) for note_id in blocked_ids],
        )
    conn.commit()


def forbidden_sets(conn: sqlite3.Connection) -> tuple[frozenset[int], frozenset[str]]:
    """Вернуть (id заметок, title_norm) с is_private=1."""
    ensure_schema(conn)
    rows = conn.execute(
        """
        SELECT id, title_norm
        FROM knowledge_notes
        WHERE is_private = 1
        """
    ).fetchall()
    return (
        frozenset(int(r["id"]) for r in rows),
        frozenset(str(r["title_norm"]) for r in rows),
    )


def is_forbidden(
    conn: sqlite3.Connection,
    *,
    note_id: int | None = None,
    title: str | None = None,
    blocked_ids: frozenset[int] | None = None,
    blocked_norms: frozenset[str] | None = None,
) -> bool:
    ids, norms = (
        (blocked_ids, blocked_norms)
        if blocked_ids is not None and blocked_norms is not None
        else forbidden_sets(conn)
    )
    if note_id is not None and int(note_id) in ids:
        return True
    if title is not None and normalize_title(title) in norms:
        return True
    return False


def assert_note_allowed(
    conn: sqlite3.Connection,
    *,
    note_id: int | None = None,
    title: str | None = None,
) -> None:
    if is_forbidden(conn, note_id=note_id, title=title):
        raise KnowledgeForbidden("Доступ к этой заметке запрещён")


def filter_note_ids(note_ids: Iterable[int], blocked_ids: frozenset[int]) -> list[int]:
    return [int(n) for n in note_ids if int(n) not in blocked_ids]


def note_is_blocked_row(row, blocked_ids: frozenset[int], blocked_norms: frozenset[str]) -> bool:
    if row is None:
        return False
    keys = row.keys() if hasattr(row, "keys") else None
    if keys is not None:
        if "id" in keys and row["id"] is not None and int(row["id"]) in blocked_ids:
            return True
        if "title_norm" in keys and row["title_norm"] in blocked_norms:
            return True
        if "title" in keys and normalize_title(row["title"]) in blocked_norms:
            return True
        if "is_private" in keys and int(row["is_private"] or 0) == 1:
            return True
    elif isinstance(row, dict):
        if row.get("id") is not None and int(row["id"]) in blocked_ids:
            return True
        if row.get("title_norm") in blocked_norms:
            return True
        if normalize_title(row.get("title") or "") in blocked_norms:
            return True
        if int(row.get("is_private") or 0) == 1:
            return True
    return False
