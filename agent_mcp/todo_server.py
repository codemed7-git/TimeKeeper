"""MCP-сервер для раздела TO-DO TimeKeeper.

Ходит по HTTP в запущенное приложение. Агенты пишут карточки через эти инструменты,
а не напрямую в SQLite.
Адрес приложения: переменная TIMEKEEPER_URL (по умолчанию http://127.0.0.1:7777).
"""
from __future__ import annotations

import os
from typing import Any

import httpx
from mcp.server.fastmcp import FastMCP

BASE = os.environ.get("TIMEKEEPER_URL", "http://127.0.0.1:7777").rstrip("/")
HEADERS = {"X-Requested-With": "fetch", "Accept": "application/json"}

mcp = FastMCP("timekeeper-todo")


def _call(method: str, path: str, **kwargs):
    try:
        response = httpx.request(
            method, BASE + path, headers=HEADERS, timeout=15, **kwargs
        )
    except httpx.RequestError as exc:
        raise RuntimeError(
            f"TimeKeeper недоступен по {BASE}. Запустите приложение и повторите."
        ) from exc
    if response.status_code >= 400:
        detail = ""
        try:
            payload = response.json()
            detail = payload.get("error") or payload.get("message") or str(payload)
        except Exception:
            detail = (response.text or "").strip()
        raise RuntimeError(
            f"{method} {path} → {response.status_code}"
            + (f": {detail}" if detail else "")
        )
    if not response.content:
        return {}
    return response.json()


def _find_card(card_id: int) -> dict:
    for proj in _call("GET", "/api/todo/projects"):
        board = _call("GET", f"/api/todo/projects/{proj['id']}")
        for col in board["columns"]:
            for card in col["cards"]:
                if card["id"] == card_id:
                    return card
    raise ValueError(f"Карточка {card_id} не найдена среди карточек верхнего уровня")


@mcp.tool()
def list_projects(include_archived: bool = False) -> list:
    """Список проектов TO-DO (id, title, note, число колонок и карточек)."""
    return _call("GET", "/api/todo/projects", params={"archived": "1" if include_archived else "0"})


@mcp.tool()
def get_board(project_id: int) -> dict:
    """Доска проекта: колонки по порядку и карточки (id, title, note, external_key)."""
    return _call("GET", f"/api/todo/projects/{project_id}")


@mcp.tool()
def get_board_by_title(title: str) -> dict:
    """Доска по названию проекта, например GitWorkSpace."""
    return _call("GET", "/api/todo/projects/by-title", params={"title": title})


@mcp.tool()
def get_subboard(card_id: int) -> dict:
    """Вложенная доска карточки (колонки и подзадачи). Пусто, если её ещё не создавали."""
    return _call("GET", f"/api/todo/cards/{card_id}/subboard")


@mcp.tool()
def find_card(external_key: str) -> dict:
    """Найти карточку по стабильному ключу, например kanban:c-scan-tail."""
    return _call("GET", "/api/todo/cards/by-key", params={"external_key": external_key})


@mcp.tool()
def create_card(
    column_id: int, title: str, note: str = "", external_key: str = ""
) -> dict:
    """Создать карточку в конце колонки. external_key необязателен, но для агентов лучше задать."""
    payload: dict[str, Any] = {"title": title, "note": note}
    if external_key:
        payload["external_key"] = external_key
    return _call("POST", f"/todo/columns/{column_id}/cards", json=payload)


@mcp.tool()
def update_card(
    card_id: int,
    title: str | None = None,
    note: str | None = None,
    external_key: str | None = None,
) -> dict:
    """Изменить заголовок, заметку и/или ключ карточки. Незаданное поле остаётся прежним."""
    card = _find_card(card_id)
    payload: dict[str, Any] = {
        "title": card["title"] if title is None else title,
        "note": (card["note"] or "") if note is None else note,
    }
    if external_key is not None:
        payload["external_key"] = external_key
    return _call("POST", f"/todo/cards/{card_id}/update", json=payload)


@mcp.tool()
def move_card(card_id: int, column_id: int, position: int = 0) -> dict:
    """Переместить карточку в колонку column_id на позицию position (0 = наверх, большое число = в конец)."""
    return _call(
        "POST",
        "/todo/cards/move",
        json={"card_id": card_id, "column_id": column_id, "order": position},
    )


@mcp.tool()
def upsert_card(
    external_key: str,
    title: str,
    note: str = "",
    project: str = "GitWorkSpace",
    column: str = "",
    column_id: int | None = None,
    project_id: int | None = None,
) -> dict:
    """Создать или обновить карточку по external_key. Для новой карточки нужна column или column_id."""
    payload: dict[str, Any] = {
        "external_key": external_key,
        "title": title,
        "note": note,
        "project": project,
    }
    if project_id is not None:
        payload["project_id"] = project_id
    if column:
        payload["column"] = column
    if column_id is not None:
        payload["column_id"] = column_id
    return _call("POST", "/api/todo/cards/upsert", json=payload)


@mcp.tool()
def delete_card(card_id: int) -> dict:
    """Удалить карточку по id."""
    return _call("POST", f"/todo/cards/{card_id}/delete")


@mcp.tool()
def delete_card_by_key(external_key: str) -> dict:
    """Удалить карточку по стабильному ключу, например после мёржа PR."""
    return _call(
        "POST",
        "/api/todo/cards/by-key/delete",
        json={"external_key": external_key},
    )


if __name__ == "__main__":
    mcp.run()
