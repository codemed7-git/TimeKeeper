"""MCP-сервер для раздела TO-DO TimeKeeper.

Ходит по HTTP в запущенное приложение. Удаление намеренно не реализовано.
Адрес приложения: переменная TIMEKEEPER_URL (по умолчанию http://127.0.0.1:7777).
"""
import os

import httpx
from mcp.server.fastmcp import FastMCP

BASE = os.environ.get("TIMEKEEPER_URL", "http://127.0.0.1:7777").rstrip("/")
HEADERS = {"X-Requested-With": "fetch"}

mcp = FastMCP("timekeeper-todo")


def _call(method: str, path: str, **kwargs):
    r = httpx.request(method, BASE + path, headers=HEADERS, timeout=15, **kwargs)
    r.raise_for_status()
    return r.json()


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
    """Доска проекта: колонки по порядку и карточки в них (с id, title, note)."""
    return _call("GET", f"/api/todo/projects/{project_id}")


@mcp.tool()
def get_subboard(card_id: int) -> dict:
    """Вложенная доска карточки (колонки и подзадачи). Пусто, если её ещё не создавали."""
    return _call("GET", f"/api/todo/cards/{card_id}/subboard")


@mcp.tool()
def create_card(column_id: int, title: str, note: str = "") -> dict:
    """Создать карточку в конце колонки."""
    return _call("POST", f"/todo/columns/{column_id}/cards", data={"title": title, "note": note})


@mcp.tool()
def update_card(card_id: int, title: str | None = None, note: str | None = None) -> dict:
    """Изменить заголовок и/или заметку карточки (незаданное поле остаётся прежним)."""
    if title is None or note is None:
        card = _find_card(card_id)
        title = card["title"] if title is None else title
        note = (card["note"] or "") if note is None else note
    return _call("POST", f"/todo/cards/{card_id}/update", data={"title": title, "note": note})


@mcp.tool()
def move_card(card_id: int, column_id: int, position: int = 0) -> dict:
    """Переместить карточку в колонку column_id на позицию position (0 = наверх, большое число = в конец)."""
    return _call(
        "POST", "/todo/cards/move",
        json={"card_id": card_id, "column_id": column_id, "order": position},
    )


if __name__ == "__main__":
    mcp.run()
