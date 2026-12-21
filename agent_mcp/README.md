# MCP для TimeKeeper

## Установка

```bash
pip install -r requirements.txt
```

Конфиг: `.cursor/mcp.json` (проект) и `~/.cursor/mcp.json` (глобально).

Основной `requirements.txt` уже включает `mcp` и `httpx`. Отдельный `agent_mcp/requirements.txt` повторяет те же пакеты.

| Сервер | Транспорт данных | Нужен UI :7777 |
|---|---|---|
| `timekeeper-knowledge` | SQLite (`TIMEKEEPER_DB`) | нет |
| `timekeeper-todo` | HTTP (`TIMEKEEPER_URL`) | да |

## Граф знаний (`timekeeper-knowledge`)

| Инструмент | Назначение |
|---|---|
| `list_notes` | Список / поиск заметок |
| `get_note` | Полная заметка по id или названию (`max_chars`) |
| `get_graph` | Узлы и рёбра графа |
| `create_note` | Создать заметку |
| `update_note` | Обновить название / текст |
| `append_note` | Дописать в конец |
| `link_notes` | Добавить `[[цель]]` |
| `unlink_notes` | Убрать `[[цель]]` |
| `delete_note` | Удалить заметку |

Связи живут в тексте через вики-ссылки `[[Название]]`.

Закрытые заметки (`is_private=1`) MCP не отдаёт и не меняет. ACL лежит в `agent_mcp/knowledge_guard.py`.

В Cursor неймспейсы: `project-0-TimeKeeper-timekeeper-knowledge` или `user-timekeeper-knowledge`.

## TO-DO (`timekeeper-todo`)

Сервер ходит в запущенный TimeKeeper по HTTP. В SQLite напрямую не пишет.

| Инструмент | Назначение |
|---|---|
| `list_projects` | Список проектов |
| `get_board` | Доска по id |
| `get_board_by_title` | Доска по названию, например `GitWorkSpace` |
| `find_card` | Карточка по `external_key` |
| `create_card` | Создать карточку |
| `update_card` | Изменить title / note / `external_key` |
| `upsert_card` | Создать или обновить карточку по `external_key` |
| `move_card` | Переместить карточку |
| `delete_card` | Удалить по id |
| `delete_card_by_key` | Удалить по `external_key` |

Для доски GitWorkSpace агенты DIMA используют `get_board_by_title`, `upsert_card` и `delete_card_by_key`. Ключ карточки — `kanban:<id>`.
