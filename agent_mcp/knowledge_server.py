"""MCP-сервер для Графа знаний TimeKeeper.

Читает/пишет SQLite напрямую (TIMEKEEPER_DB), поэтому работает без запущенного UI.
Если задан TIMEKEEPER_URL и приложение доступно — записи дополнительно можно делать через HTTP,
но по умолчанию используется БД рядом с проектом.
"""
from __future__ import annotations

import logging
import os
import re
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from mcp.server.fastmcp import FastMCP

logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from knowledge_guard import (  # noqa: E402
    KnowledgeForbidden,
    assert_note_allowed,
    ensure_schema,
    forbidden_sets,
    is_forbidden,
    normalize_title as guard_normalize_title,
)

DB_PATH = Path(os.environ.get("TIMEKEEPER_DB", str(ROOT / "timekeeper.db")))
WIKILINK_RE = re.compile(r"\[\[\s*([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\s*\]\]")

mcp = FastMCP("timekeeper-knowledge")


def _utc_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _db() -> sqlite3.Connection:
    if not DB_PATH.exists():
        raise RuntimeError(f"База TimeKeeper не найдена: {DB_PATH}")
    conn = sqlite3.connect(str(DB_PATH), timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    ensure_schema(conn)
    return conn


def _normalize_title(title: str) -> str:
    return re.sub(r"\s+", " ", (title or "").strip()).casefold()


def _extract_wikilinks(body: str) -> list[str]:
    seen: set[str] = set()
    titles: list[str] = []
    for match in WIKILINK_RE.finditer(body or ""):
        raw = (match.group(1) or "").strip()
        if not raw:
            continue
        norm = _normalize_title(raw)
        if not norm or norm in seen:
            continue
        seen.add(norm)
        titles.append(re.sub(r"\s+", " ", raw))
    return titles


def _rebuild_links(conn: sqlite3.Connection, note_id: int, body: str) -> None:
    conn.execute("DELETE FROM knowledge_links WHERE source_id = ?", (note_id,))
    for target_title in _extract_wikilinks(body):
        target_norm = _normalize_title(target_title)
        row = conn.execute(
            "SELECT id FROM knowledge_notes WHERE title_norm = ?",
            (target_norm,),
        ).fetchone()
        target_id = row["id"] if row else None
        if target_id == note_id:
            continue
        conn.execute(
            """
            INSERT INTO knowledge_links (source_id, target_title, target_title_norm, target_id)
            VALUES (?, ?, ?, ?)
            """,
            (note_id, target_title, target_norm, target_id),
        )


def _resolve_incoming(conn: sqlite3.Connection, note_id: int, title_norm: str) -> None:
    conn.execute(
        """
        UPDATE knowledge_links
        SET target_id = ?
        WHERE target_title_norm = ? AND (target_id IS NULL OR target_id = ?)
        """,
        (note_id, title_norm, note_id),
    )


def _wikilink_re(title: str, flags: int = re.IGNORECASE) -> re.Pattern[str]:
    esc = re.escape((title or "").strip())
    return re.compile(rf"\[\[\s*{esc}\s*(#[^\]|]*)?(\|[^\]]*)?\s*\]\]", flags)


def _has_wikilink(body: str, title: str) -> bool:
    return bool(_wikilink_re(title).search(body or ""))


def _note_summary(row: sqlite3.Row | dict) -> dict:
    body = row["body"] if "body" in row.keys() else ""
    return {
        "id": row["id"],
        "title": row["title"],
        "out_count": row["out_count"] if "out_count" in row.keys() else None,
        "in_count": row["in_count"] if "in_count" in row.keys() else None,
        "updated_at": row["updated_at"] if "updated_at" in row.keys() else None,
        "created_at": row["created_at"] if "created_at" in row.keys() else None,
        "preview": ((body or "").strip()[:120] or None),
    }


def _fetch_note(conn: sqlite3.Connection, note_id: int) -> dict:
    assert_note_allowed(conn, note_id=note_id)
    blocked_ids, blocked_norms = forbidden_sets(conn)
    row = conn.execute(
        """
        SELECT id, title, title_norm, body, created_at, updated_at
        FROM knowledge_notes WHERE id = ?
        """,
        (note_id,),
    ).fetchone()
    if not row:
        raise ValueError(f"Заметка id={note_id} не найдена")
    outgoing = conn.execute(
        """
        SELECT target_title, target_id
        FROM knowledge_links
        WHERE source_id = ?
        ORDER BY target_title COLLATE NOCASE
        """,
        (note_id,),
    ).fetchall()
    incoming = conn.execute(
        """
        SELECT n.id, n.title
        FROM knowledge_links l
        JOIN knowledge_notes n ON n.id = l.source_id
        WHERE l.target_id = ?
        ORDER BY n.title COLLATE NOCASE
        """,
        (note_id,),
    ).fetchall()
    return {
        "id": row["id"],
        "title": row["title"],
        "title_norm": row["title_norm"],
        "body": row["body"] or "",
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "outgoing": [
            {"title": r["target_title"], "id": r["target_id"]}
            for r in outgoing
            if not (
                (r["target_id"] is not None and int(r["target_id"]) in blocked_ids)
                or guard_normalize_title(r["target_title"]) in blocked_norms
            )
        ],
        "incoming": [
            {"id": r["id"], "title": r["title"]}
            for r in incoming
            if int(r["id"]) not in blocked_ids
        ],
    }


def _resolve_note_id(conn: sqlite3.Connection, note_id: int | None = None, title: str | None = None) -> int:
    if title is not None and is_forbidden(conn, title=title):
        raise KnowledgeForbidden("Доступ к этой заметке запрещён")
    if note_id is not None:
        assert_note_allowed(conn, note_id=note_id)
        row = conn.execute("SELECT id FROM knowledge_notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            raise ValueError(f"Заметка id={note_id} не найдена")
        return int(row["id"])
    needle = (title or "").strip()
    if not needle:
        raise ValueError("Укажите note_id или title")
    exact = conn.execute(
        "SELECT id, title FROM knowledge_notes WHERE title_norm = ?",
        (_normalize_title(needle),),
    ).fetchall()
    if len(exact) == 1:
        assert_note_allowed(conn, note_id=int(exact[0]["id"]), title=exact[0]["title"])
        return int(exact[0]["id"])
    partial = conn.execute(
        """
        SELECT id, title FROM knowledge_notes
        WHERE title LIKE ? COLLATE NOCASE
        ORDER BY title COLLATE NOCASE
        LIMIT 10
        """,
        (f"%{needle}%",),
    ).fetchall()
    blocked_ids, _ = forbidden_sets(conn)
    partial = [r for r in partial if int(r["id"]) not in blocked_ids]
    if len(partial) == 1:
        return int(partial[0]["id"])
    if not partial:
        raise ValueError(f"Заметка «{title}» не найдена")
    titles = ", ".join(r["title"] for r in partial)
    raise ValueError(f"Найдено несколько заметок по «{title}»: {titles}")


def _trim_body(note: dict, max_chars: int | None) -> dict:
    if max_chars is None or max_chars <= 0:
        return note
    body = note.get("body") or ""
    if len(body) <= max_chars:
        return note
    out = dict(note)
    out["body"] = body[:max_chars].rstrip() + "\n\n…[обрезано]"
    out["body_truncated"] = True
    out["body_chars"] = len(body)
    return out


@mcp.tool()
def list_notes(query: str = "", limit: int = 50) -> list:
    """Список заметок графа знаний. Опционально фильтрует по подстроке в названии или тексте."""
    limit = max(1, min(int(limit or 50), 100))
    q = (query or "").strip()
    conn = _db()
    try:
        blocked_ids, _ = forbidden_sets(conn)
        fetch_limit = limit + len(blocked_ids) + 10
        if q:
            like = f"%{q}%"
            rows = conn.execute(
                """
                SELECT n.id, n.title, n.body, n.created_at, n.updated_at,
                       (SELECT COUNT(*) FROM knowledge_links l WHERE l.source_id = n.id) AS out_count,
                       (SELECT COUNT(*) FROM knowledge_links l WHERE l.target_id = n.id) AS in_count
                FROM knowledge_notes n
                WHERE n.title LIKE ? COLLATE NOCASE OR n.body LIKE ? COLLATE NOCASE
                ORDER BY n.updated_at DESC, n.id DESC
                LIMIT ?
                """,
                (like, like, fetch_limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT n.id, n.title, n.body, n.created_at, n.updated_at,
                       (SELECT COUNT(*) FROM knowledge_links l WHERE l.source_id = n.id) AS out_count,
                       (SELECT COUNT(*) FROM knowledge_links l WHERE l.target_id = n.id) AS in_count
                FROM knowledge_notes n
                ORDER BY n.updated_at DESC, n.id DESC
                LIMIT ?
                """,
                (fetch_limit,),
            ).fetchall()
        return [
            _note_summary(r)
            for r in rows
            if int(r["id"]) not in blocked_ids
        ][:limit]
    finally:
        conn.close()


@mcp.tool()
def get_note(
    note_id: int | None = None,
    title: str | None = None,
    max_chars: int = 12000,
) -> dict:
    """Полная заметка по id или названию. max_chars ограничивает body (0 = без обрезки)."""
    conn = _db()
    try:
        nid = _resolve_note_id(conn, note_id=note_id, title=title)
        note = _fetch_note(conn, nid)
        return _trim_body(note, None if max_chars == 0 else max_chars)
    finally:
        conn.close()


@mcp.tool()
def get_graph(include_unresolved: bool = True) -> dict:
    """Снимок графа: узлы и рёбра. Несозданные цели [[ссылок]] — узлы с resolved=false."""
    conn = _db()
    try:
        notes = conn.execute(
            "SELECT id, title, title_norm FROM knowledge_notes ORDER BY title COLLATE NOCASE"
        ).fetchall()
        links = conn.execute(
            """
            SELECT source_id, target_id, target_title, target_title_norm
            FROM knowledge_links
            """
        ).fetchall()

        blocked_ids, blocked_norms = forbidden_sets(conn)
        nodes: list[dict[str, Any]] = []
        node_ids: set[str] = set()
        for note in notes:
            if int(note["id"]) in blocked_ids:
                continue
            nid = f"n:{note['id']}"
            node_ids.add(nid)
            nodes.append(
                {
                    "id": nid,
                    "note_id": note["id"],
                    "title": note["title"],
                    "resolved": True,
                }
            )

        edges: list[dict[str, Any]] = []
        unresolved: dict[str, str] = {}
        for link in links:
            if int(link["source_id"]) in blocked_ids:
                continue
            if link["target_id"] and int(link["target_id"]) in blocked_ids:
                continue
            if (link["target_title_norm"] or "") in blocked_norms:
                continue
            source = f"n:{link['source_id']}"
            if link["target_id"]:
                target = f"n:{link['target_id']}"
            else:
                target = f"u:{link['target_title_norm']}"
                unresolved[link["target_title_norm"]] = link["target_title"]
            if source in node_ids:
                edges.append(
                    {
                        "source": source,
                        "target": target,
                        "primary": True,
                    }
                )

        if include_unresolved:
            for norm, title in unresolved.items():
                if norm in blocked_norms:
                    continue
                uid = f"u:{norm}"
                if uid not in node_ids:
                    nodes.append(
                        {
                            "id": uid,
                            "note_id": None,
                            "title": title,
                            "resolved": False,
                        }
                    )
                    node_ids.add(uid)
        else:
            resolved_ids = {n["id"] for n in nodes if n.get("resolved")}
            nodes = [n for n in nodes if n.get("resolved")]
            edges = [
                e
                for e in edges
                if e["source"] in resolved_ids and e["target"] in resolved_ids
            ]

        return {
            "nodes": nodes,
            "edges": edges,
            "stats": {
                "nodes": len(nodes),
                "edges": len(edges),
                "resolved": sum(1 for n in nodes if n.get("resolved")),
                "unresolved": sum(1 for n in nodes if not n.get("resolved")),
                "db": str(DB_PATH),
            },
        }
    finally:
        conn.close()


@mcp.tool()
def create_note(title: str, body: str = "") -> dict:
    """Создать заметку. Связи задавайте вики-ссылками вида [[Другая заметка]] в body."""
    title = re.sub(r"\s+", " ", (title or "").strip())
    if not title:
        raise ValueError("Укажите название")
    title_norm = _normalize_title(title)
    conn = _db()
    try:
        if is_forbidden(conn, title=title):
            raise KnowledgeForbidden("Доступ к этой заметке запрещён")
        exists = conn.execute(
            "SELECT id FROM knowledge_notes WHERE title_norm = ?",
            (title_norm,),
        ).fetchone()
        if exists:
            raise ValueError(f"Заметка с таким названием уже есть (id={exists['id']})")
        now = _utc_iso()
        cur = conn.execute(
            """
            INSERT INTO knowledge_notes (title, title_norm, body, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (title, title_norm, body or "", now, now),
        )
        note_id = int(cur.lastrowid)
        _rebuild_links(conn, note_id, body or "")
        _resolve_incoming(conn, note_id, title_norm)
        conn.commit()
        return _fetch_note(conn, note_id)
    finally:
        conn.close()


@mcp.tool()
def update_note(
    note_id: int | None = None,
    title: str | None = None,
    body: str | None = None,
    find_title: str | None = None,
) -> dict:
    """Обновить название и/или текст заметки. Незаданные поля не меняются."""
    conn = _db()
    try:
        nid = _resolve_note_id(conn, note_id=note_id, title=find_title)
        current = _fetch_note(conn, nid)
        new_title = current["title"]
        new_body = current["body"]
        updates: list[str] = []
        values: list[Any] = []

        if title is not None:
            new_title = re.sub(r"\s+", " ", str(title).strip())
            if not new_title:
                raise ValueError("Укажите название")
            if is_forbidden(conn, title=new_title):
                raise KnowledgeForbidden("Доступ к этой заметке запрещён")
            new_norm = _normalize_title(new_title)
            clash = conn.execute(
                "SELECT id FROM knowledge_notes WHERE title_norm = ? AND id != ?",
                (new_norm, nid),
            ).fetchone()
            if clash:
                raise ValueError(f"Заметка с таким названием уже есть (id={clash['id']})")
            updates.extend(["title = ?", "title_norm = ?"])
            values.extend([new_title, new_norm])

        if body is not None:
            if not isinstance(body, str):
                raise ValueError("Некорректный текст")
            new_body = body
            updates.append("body = ?")
            values.append(body)

        if not updates:
            return current

        updates.append("updated_at = ?")
        values.append(_utc_iso())
        values.append(nid)
        conn.execute(
            f"UPDATE knowledge_notes SET {', '.join(updates)} WHERE id = ?",
            values,
        )
        if body is not None:
            _rebuild_links(conn, nid, new_body)
        if title is not None:
            _resolve_incoming(conn, nid, _normalize_title(new_title))
            conn.execute(
                """
                UPDATE knowledge_links
                SET target_title = ?, target_title_norm = ?
                WHERE target_id = ?
                """,
                (new_title, _normalize_title(new_title), nid),
            )
        conn.commit()
        return _fetch_note(conn, nid)
    finally:
        conn.close()


@mcp.tool()
def append_note(
    text: str,
    note_id: int | None = None,
    title: str | None = None,
    separator: str = "\n\n",
) -> dict:
    """Дописать текст в конец заметки (удобно для конспектов и новых [[ссылок]])."""
    if not (text or "").strip():
        raise ValueError("Пустой text")
    conn = _db()
    try:
        nid = _resolve_note_id(conn, note_id=note_id, title=title)
        current = _fetch_note(conn, nid)
        body = current.get("body") or ""
        sep = separator if body.strip() else ""
        new_body = f"{body.rstrip()}{sep}{text.strip()}\n"
    finally:
        conn.close()
    return update_note(note_id=nid, body=new_body)


@mcp.tool()
def link_notes(
    source_id: int | None = None,
    source_title: str | None = None,
    target_title: str = "",
) -> dict:
    """Связать заметки: добавить [[target_title]] в тело исходной, если ссылки ещё нет."""
    target_title = (target_title or "").strip()
    if not target_title:
        raise ValueError("Укажите target_title")
    conn = _db()
    try:
        sid = _resolve_note_id(conn, note_id=source_id, title=source_title)
        source = _fetch_note(conn, sid)
        body = source.get("body") or ""
        if _has_wikilink(body, target_title):
            return {
                "ok": True,
                "changed": False,
                "message": f"Ссылка [[{target_title}]] уже есть",
                "note": source,
            }
        addition = f"[[{target_title}]]"
        new_body = f"{body.rstrip()}\n\n{addition}\n" if body.strip() else f"{addition}\n"
    finally:
        conn.close()
    note = update_note(note_id=sid, body=new_body)
    return {"ok": True, "changed": True, "note": note}


@mcp.tool()
def unlink_notes(
    source_id: int | None = None,
    source_title: str | None = None,
    target_title: str = "",
) -> dict:
    """Убрать все вхождения [[target_title]] из тела исходной заметки."""
    target_title = (target_title or "").strip()
    if not target_title:
        raise ValueError("Укажите target_title")
    conn = _db()
    try:
        sid = _resolve_note_id(conn, note_id=source_id, title=source_title)
        source = _fetch_note(conn, sid)
        body = source.get("body") or ""
        if not _has_wikilink(body, target_title):
            return {
                "ok": True,
                "changed": False,
                "message": f"Ссылки [[{target_title}]] нет",
                "note": source,
            }
        new_body = re.sub(
            r"\n{3,}",
            "\n\n",
            _wikilink_re(target_title, re.IGNORECASE).sub("", body),
        ).strip()
        new_body = new_body + ("\n" if new_body else "")
    finally:
        conn.close()
    note = update_note(note_id=sid, body=new_body)
    return {"ok": True, "changed": True, "note": note}


@mcp.tool()
def delete_note(note_id: int | None = None, title: str | None = None) -> dict:
    """Удалить заметку. Обратные [[ссылки]] на неё вычищаются из других заметок."""
    conn = _db()
    try:
        nid = _resolve_note_id(conn, note_id=note_id, title=title)
        row = conn.execute(
            "SELECT id, title FROM knowledge_notes WHERE id = ?",
            (nid,),
        ).fetchone()
        pattern = _wikilink_re(row["title"], re.IGNORECASE)
        sources = conn.execute(
            "SELECT DISTINCT source_id FROM knowledge_links WHERE target_id = ?",
            (nid,),
        ).fetchall()
        conn.execute("DELETE FROM knowledge_links WHERE source_id = ?", (nid,))
        conn.execute("DELETE FROM knowledge_notes WHERE id = ?", (nid,))
        for src in sources:
            src_id = src["source_id"]
            if src_id == nid:
                continue
            src_body = conn.execute(
                "SELECT body FROM knowledge_notes WHERE id = ?",
                (src_id,),
            ).fetchone()["body"]
            new_body = re.sub(r"\n{3,}", "\n\n", pattern.sub("", src_body or "")).strip()
            if new_body != (src_body or ""):
                conn.execute(
                    "UPDATE knowledge_notes SET body = ?, updated_at = ? WHERE id = ?",
                    (new_body, _utc_iso(), src_id),
                )
                _rebuild_links(conn, src_id, new_body)
        conn.commit()
        return {"ok": True, "deleted": {"id": row["id"], "title": row["title"]}}
    finally:
        conn.close()


if __name__ == "__main__":
    mcp.run()
