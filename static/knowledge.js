(function () {
  const root = document.getElementById("knowledge-app");
  if (!root || !window.KG_BOOT) return;

  const urls = JSON.parse(root.dataset.urls || "{}");
  const noteUrl = (id, kind) => {
    const key = kind || "note";
    return (urls[key] || "").replace(/\/0(\/|$)/, `/${id}$1`);
  };

  let notes = Array.isArray(window.KG_BOOT.notes) ? window.KG_BOOT.notes.slice() : [];
  let graph = window.KG_BOOT.graph || { nodes: [], edges: [] };
  let selectedId = null;
  let saveTimer = null;
  let dirty = false;
  let saving = false;
  let mode = "edit";

  const KG_ICONS = {
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-4-4"></path></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>',
    fit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"></path></svg>',
    refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6v5h-5M4 18v-5h5"></path><path d="M6.1 9a7 7 0 0 1 11.7-2.6L20 11M4 13l2.2 4.6A7 7 0 0 0 17.9 15"></path></svg>',
    link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"></path><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1"></path></svg>',
    unresolved: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" stroke-dasharray="2.5 3"></circle></svg>',
    network: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6" r="2"></circle><circle cx="18" cy="8" r="2"></circle><circle cx="9" cy="18" r="2"></circle><path d="m7.7 7 8.5 1M7 7.7l1.4 8.4M16.8 9.5l-6.5 7"></path></svg>',
    pin: '<svg class="kg-editor__pin-icon" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false"><path fill="currentColor" d="M14 4v5c0 1.12.37 2.16 1 3H9c.65-.85 1-1.9 1-3V4h4m3-2H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3V4h1c.55 0 1-.45 1-1s-.45-1-1-1z"/></svg>',
  };

  function prepareCompactChrome() {
    const pane = root.querySelector(".kg-graph-pane");
    const toolbar = root.querySelector(".kg-graph-toolbar");
    if (!pane || !toolbar) return;

    let popover = document.getElementById("kg-search-popover");
    if (!popover) {
      popover = document.createElement("div");
      popover.id = "kg-search-popover";
      popover.className = "kg-search-popover";
      popover.hidden = true;
      pane.insertBefore(popover, document.getElementById("kg-canvas"));
    }
    const search = document.getElementById("kg-search");
    const searchWrap = search && search.closest(".kg-search");
    const list = document.getElementById("kg-note-list");
    if (searchWrap && searchWrap.parentElement !== popover) popover.appendChild(searchWrap);
    if (list && list.parentElement !== popover) popover.appendChild(list);

    let searchToggle = document.getElementById("kg-search-toggle");
    if (!searchToggle) {
      searchToggle = document.createElement("button");
      searchToggle.type = "button";
      searchToggle.id = "kg-search-toggle";
      toolbar.insertBefore(searchToggle, toolbar.firstChild);
    }
    searchToggle.className = "btn btn--ghost btn--xs kg-icon-btn";
    searchToggle.innerHTML = KG_ICONS.search;
    searchToggle.title = "Поиск заметок";
    searchToggle.setAttribute("aria-label", "Поиск заметок");
    searchToggle.setAttribute("aria-expanded", "false");

    let newNote = document.getElementById("kg-new-note");
    if (!newNote) {
      newNote = document.createElement("button");
      newNote.type = "button";
      newNote.id = "kg-new-note";
    }
    searchToggle.insertAdjacentElement("afterend", newNote);
    newNote.className = "btn btn--ghost btn--xs kg-icon-btn";
    newNote.innerHTML = KG_ICONS.plus;
    newNote.title = "Новая заметка";
    newNote.setAttribute("aria-label", "Новая заметка");

    const compactButton = (id, icon, title) => {
      const button = document.getElementById(id);
      if (!button) return;
      button.classList.add("kg-icon-btn");
      button.innerHTML = icon;
      button.title = title;
      button.setAttribute("aria-label", title);
    };
    compactButton("kg-fit", KG_ICONS.fit, "Вписать граф");
    compactButton("kg-reheat", KG_ICONS.refresh, "Перестроить граф");
    compactButton("kg-link-mode", KG_ICONS.link, "Связать заметки");

    const compactToggle = (inputId, icon, title) => {
      const input = document.getElementById(inputId);
      const label = input && input.closest(".kg-toggle");
      if (!input || !label) return;
      label.classList.add("kg-icon-toggle");
      label.title = title;
      label.querySelectorAll("span").forEach((span) => span.remove());
      const glyph = document.createElement("span");
      glyph.setAttribute("aria-hidden", "true");
      glyph.innerHTML = icon;
      const text = document.createElement("span");
      text.className = "visually-hidden";
      text.textContent = title;
      label.append(glyph, text);
    };
    compactToggle("kg-show-unresolved", KG_ICONS.unresolved, "Несозданные заметки");
    compactToggle("kg-show-all-links", KG_ICONS.network, "Все связи");

    document.getElementById("kg-import-todo")?.remove();
    document.getElementById("kg-graph-stats")?.remove();
    document.getElementById("kg-toggle-mode")?.remove();
    root.querySelector(".kg-sidebar__hint")?.remove();
    root.querySelector(".kg-sidebar")?.remove();
  }

  function prepareEditorPanelChrome() {
    const editor = document.getElementById("kg-editor");
    const actions = editor && editor.querySelector(".kg-editor__actions");
    if (!editor || !actions) return;

    let resizeHandle = document.getElementById("kg-editor-resize");
    if (!resizeHandle) {
      resizeHandle = document.createElement("div");
      resizeHandle.id = "kg-editor-resize";
      resizeHandle.className = "kg-editor__resize";
      resizeHandle.setAttribute("role", "separator");
      resizeHandle.setAttribute("aria-label", "Изменить ширину панели");
      resizeHandle.setAttribute("aria-orientation", "vertical");
      resizeHandle.tabIndex = 0;
      editor.prepend(resizeHandle);
    }

    let pinRow = editor.querySelector(".kg-editor__pin-row");
    if (!pinRow) {
      pinRow = document.createElement("div");
      pinRow.className = "kg-editor__pin-row";
      editor.appendChild(pinRow);
    }

    let pinButton = document.getElementById("kg-pin-editor");
    if (!pinButton) {
      pinButton = document.createElement("button");
      pinButton.type = "button";
      pinButton.id = "kg-pin-editor";
      pinRow.appendChild(pinButton);
    } else if (pinButton.parentElement !== pinRow) {
      pinRow.appendChild(pinButton);
    }
    pinButton.className = "kg-editor__pin";
    pinButton.innerHTML = KG_ICONS.pin;
  }

  prepareCompactChrome();
  prepareEditorPanelChrome();

  const els = {
    list: document.getElementById("kg-note-list"),
    search: document.getElementById("kg-search"),
    searchToggle: document.getElementById("kg-search-toggle"),
    searchPopover: document.getElementById("kg-search-popover"),
    canvas: document.getElementById("kg-canvas"),
    empty: document.getElementById("kg-graph-empty"),
    editor: document.getElementById("kg-editor"),
    title: document.getElementById("kg-note-title"),
    body: document.getElementById("kg-note-body"),
    preview: document.getElementById("kg-note-preview"),
    status: document.getElementById("kg-save-status"),
    privateToggle: document.getElementById("kg-note-private"),
    outgoing: document.getElementById("kg-outgoing"),
    incoming: document.getElementById("kg-incoming"),
    showUnresolved: document.getElementById("kg-show-unresolved"),
    showAllLinks: document.getElementById("kg-show-all-links"),
    linkModeBtn: document.getElementById("kg-link-mode"),
    linkHint: document.getElementById("kg-link-hint"),
    editorPin: document.getElementById("kg-pin-editor"),
    editorResize: document.getElementById("kg-editor-resize"),
  };

  // Older running Flask processes can keep the template cached. Inject the
  // control as a compatibility fallback; a fresh process renders it server-side.
  if (!els.showAllLinks && els.showUnresolved) {
    const label = document.createElement("label");
    label.className = "kg-toggle";
    label.title = "Показать перекрёстные связи между тематическими ветками";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = "kg-show-all-links";
    const text = document.createElement("span");
    text.setAttribute("aria-hidden", "true");
    text.innerHTML = KG_ICONS.network;
    const accessibleText = document.createElement("span");
    accessibleText.className = "visually-hidden";
    accessibleText.textContent = "Все связи";
    label.classList.add("kg-icon-toggle");
    label.appendChild(input);
    label.appendChild(text);
    label.appendChild(accessibleText);
    const unresolvedLabel = els.showUnresolved.closest(".kg-toggle");
    if (unresolvedLabel) unresolvedLabel.insertAdjacentElement("afterend", label);
    els.showAllLinks = input;
  }

  const EDITOR_PIN_KEY = "tk-knowledge-editor-pinned";
  const EDITOR_WIDTH_KEY = "tk-knowledge-editor-width";
  const EDITOR_NOTE_KEY = "tk-knowledge-editor-note-id";
  let editorPinned = true;
  let editorWidth = 420;
  let restoreNoteId = null;

  try {
    const storedPin = localStorage.getItem(EDITOR_PIN_KEY);
    editorPinned = storedPin !== "0";
    if (storedPin == null) localStorage.setItem(EDITOR_PIN_KEY, "1");
    const storedWidth = Number.parseInt(localStorage.getItem(EDITOR_WIDTH_KEY) || "", 10);
    if (Number.isFinite(storedWidth)) editorWidth = storedWidth;
    const storedNote = Number.parseInt(localStorage.getItem(EDITOR_NOTE_KEY) || "", 10);
    if (Number.isFinite(storedNote)) restoreNoteId = storedNote;
  } catch (_) {
    /* Storage may be unavailable in a restricted browser context. */
  }

  function rememberOpenNote(id) {
    try {
      if (id == null) localStorage.removeItem(EDITOR_NOTE_KEY);
      else localStorage.setItem(EDITOR_NOTE_KEY, String(id));
    } catch (_) {
      /* Keep working without durable note restore. */
    }
  }

  function editorWidthLimits() {
    const available = root.getBoundingClientRect().width || window.innerWidth || 1024;
    const min = 300;
    const max = Math.max(min, Math.min(760, available - 300));
    return { min, max };
  }

  function setEditorWidth(width, persist) {
    const limits = editorWidthLimits();
    editorWidth = Math.round(Math.max(limits.min, Math.min(limits.max, Number(width) || 420)));
    root.style.setProperty("--kg-editor-width", `${editorWidth}px`);
    if (els.editorResize) {
      els.editorResize.setAttribute("aria-valuemin", String(limits.min));
      els.editorResize.setAttribute("aria-valuemax", String(limits.max));
      els.editorResize.setAttribute("aria-valuenow", String(editorWidth));
    }
    if (persist) {
      try {
        localStorage.setItem(EDITOR_WIDTH_KEY, String(editorWidth));
      } catch (_) {
        /* Keep the in-memory width when storage is unavailable. */
      }
    }
  }

  function setEditorPinned(pinned, persist) {
    editorPinned = !!pinned;
    root.classList.toggle("editor-pinned", editorPinned);
    if (els.editorPin) {
      const action = editorPinned ? "Открепить панель" : "Закрепить панель";
      els.editorPin.setAttribute("aria-pressed", String(editorPinned));
      els.editorPin.setAttribute("aria-label", action);
      els.editorPin.title = action;
    }
    if (persist !== false) {
      try {
        localStorage.setItem(EDITOR_PIN_KEY, editorPinned ? "1" : "0");
      } catch (_) {
        /* Keep the in-memory state when storage is unavailable. */
      }
    }
  }

  setEditorWidth(editorWidth, false);
  setEditorPinned(editorPinned, true);

  els.editorPin?.addEventListener("click", () => {
    setEditorPinned(!editorPinned, true);
  });

  if (els.editorResize) {
    let resizeDrag = null;

    const finishEditorResize = (event) => {
      if (!resizeDrag || (event && event.pointerId !== resizeDrag.pointerId)) return;
      try {
        els.editorResize.releasePointerCapture(resizeDrag.pointerId);
      } catch (_) {
        /* Pointer capture may already have been released. */
      }
      resizeDrag = null;
      root.classList.remove("is-resizing-editor");
      setEditorWidth(editorWidth, true);
    };

    els.editorResize.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || window.matchMedia("(max-width: 1100px)").matches) return;
      event.preventDefault();
      resizeDrag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: els.editor.getBoundingClientRect().width,
      };
      els.editorResize.setPointerCapture(event.pointerId);
      root.classList.add("is-resizing-editor");
    });

    els.editorResize.addEventListener("pointermove", (event) => {
      if (!resizeDrag || event.pointerId !== resizeDrag.pointerId) return;
      setEditorWidth(resizeDrag.startWidth + resizeDrag.startX - event.clientX, false);
    });
    els.editorResize.addEventListener("pointerup", finishEditorResize);
    els.editorResize.addEventListener("pointercancel", finishEditorResize);

    els.editorResize.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const step = event.shiftKey ? 48 : 24;
      setEditorWidth(editorWidth + (event.key === "ArrowLeft" ? step : -step), true);
    });
  }

  function graphTheme() {
    const styles = getComputedStyle(document.documentElement);
    return {
      bg: styles.getPropertyValue("--bg").trim() || "#0f1218",
      text: styles.getPropertyValue("--text").trim() || "#e8eaef",
      muted: styles.getPropertyValue("--muted").trim() || "#8b93a7",
      accent: styles.getPropertyValue("--accent").trim() || "#5b8cff",
      accentDim: styles.getPropertyValue("--accent-dim").trim() || "#3d5fb8",
      border: styles.getPropertyValue("--border").trim() || "#2a3142",
      danger: styles.getPropertyValue("--danger").trim() || "#e45858",
    };
  }

  function escapeRegExp(s) {
    return (s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function wikilinkPattern(title, flags) {
    const esc = escapeRegExp((title || "").trim());
    return new RegExp(`\\[\\[\\s*${esc}\\s*(#[^\\]|]*)?(\\|[^\\]]*)?\\s*\\]\\]`, flags || "i");
  }

  function hasWikilink(body, title) {
    return wikilinkPattern(title).test(body || "");
  }

  function syncNoteCache(note) {
    if (!note) return;
    const idx = notes.findIndex((n) => n.id === note.id);
    const entry = {
      id: note.id,
      title: note.title,
      body: note.body,
      created_at: note.created_at,
      updated_at: note.updated_at,
      is_private: !!note.is_private,
      out_count: (note.outgoing || []).length,
      in_count: (note.incoming || []).length,
    };
    if (idx >= 0) notes[idx] = entry;
    else notes.unshift(entry);
  }

  function withAlpha(color, alpha) {
    const match = /^#([0-9a-f]{6})$/i.exec(color);
    if (!match) return color;
    const value = parseInt(match[1], 16);
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
  }

  function setStatus(text) {
    if (els.status) els.status.textContent = text || "";
  }

  function setSearchOpen(open) {
    if (!els.searchPopover || !els.searchToggle) return;
    els.searchPopover.hidden = !open;
    els.searchToggle.setAttribute("aria-expanded", open ? "true" : "false");
    els.searchToggle.classList.toggle("is-active", open);
    if (open) {
      renderNoteList();
      requestAnimationFrame(() => {
        els.search.focus();
        els.search.select();
      });
    }
  }

  async function api(url, options) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Ошибка запроса");
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function renderNoteList() {
    const query = (els.search.value || "").trim().toLowerCase();
    const filtered = notes.filter((n) => {
      if (!query) return true;
      return (
        n.title.toLowerCase().includes(query) ||
        (n.body || "").toLowerCase().includes(query)
      );
    });

    els.list.innerHTML = "";
    if (!filtered.length) {
      const li = document.createElement("li");
      li.className = "kg-note-list__empty muted";
      li.textContent = notes.length ? "Ничего не найдено" : "Нет заметок";
      els.list.appendChild(li);
      return;
    }

    filtered.forEach((n) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "kg-note-list__item" + (n.id === selectedId ? " is-active" : "");
      btn.innerHTML =
        `<span class="kg-note-list__name"></span>` +
        `<span class="kg-note-list__meta muted"></span>`;
      btn.querySelector(".kg-note-list__name").textContent = n.title;
      const links = (n.in_count || 0) + (n.out_count || 0);
      btn.querySelector(".kg-note-list__meta").textContent = links
        ? `${n.out_count || 0}→ · ←${n.in_count || 0}`
        : "без связей";
      btn.addEventListener("click", () => {
        setSearchOpen(false);
        openNote(n.id);
      });
      li.appendChild(btn);
      els.list.appendChild(li);
    });
  }

  function renderLinks(listEl, items, emptyText) {
    listEl.innerHTML = "";
    if (!items || !items.length) {
      const li = document.createElement("li");
      li.className = "muted";
      li.textContent = emptyText;
      listEl.appendChild(li);
      return;
    }
    items.forEach((item) => {
      const li = document.createElement("li");
      if (item.id) {
        const a = document.createElement("button");
        a.type = "button";
        a.className = "kg-links__link";
        a.textContent = item.title;
        a.addEventListener("click", () => openNote(item.id));
        li.appendChild(a);
      } else {
        const wrap = document.createElement("span");
        wrap.className = "kg-links__unresolved";
        const label = document.createElement("span");
        label.textContent = item.title;
        const actions = document.createElement("span");
        actions.className = "kg-links__unresolved-actions";
        const create = document.createElement("button");
        create.type = "button";
        create.className = "btn btn--ghost btn--xs";
        create.textContent = "Создать";
        create.addEventListener("click", () => createNote(item.title));
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "kg-links__remove";
        remove.title = "Убрать ссылку";
        remove.setAttribute("aria-label", "Убрать ссылку «" + item.title + "»");
        remove.textContent = "✕";
        remove.addEventListener("click", () =>
          removeDirectLink({ resolved: true, note_id: selectedId }, { title: item.title })
        );
        actions.appendChild(create);
        actions.appendChild(remove);
        wrap.appendChild(label);
        wrap.appendChild(actions);
        li.appendChild(wrap);
      }
      listEl.appendChild(li);
    });
  }

  function applyNoteToEditor(note, opts) {
    const preserveMode = !!(opts && opts.preserveMode);
    selectedId = note.id;
    els.editor.hidden = false;
    root.classList.add("has-editor");
    rememberOpenNote(note.id);
    els.title.value = note.title || "";
    els.body.value = note.body || "";
    if (els.privateToggle) els.privateToggle.checked = !!note.is_private;
    dirty = false;
    setStatus("");
    renderLinks(els.outgoing, note.outgoing || [], "Нет исходящих ссылок");
    renderLinks(els.incoming, note.incoming || [], "Нет обратных ссылок");
    renderNoteList();
    sim.highlightNoteId = note.id;
    if (preserveMode) {
      if (mode === "read") renderPreview(els.body.value);
    } else {
      setEditorMode(note.body && note.body.trim() ? "read" : "edit");
    }
  }

  async function setNotePrivate(isPrivate) {
    if (!selectedId || saving) {
      if (els.privateToggle) els.privateToggle.checked = !isPrivate;
      return;
    }
    saving = true;
    setStatus(isPrivate ? "Закрываю…" : "Открываю…");
    try {
      const data = await api(noteUrl(selectedId, "update"), {
        method: "POST",
        body: JSON.stringify({ is_private: !!isPrivate }),
      });
      if (data.graph) setGraph(data.graph);
      if (data.note) {
        syncNoteCache(data.note);
        if (els.privateToggle) els.privateToggle.checked = !!data.note.is_private;
      }
      setStatus(isPrivate ? "Закрыта для MCP" : "Доступна для MCP");
      renderNoteList();
    } catch (err) {
      if (els.privateToggle) els.privateToggle.checked = !isPrivate;
      setStatus(err.message || "Не удалось изменить доступ");
    } finally {
      saving = false;
    }
  }

  async function openNote(id) {
    if (dirty && selectedId && selectedId !== id) {
      await saveNote(true);
    }
    try {
      const note = await api(noteUrl(id, "note"));
      applyNoteToEditor(note);
      syncNoteCache(note);
      renderNoteList();
    } catch (_) {
      setStatus("Не удалось открыть");
    }
  }

  async function createLinkedNote(source, at) {
    if (!source || !source.resolved || !source.note_id) {
      setStatus("Сначала создайте заметку для этой точки");
      return;
    }
    const sourceId = source.note_id;
    const note = await createNote("", { at });
    if (!note) return;
    await createDirectLink(
      { resolved: true, note_id: sourceId },
      { title: note.title }
    );
    try {
      const fresh = await api(noteUrl(note.id, "note"));
      applyNoteToEditor(fresh, { preserveMode: true });
      els.title.focus();
      els.title.select();
    } catch (_) {}
  }

  async function createNote(titleHint, opts) {
    if (dirty && selectedId) await saveNote(true);
    let title = (titleHint || "").trim();
    if (!title) {
      const base = "Новая заметка";
      const taken = new Set(notes.map((n) => n.title.toLowerCase()));
      title = base;
      let i = 2;
      while (taken.has(title.toLowerCase())) {
        title = `${base} ${i}`;
        i += 1;
      }
    }
    try {
      const data = await api(urls.create, {
        method: "POST",
        body: JSON.stringify({ title, body: "" }),
      });
      if (data.graph) setGraph(data.graph);
      if (data.note) {
        if (opts && opts.at) {
          const node = sim.nodes.find((n) => n.note_id === data.note.id);
          if (node) {
            node.x = opts.at.x;
            node.y = opts.at.y;
            node.vx = 0;
            node.vy = 0;
            node.born = performance.now();
          }
        }
        syncNoteCache(data.note);
        applyNoteToEditor(data.note);
        els.title.focus();
        els.title.select();
      }
      renderNoteList();
      return data.note || null;
    } catch (err) {
      if (err.status === 409 && err.data && err.data.id) {
        openNote(err.data.id);
        return null;
      }
      setStatus(err.message || "Ошибка");
      return null;
    }
  }

  async function saveNote(silent) {
    if (!selectedId || saving) return;
    const title = els.title.value.trim();
    const body = els.body.value;
    if (!title) {
      setStatus("Нужно название");
      return;
    }
    const cached = notes.find((n) => n.id === selectedId);
    const renamed = !!cached && cached.title !== title;
    saving = true;
    if (!silent) setStatus("Сохранение…");
    try {
      const data = await api(noteUrl(selectedId, "update"), {
        method: "POST",
        body: JSON.stringify({
          title,
          body,
          is_private: !!(els.privateToggle && els.privateToggle.checked),
        }),
      });
      dirty = false;
      if (data.graph) setGraph(data.graph);
      if (data.note) {
        syncNoteCache(data.note);
        applyNoteToEditor(data.note, { preserveMode: true });
      }
      if (renamed) {
        try {
          const listed = await api(urls.notes);
          if (Array.isArray(listed.notes)) notes = listed.notes;
        } catch (_) {}
      }
      setStatus(silent ? "" : "Сохранено");
      renderNoteList();
    } catch (err) {
      setStatus(err.message || "Ошибка сохранения");
    } finally {
      saving = false;
    }
  }

  function scheduleSave() {
    dirty = true;
    setStatus("Изменено");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveNote(true), 700);
  }

  async function deleteNote() {
    if (!selectedId) return;
    const title = els.title.value.trim() || "заметку";
    if (!(await uiConfirm(`Удалить «${title}»?`, { okText: "Удалить" }))) return;
    try {
      const data = await api(noteUrl(selectedId, "delete"), { method: "POST", body: "{}" });
      notes = notes.filter((n) => n.id !== selectedId);
      selectedId = null;
      rememberOpenNote(null);
      dirty = false;
      els.editor.hidden = true;
      root.classList.remove("has-editor");
      if (data.graph) setGraph(data.graph);
      sim.highlightNoteId = null;
      try {
        const listed = await api(urls.notes);
        if (Array.isArray(listed.notes)) notes = listed.notes;
      } catch (_) {}
      renderNoteList();
    } catch (_) {
      setStatus("Не удалось удалить");
    }
  }

  function closeEditor() {
    if (dirty) saveNote(true);
    selectedId = null;
    rememberOpenNote(null);
    els.editor.hidden = true;
    root.classList.remove("has-editor");
    sim.highlightNoteId = null;
    renderNoteList();
  }

  /* ---------- Read mode (rendered preview without raw [[brackets]]) ---------- */

  function buildTitleLookup() {
    const map = new Map();
    notes.forEach((n) => map.set(n.title.toLowerCase().trim(), n));
    return map;
  }

  function makeWikilink(rawTitle, alias, lookup) {
    const found = lookup.get(rawTitle.toLowerCase());
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "kg-wikilink" + (found ? "" : " kg-wikilink--unresolved");
    chip.textContent = alias || rawTitle;
    if (found) {
      chip.title = rawTitle;
      chip.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openNote(found.id);
      });
    } else {
      chip.title = "Создать «" + rawTitle + "»";
      chip.addEventListener("click", (ev) => {
        ev.stopPropagation();
        createNote(rawTitle);
      });
    }
    return chip;
  }

  const INLINE_RE =
    /`([^`]+)`|\[\[\s*([^\]|#]+?)\s*(?:#[^|\]]*)?(?:\|([^\]]+))?\s*\]\]|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|(?<![\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\w*])|(?<![\w_])_([^_\s](?:[^_]*[^_\s])?)_(?![\w_])/g;

  function appendInline(container, text, lookup) {
    const re = new RegExp(INLINE_RE.source, "g");
    let last = 0;
    let m;
    const wrap = (tag, inner) => {
      const el = document.createElement(tag);
      appendInline(el, inner, lookup);
      container.appendChild(el);
    };
    while ((m = re.exec(text))) {
      if (m.index > last) container.appendChild(document.createTextNode(text.slice(last, m.index)));
      if (m[1] !== undefined) {
        const c = document.createElement("code");
        c.textContent = m[1];
        container.appendChild(c);
      } else if (m[2] !== undefined) {
        container.appendChild(makeWikilink(m[2].trim(), (m[3] || "").trim(), lookup));
      } else if (m[4] !== undefined) {
        const a = document.createElement("a");
        a.href = m[5];
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        appendInline(a, m[4], lookup);
        container.appendChild(a);
      } else if (m[6] !== undefined) wrap("strong", m[6]);
      else if (m[7] !== undefined) wrap("strong", m[7]);
      else if (m[8] !== undefined) wrap("del", m[8]);
      else if (m[9] !== undefined) wrap("em", m[9]);
      else if (m[10] !== undefined) wrap("em", m[10]);
      last = re.lastIndex;
    }
    if (last < text.length) container.appendChild(document.createTextNode(text.slice(last)));
  }

  function appendInlineLines(container, lines, lookup) {
    lines.forEach((line, i) => {
      appendInline(container, line, lookup);
      if (i < lines.length - 1) container.appendChild(document.createElement("br"));
    });
  }

  function renderMarkdown(container, text, lookup) {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
    let i = 0;

    function parseBlocks(stopFn) {
      const frag = document.createDocumentFragment();
      while (i < lines.length) {
        const line = lines[i];
        if (stopFn && stopFn(line)) break;
        if (!line.trim()) {
          i++;
          continue;
        }
        let m;
        if ((m = /^\s*(```|~~~)\s*(\S*)\s*$/.exec(line))) {
          const fence = m[1];
          const buf = [];
          i++;
          while (i < lines.length && !lines[i].trim().startsWith(fence)) buf.push(lines[i++]);
          i++;
          const pre = document.createElement("pre");
          const code = document.createElement("code");
          code.textContent = buf.join("\n");
          pre.appendChild(code);
          frag.appendChild(pre);
        } else if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line))) {
          const h = document.createElement("h" + m[1].length);
          appendInline(h, m[2], lookup);
          frag.appendChild(h);
          i++;
        } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
          frag.appendChild(document.createElement("hr"));
          i++;
        } else if (/^\s*>/.test(line)) {
          const buf = [];
          while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
          const bq = document.createElement("blockquote");
          const sub = renderMarkdownFragment(buf.join("\n"), lookup);
          bq.appendChild(sub);
          frag.appendChild(bq);
        } else if (LIST_RE.test(line)) {
          frag.appendChild(parseList(LIST_RE.exec(line)[1].length));
        } else {
          const buf = [];
          while (
            i < lines.length &&
            lines[i].trim() &&
            !/^\s*(```|~~~)/.test(lines[i]) &&
            !/^#{1,6}\s/.test(lines[i]) &&
            !/^\s*>/.test(lines[i]) &&
            !LIST_RE.test(lines[i]) &&
            !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i])
          ) {
            buf.push(lines[i++]);
          }
          if (!buf.length) {
            buf.push(lines[i++]);
          }
          const p = document.createElement("p");
          appendInlineLines(p, buf, lookup);
          frag.appendChild(p);
        }
      }
      return frag;
    }

    function parseList(indent) {
      const first = LIST_RE.exec(lines[i]);
      const ordered = /\d/.test(first[2]);
      const list = document.createElement(ordered ? "ol" : "ul");
      while (i < lines.length) {
        const m = LIST_RE.exec(lines[i]);
        if (!m) break;
        const ind = m[1].length;
        if (ind < indent) break;
        if (ind > indent) {
          const lastLi = list.lastElementChild;
          if (!lastLi) break;
          lastLi.appendChild(parseList(ind));
          continue;
        }
        if (/\d/.test(m[2]) !== ordered) break;
        const li = document.createElement("li");
        let content = m[3];
        const task = /^\[([ xX])\]\s+(.*)$/.exec(content);
        if (task) {
          li.className = "kg-md-task";
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.disabled = true;
          cb.checked = task[1] !== " ";
          li.appendChild(cb);
          content = task[2];
        }
        appendInline(li, content, lookup);
        list.appendChild(li);
        i++;
      }
      return list;
    }

    container.appendChild(parseBlocks());
  }

  function renderMarkdownFragment(text, lookup) {
    const holder = document.createElement("div");
    renderMarkdown(holder, text, lookup);
    const frag = document.createDocumentFragment();
    while (holder.firstChild) frag.appendChild(holder.firstChild);
    return frag;
  }

  function renderPreview(body) {
    els.preview.innerHTML = "";
    const text = body || "";
    if (!text.trim()) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "Пусто. Нажмите, чтобы написать.";
      els.preview.appendChild(empty);
      return;
    }
    renderMarkdown(els.preview, text, buildTitleLookup());
  }

  function setEditorMode(next) {
    mode = next;
    if (mode === "read") {
      renderPreview(els.body.value);
      els.body.hidden = true;
      els.preview.hidden = false;
    } else {
      els.preview.hidden = true;
      els.body.hidden = false;
    }
  }

  function enterEditMode() {
    if (els.editor.hidden) return;
    setEditorMode("edit");
    window.requestAnimationFrame(() => els.body.focus());
  }

  function enterReadMode() {
    if (els.editor.hidden || mode !== "edit") return;
    if (dirty) saveNote(true);
    setEditorMode("read");
  }

  if (els.preview) {
    els.preview.addEventListener("click", (ev) => {
      if (ev.target.closest(".kg-wikilink")) return;
      enterEditMode();
    });
  }

  document.addEventListener(
    "pointerdown",
    (ev) => {
      if (els.editor.hidden || mode !== "edit") return;
      if (ev.target.closest("#kg-note-body, #kg-note-preview")) return;
      enterReadMode();
    },
    true
  );

  /* ---------- Direct linking (drag point to point on the graph) ---------- */

  async function createDirectLink(source, target) {
    if (!source || !source.resolved || !source.note_id) {
      setStatus("Сначала создайте заметку для этой точки");
      return;
    }
    const targetTitle = (target && target.title || "").trim();
    if (!targetTitle) return;
    try {
      const fresh = await api(noteUrl(source.note_id, "note"));
      const body = fresh.body || "";
      if (hasWikilink(body, targetTitle)) {
        setStatus("Уже связано");
        return;
      }
      const addition = `[[${targetTitle}]]`;
      const newBody = body.trim() ? `${body}\n\n${addition}` : addition;
      const data = await api(noteUrl(source.note_id, "update"), {
        method: "POST",
        body: JSON.stringify({ body: newBody }),
      });
      if (data.graph) setGraph(data.graph);
      if (data.note) syncNoteCache(data.note);
      if (selectedId === source.note_id && data.note) {
        applyNoteToEditor(data.note, { preserveMode: true });
      }
      renderNoteList();
      setStatus(`Связано с «${targetTitle}»`);
    } catch (err) {
      setStatus(err.message || "Не удалось связать");
    }
  }

  async function removeDirectLink(source, target) {
    if (!source || !source.resolved || !source.note_id) return;
    const targetTitle = (target && target.title || "").trim();
    if (!targetTitle) return;
    try {
      const fresh = await api(noteUrl(source.note_id, "note"));
      const body = fresh.body || "";
      const pattern = wikilinkPattern(targetTitle, "gi");
      if (!pattern.test(body)) {
        setStatus("Ссылка не найдена");
        return;
      }
      const newBody = body.replace(wikilinkPattern(targetTitle, "gi"), "").replace(/\n{3,}/g, "\n\n").trim();
      const data = await api(noteUrl(source.note_id, "update"), {
        method: "POST",
        body: JSON.stringify({ body: newBody }),
      });
      if (data.graph) setGraph(data.graph);
      if (data.note) syncNoteCache(data.note);
      if (selectedId === source.note_id && data.note) {
        applyNoteToEditor(data.note, { preserveMode: true });
      }
      renderNoteList();
      setStatus(`Связь с «${targetTitle}» убрана`);
    } catch (err) {
      setStatus(err.message || "Не удалось убрать связь");
    }
  }

  /* ---------- Force-directed graph ---------- */
  const sim = {
    nodes: [],
    edges: [],
    highlightNoteId: null,
    alpha: 1,
    showUnresolved: true,
    showAllLinks: false,
    transform: { x: 0, y: 0, k: 1 },
    dragNode: null,
    panning: false,
    lastX: 0,
    lastY: 0,
    hovered: null,
    linkMode: false,
    linkFrom: null,
    linkPointer: { x: 0, y: 0 },
    hoveredEdge: null,
  };

  function setGraph(next) {
    graph = next || { nodes: [], edges: [] };
    rebuildSimulation(true);
  }

  function rebuildSimulation(preservePositions) {
    const prev = new Map(sim.nodes.map((n) => [n.id, n]));
    const showU = !!els.showUnresolved.checked;
    sim.showUnresolved = showU;
    sim.showAllLinks = !!(els.showAllLinks && els.showAllLinks.checked);

    const rawNodes = (graph.nodes || []).filter((n) => n.resolved || showU);
    const allowed = new Set(rawNodes.map((n) => n.id));
    const nodes = rawNodes.map((n) => {
      const old = preservePositions ? prev.get(n.id) : null;
      return {
        id: n.id,
        note_id: n.note_id,
        title: n.title,
        resolved: !!n.resolved,
        out: 0,
        in: 0,
        treeOut: 0,
        depth: 0,
        parentId: null,
        isRoot: false,
        r: 7,
        x: old ? old.x : 0,
        y: old ? old.y : 0,
        anchorX: old ? old.anchorX : 0,
        anchorY: old ? old.anchorY : 0,
        hasPos: !!old,
        born: old ? old.born : performance.now() + (preservePositions ? 0 : Math.random() * 350),
        hv: old ? old.hv : 0,
        vx: old ? old.vx * 0.2 : 0,
        vy: old ? old.vy * 0.2 : 0,
        fx: null,
        fy: null,
      };
    });

    const idToNode = new Map(nodes.map((n) => [n.id, n]));
    const edges = [];
    const seen = new Set();
    (graph.edges || []).forEach((e) => {
      if (!allowed.has(e.source) || !allowed.has(e.target) || e.source === e.target) return;
      const key = e.source + ">" + e.target;
      if (seen.has(key)) return;
      seen.add(key);
      const s = idToNode.get(e.source);
      const t = idToNode.get(e.target);
      if (!s || !t) return;
      s.out += 1;
      t.in += 1;
      edges.push({ source: s, target: t, primary: false, desired: 150 });
    });

    const hierarchy = buildHierarchy(nodes, edges);
    nodes.forEach((n) => {
      n.r = nodeRadius(n);
    });
    placeNodes(nodes, hierarchy);
    edges.forEach((e) => {
      if (e.primary) {
        e.desired = Math.max(
          115,
          Math.hypot(e.target.anchorX - e.source.anchorX, e.target.anchorY - e.source.anchorY)
        );
      }
    });

    sim.nodes = nodes;
    sim.edges = edges;
    sim.alpha = 1;
    updateStats();
    els.empty.hidden = nodes.length > 0;
  }

  function nodeRadius(n) {
    const base = n.resolved ? 11 : 7;
    const hub = Math.sqrt(n.treeOut) * 4.5;
    return Math.min(31, base + hub + (n.isRoot ? 6 : 0));
  }

  function buildHierarchy(nodes, edges) {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const outgoing = new Map(nodes.map((n) => [n.id, []]));
    const incoming = new Map(nodes.map((n) => [n.id, []]));
    const undirected = new Map(nodes.map((n) => [n.id, []]));
    edges.forEach((e) => {
      outgoing.get(e.source.id).push(e.target);
      incoming.get(e.target.id).push(e.source);
      undirected.get(e.source.id).push(e.target);
      undirected.get(e.target.id).push(e.source);
    });

    const components = [];
    const componentSeen = new Set();
    nodes.forEach((start) => {
      if (componentSeen.has(start.id)) return;
      const list = [];
      const stack = [start];
      componentSeen.add(start.id);
      while (stack.length) {
        const cur = stack.pop();
        list.push(cur);
        undirected.get(cur.id).forEach((next) => {
          if (!componentSeen.has(next.id)) {
            componentSeen.add(next.id);
            stack.push(next);
          }
        });
      }
      components.push({ nodes: list, roots: [] });
    });

    const children = new Map(nodes.map((n) => [n.id, []]));
    components.forEach((component, componentIndex) => {
      const ids = new Set(component.nodes.map((n) => n.id));
      let roots = component.nodes.filter(
        (n) => !incoming.get(n.id).some((source) => ids.has(source.id))
      );
      if (!roots.length) {
        roots = component.nodes
          .slice()
          .sort((a, b) => (b.out - b.in) - (a.out - a.in) || b.out - a.out)
          .slice(0, 1);
      }
      roots.sort((a, b) => b.out - a.out || a.title.localeCompare(b.title, "ru"));

      const depth = new Map();
      const queue = [];
      roots.forEach((root) => {
        depth.set(root.id, 0);
        queue.push(root);
      });
      while (queue.length) {
        const cur = queue.shift();
        outgoing.get(cur.id).forEach((next) => {
          if (!ids.has(next.id)) return;
          const candidate = depth.get(cur.id) + 1;
          if (!depth.has(next.id) || candidate < depth.get(next.id)) {
            depth.set(next.id, candidate);
            queue.push(next);
          }
        });
      }
      component.nodes
        .filter((n) => !depth.has(n.id))
        .sort((a, b) => b.out - a.out)
        .forEach((root) => {
          roots.push(root);
          depth.set(root.id, 0);
        });

      component.nodes.forEach((n) => {
        n.depth = depth.get(n.id) || 0;
        n.component = componentIndex;
        n.isRoot = roots.includes(n);
        if (n.isRoot) return;
        const candidates = incoming
          .get(n.id)
          .filter((source) => ids.has(source.id) && (depth.get(source.id) || 0) < n.depth)
          .sort(
            (a, b) =>
              (depth.get(b.id) || 0) - (depth.get(a.id) || 0) ||
              b.out - a.out ||
              a.title.localeCompare(b.title, "ru")
          );
        let parent = candidates[0];
        if (!parent) {
          parent = undirected
            .get(n.id)
            .filter((other) => ids.has(other.id) && (depth.get(other.id) || 0) < n.depth)
            .sort((a, b) => (depth.get(b.id) || 0) - (depth.get(a.id) || 0))[0];
        }
        if (parent) {
          n.parentId = parent.id;
          children.get(parent.id).push(n);
        } else {
          n.isRoot = true;
          roots.push(n);
        }
      });

      component.roots = Array.from(new Map(roots.map((n) => [n.id, n])).values());
    });

    edges.forEach((e) => {
      e.primary = e.target.parentId === e.source.id;
    });
    nodes.forEach((n) => {
      n.treeOut = children.get(n.id).length;
    });
    return { components, children, byId };
  }

  function placeNodes(nodes, hierarchy) {
    const weights = new Map();
    const subtreeWeight = (node) => {
      if (weights.has(node.id)) return weights.get(node.id);
      const kids = hierarchy.children.get(node.id) || [];
      const value = Math.max(1, kids.reduce((sum, child) => sum + subtreeWeight(child), 0));
      weights.set(node.id, value);
      return value;
    };

    const layouts = hierarchy.components.map((component) => {
      const placed = new Set();
      const placeBranch = (parent, startAngle, span) => {
        if (placed.has(parent.id)) return;
        placed.add(parent.id);
        const kids = (hierarchy.children.get(parent.id) || [])
          .slice()
          .sort((a, b) => subtreeWeight(b) - subtreeWeight(a) || a.title.localeCompare(b.title, "ru"));
        if (!kids.length) return;
        const total = kids.reduce((sum, child) => sum + subtreeWeight(child), 0);
        const distance =
          108 +
          Math.min(90, Math.sqrt(subtreeWeight(parent)) * 21) +
          Math.max(0, kids.length - 5) * 7;
        let cursor = startAngle;
        kids.forEach((child) => {
          const share = span * (subtreeWeight(child) / total);
          const angle = cursor + share / 2;
          child.anchorX = parent.anchorX + Math.cos(angle) * distance;
          child.anchorY = parent.anchorY + Math.sin(angle) * distance;
          placeBranch(child, cursor + share * 0.06, Math.max(0.55, share * 0.88));
          cursor += share;
        });
      };

      const roots = component.roots
        .slice()
        .sort((a, b) => subtreeWeight(b) - subtreeWeight(a) || a.title.localeCompare(b.title, "ru"));
      if (roots.length === 1) {
        roots[0].anchorX = 0;
        roots[0].anchorY = 0;
        placeBranch(roots[0], -Math.PI / 2, Math.PI * 2);
      } else {
        const radius = Math.max(160, roots.length * 48);
        roots.forEach((root, index) => {
          const angle = -Math.PI / 2 + (index / roots.length) * Math.PI * 2;
          root.anchorX = Math.cos(angle) * radius;
          root.anchorY = Math.sin(angle) * radius;
          placeBranch(root, angle - Math.PI / roots.length, (Math.PI * 2) / roots.length);
        });
      }

      const xs = component.nodes.map((n) => n.anchorX);
      const ys = component.nodes.map((n) => n.anchorY);
      return {
        component,
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
      };
    });

    let rowX = 0;
    let rowY = 0;
    let rowHeight = 0;
    const maxRowWidth = 1500;
    layouts
      .sort((a, b) => b.component.nodes.length - a.component.nodes.length)
      .forEach((layout) => {
        const width = Math.max(140, layout.maxX - layout.minX + 180);
        const height = Math.max(140, layout.maxY - layout.minY + 180);
        if (rowX > 0 && rowX + width > maxRowWidth) {
          rowX = 0;
          rowY += rowHeight + 140;
          rowHeight = 0;
        }
        const dx = rowX - layout.minX + 90;
        const dy = rowY - layout.minY + 90;
        layout.component.nodes.forEach((n) => {
          n.anchorX += dx;
          n.anchorY += dy;
        });
        rowX += width + 140;
        rowHeight = Math.max(rowHeight, height);
      });

    const minX = Math.min(...nodes.map((n) => n.anchorX));
    const maxX = Math.max(...nodes.map((n) => n.anchorX));
    const minY = Math.min(...nodes.map((n) => n.anchorY));
    const maxY = Math.max(...nodes.map((n) => n.anchorY));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const baseWidth = Math.max(1, maxX - minX);
    const baseHeight = Math.max(1, maxY - minY);
    const pane = els.canvas.parentElement;
    const paneAspect = Math.max(0.75, Math.min(2.8, pane.clientWidth / Math.max(1, pane.clientHeight)));
    const baseAspect = baseWidth / baseHeight;
    const stretch = Math.max(0.72, Math.min(1.55, Math.sqrt(paneAspect / baseAspect)));
    nodes.forEach((n) => {
      n.anchorX = (n.anchorX - centerX) * stretch;
      n.anchorY = (n.anchorY - centerY) / stretch;
      if (!n.hasPos) {
        n.x = n.anchorX;
        n.y = n.anchorY;
      }
    });
  }

  function updateStats() {
    /* Stats chip removed from the toolbar to free graph space. */
  }

  function stepSimulation() {
    const nodes = sim.nodes;
    const edges = sim.edges;
    if (!nodes.length) return;

    const alpha = sim.alpha;
    const n = nodes.length;
    const charge = -175;

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist2 = dx * dx + dy * dy || 0.01;
        let dist = Math.sqrt(dist2);
        const wa = 1 + a.treeOut * 0.55;
        const wb = 1 + b.treeOut * 0.55;
        let force = (charge * alpha * Math.sqrt(wa * wb)) / Math.max(dist2, 100);
        const minDist = a.r + b.r + 24;
        if (dist < minDist) force -= (minDist - dist) * 0.5 * alpha;
        let fx = (dx / dist) * force;
        let fy = (dy / dist) * force;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
    }

    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (!e.primary) continue;
      const a = e.source;
      const b = e.target;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      let diff = dist - e.desired;
      let force = diff * 0.035 * alpha;
      let fx = (dx / dist) * force;
      let fy = (dy / dist) * force;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    for (let i = 0; i < n; i++) {
      const node = nodes[i];
      node.vx += (node.anchorX - node.x) * 0.018 * alpha;
      node.vy += (node.anchorY - node.y) * 0.018 * alpha;
      if (node.fx != null) {
        node.x = node.fx;
        node.vx = 0;
      } else {
        node.vx *= 0.85;
        node.x += node.vx;
      }
      if (node.fy != null) {
        node.y = node.fy;
        node.vy = 0;
      } else {
        node.vy *= 0.85;
        node.y += node.vy;
      }
    }

    sim.alpha = Math.max(0.002, alpha * 0.985);
  }

  function resizeCanvas() {
    const canvas = els.canvas;
    const parent = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    return { w, h, dpr };
  }

  function screenToWorld(sx, sy, size) {
    const t = sim.transform;
    return {
      x: (sx - size.w / 2 - t.x) / t.k,
      y: (sy - size.h / 2 - t.y) / t.k,
    };
  }

  function findNodeAt(sx, sy, size) {
    const p = screenToWorld(sx, sy, size);
    let best = null;
    let bestDist = Infinity;
    for (let i = sim.nodes.length - 1; i >= 0; i--) {
      const n = sim.nodes[i];
      const dx = n.x - p.x;
      const dy = n.y - p.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const r = n.r + 4 / sim.transform.k;
      if (d < r && d < bestDist) {
        best = n;
        bestDist = d;
      }
    }
    return best;
  }

  function distToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + t * dx;
    const cy = ay + t * dy;
    const ddx = px - cx;
    const ddy = py - cy;
    return Math.sqrt(ddx * ddx + ddy * ddy);
  }

  function findEdgeAt(sx, sy, size) {
    const p = screenToWorld(sx, sy, size);
    let best = null;
    let bestDist = 8 / sim.transform.k;
    for (const e of sim.edges) {
      if (!e.primary && !sim.showAllLinks) continue;
      const d = distToSegment(p.x, p.y, e.source.x, e.source.y, e.target.x, e.target.y);
      if (d < bestDist) {
        best = e;
        bestDist = d;
      }
    }
    return best;
  }

  const easeOutBack = (t) => {
    const c = 1.70158;
    const x = t - 1;
    return 1 + (c + 1) * x * x * x + c * x * x;
  };

  function drawArrow(ctx, x, y, angle, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-size, size * 0.5);
    ctx.lineTo(-size * 0.72, 0);
    ctx.lineTo(-size, -size * 0.5);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    const canvas = els.canvas;
    const ctx = canvas.getContext("2d");
    const colors = graphTheme();
    const size = resizeCanvas();
    const { w, h, dpr } = size;
    const now = performance.now();
    const k = sim.transform.k;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (sim.alpha > 0.003) stepSimulation();

    ctx.save();
    ctx.translate(w / 2 + sim.transform.x, h / 2 + sim.transform.y);
    ctx.scale(k, k);

    const hlId = sim.highlightNoteId;
    const hover = sim.hovered;
    const neighborIds = new Set();
    const focusIds = new Set();
    if (hlId || hover) {
      if (hover) focusIds.add(hover.id);
      sim.nodes.forEach((n) => {
        if (hlId && n.note_id === hlId) focusIds.add(n.id);
      });
      sim.edges.forEach((e) => {
        if (focusIds.has(e.source.id) || focusIds.has(e.target.id)) {
          neighborIds.add(e.source.id);
          neighborIds.add(e.target.id);
        }
      });
      focusIds.forEach((id) => neighborIds.add(id));
    }
    const dimming = neighborIds.size > 0;

    sim.nodes.forEach((n) => {
      const target = hover && hover.id === n.id ? 1 : 0;
      n.hv = (n.hv || 0) + (target - (n.hv || 0)) * 0.2;
      const age = Math.max(0, now - (n.born || 0)) / 520;
      n.appear = age >= 1 ? 1 : Math.max(0, easeOutBack(age));
      n.fade = Math.min(1, age * 1.6);
      n.dr = n.r * n.appear * (1 + 0.14 * n.hv);
    });

    sim.edges.forEach((e, idx) => {
      const secondaryVisible =
        sim.showAllLinks || focusIds.has(e.source.id) || focusIds.has(e.target.id);
      if (!e.primary && !secondaryVisible) return;
      const secondary = !e.primary;
      const removable = sim.linkMode && !sim.linkFrom && sim.hoveredEdge === e;
      const active =
        removable || !dimming || (neighborIds.has(e.source.id) && neighborIds.has(e.target.id));
      const a = e.source;
      const b = e.target;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const ux = dx / dist;
      const uy = dy / dist;
      const sx = a.x + ux * a.dr;
      const sy = a.y + uy * a.dr;
      const ex = b.x - ux * (b.dr + 2);
      const ey = b.y - uy * (b.dr + 2);
      if ((ex - sx) * ux + (ey - sy) * uy <= 0) return;
      const fade = Math.min(a.fade, b.fade);

      let stroke;
      let width;
      if (removable) {
        stroke = withAlpha(colors.danger, 0.95);
        width = 2.6 / k;
      } else {
        const grad = ctx.createLinearGradient(sx, sy, ex, ey);
        grad.addColorStop(
          0,
          withAlpha(colors.accent, (secondary ? (active ? 0.09 : 0.035) : (active ? 0.22 : 0.08)) * fade)
        );
        grad.addColorStop(
          1,
          withAlpha(colors.accent, (secondary ? (active ? 0.32 : 0.08) : (active ? 0.75 : 0.16)) * fade)
        );
        stroke = grad;
        width = (secondary ? (active ? 0.9 : 0.65) : (active ? 1.8 : 1.1)) / k;
      }
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      if (secondary) ctx.setLineDash([4 / k, 5 / k]);
      ctx.stroke();
      if (secondary) ctx.setLineDash([]);

      const arrowColor = removable
        ? withAlpha(colors.danger, 0.95)
        : withAlpha(colors.accent, (secondary ? (active ? 0.38 : 0.1) : (active ? 0.85 : 0.2)) * fade);
      drawArrow(ctx, ex, ey, Math.atan2(uy, ux), (secondary ? 6 : 8) / k, arrowColor);

      if (!secondary && active && !removable && fade > 0.9 && dist > 40) {
        const t = ((now / 2600 + idx * 0.137) % 1 + 1) % 1;
        const px = sx + (ex - sx) * t;
        const py = sy + (ey - sy) * t;
        const pulse = Math.sin(t * Math.PI);
        ctx.beginPath();
        ctx.arc(px, py, (1.6 + pulse) / k, 0, Math.PI * 2);
        ctx.fillStyle = withAlpha(colors.accent, 0.35 + 0.5 * pulse);
        ctx.fill();
      }
    });

    if (sim.linkMode && sim.linkFrom) {
      const from = sim.linkFrom;
      const px = sim.linkPointer.x;
      const py = sim.linkPointer.y;
      const overTarget = sim.hovered && sim.hovered.id !== from.id;
      const dx = px - from.x;
      const dy = py - from.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      ctx.beginPath();
      ctx.moveTo(from.x + (dx / dist) * from.dr, from.y + (dy / dist) * from.dr);
      ctx.lineTo(px, py);
      ctx.strokeStyle = withAlpha(colors.accent, 0.9);
      ctx.lineWidth = 2 / k;
      ctx.setLineDash([6 / k, 5 / k]);
      ctx.lineDashOffset = (-now / 40) / k;
      ctx.stroke();
      ctx.setLineDash([]);
      if (!overTarget && dist > from.dr + 24) {
        const gr = 13 + Math.sin(now / 220) * 1.5;
        ctx.beginPath();
        ctx.arc(px, py, gr, 0, Math.PI * 2);
        ctx.fillStyle = withAlpha(colors.accent, 0.14);
        ctx.fill();
        ctx.strokeStyle = withAlpha(colors.accent, 0.9);
        ctx.lineWidth = 1.6 / k;
        ctx.setLineDash([4 / k, 3 / k]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(px - 5, py);
        ctx.lineTo(px + 5, py);
        ctx.moveTo(px, py - 5);
        ctx.lineTo(px, py + 5);
        ctx.strokeStyle = withAlpha(colors.accent, 0.95);
        ctx.lineWidth = 1.8 / k;
        ctx.stroke();
      }
    }

    sim.nodes.forEach((n) => {
      const selected = hlId && n.note_id === hlId;
      const active = !dimming || neighborIds.has(n.id);
      const r = n.dr + (selected ? 2 : 0);
      if (r <= 0.2) return;
      const hovered = hover && hover.id === n.id;

      if (selected) {
        const pulse = (now % 1800) / 1800;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 4 + pulse * 14, 0, Math.PI * 2);
        ctx.strokeStyle = withAlpha(colors.accent, 0.5 * (1 - pulse));
        ctx.lineWidth = 2 / k;
        ctx.stroke();
      }

      ctx.save();
      ctx.globalAlpha = n.fade;
      if (n.resolved) {
        ctx.shadowColor =
          selected || hovered ? withAlpha(colors.accent, 0.75) : "rgba(10, 16, 40, 0.4)";
        ctx.shadowBlur = (selected || hovered ? 22 : 12) * dpr;
        ctx.shadowOffsetY = (selected || hovered ? 0 : 4) * dpr;
        const grad = ctx.createRadialGradient(
          n.x - r * 0.35, n.y - r * 0.4, r * 0.1, n.x, n.y, r
        );
        if (selected) {
          grad.addColorStop(0, "rgba(255,255,255,0.85)");
          grad.addColorStop(0.35, colors.accent);
          grad.addColorStop(1, colors.accentDim);
        } else if (active) {
          grad.addColorStop(0, colors.accent);
          grad.addColorStop(1, colors.accentDim);
        } else {
          grad.addColorStop(0, withAlpha(colors.accent, 0.3));
          grad.addColorStop(1, withAlpha(colors.accentDim, 0.3));
        }
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = withAlpha("#ffffff", active ? 0.38 : 0.12);
        ctx.lineWidth = 1.2 / k;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = withAlpha(colors.muted, active ? 0.28 : 0.1);
        ctx.fill();
        ctx.strokeStyle = withAlpha(colors.muted, active ? 0.9 : 0.3);
        ctx.lineWidth = 1.3 / k;
        ctx.setLineDash([3 / k, 3 / k]);
        ctx.lineDashOffset = (-now / 120) / k;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    });

    const occupiedLabels = [];
    const overlaps = (a, b) =>
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const labelNodes = sim.nodes
      .slice()
      .sort((a, b) => {
        const aFocus = (hover && hover.id === a.id) || (hlId && a.note_id === hlId) ? 1 : 0;
        const bFocus = (hover && hover.id === b.id) || (hlId && b.note_id === hlId) ? 1 : 0;
        return (
          bFocus - aFocus ||
          Number(b.isRoot) - Number(a.isRoot) ||
          b.treeOut - a.treeOut ||
          a.depth - b.depth
        );
      });
    labelNodes.forEach((n) => {
      const selected = !!(hlId && n.note_id === hlId);
      const hovered = !!(hover && hover.id === n.id);
      const active = !dimming || neighborIds.has(n.id);
      const important = selected || hovered || n.isRoot || n.treeOut > 0;
      if (n.fade <= 0.5) return;

      const fs = important ? 13.5 + Math.min(1.5, n.treeOut * 0.28) : 11.5;
      ctx.font = `${important ? 650 : 500} ${fs / k}px "Segoe UI", system-ui, sans-serif`;
      const maxChars = selected || hovered ? 44 : important ? 20 : 15;
      const label = n.title.length > maxChars ? n.title.slice(0, maxChars - 1) + "…" : n.title;
      const width = ctx.measureText(label).width;
      const height = (fs + 5) / k;
      const parent = n.parentId ? sim.nodes.find((candidate) => candidate.id === n.parentId) : null;
      const r = n.dr + (selected ? 2 : 0);
      const dx = parent ? n.x - parent.x : 0;
      const dy = parent ? n.y - parent.y : 1;
      const horizontal = Math.abs(dx) > Math.abs(dy) * 0.8;
      let align = "center";
      let baseline = "top";
      let tx = n.x;
      let ty = n.y + r + 5 / k;
      if (horizontal) {
        align = dx >= 0 ? "left" : "right";
        baseline = "middle";
        tx = n.x + (dx >= 0 ? 1 : -1) * (r + 6 / k);
        ty = n.y;
      } else if (dy < 0) {
        baseline = "bottom";
        ty = n.y - r - 5 / k;
      }
      const screenX = w / 2 + sim.transform.x + n.x * k;
      const screenY = h / 2 + sim.transform.y + n.y * k;
      if (!horizontal && screenY > h - 34) {
        baseline = "bottom";
        ty = n.y - r - 5 / k;
      } else if (!horizontal && screenY < 76) {
        baseline = "top";
        ty = n.y + r + 5 / k;
      }
      if (horizontal && screenX > w - 78) {
        align = "right";
        tx = n.x - r - 6 / k;
      } else if (horizontal && screenX < 78) {
        align = "left";
        tx = n.x + r + 6 / k;
      }

      const makeRect = (x, y) => {
        let left;
        if (align === "left") left = x;
        else if (align === "right") left = x - width;
        else left = x - width / 2;
        let top;
        if (baseline === "top") top = y;
        else if (baseline === "bottom") top = y - height;
        else top = y - height / 2;
        return {
          left: left - 2 / k,
          right: left + width + 2 / k,
          top: top - 1 / k,
          bottom: top + height + 1 / k,
        };
      };

      const offsets = [
        0,
        11 / k,
        -11 / k,
        22 / k,
        -22 / k,
        33 / k,
        -33 / k,
        44 / k,
        -44 / k,
        55 / k,
        -55 / k,
        66 / k,
        -66 / k,
      ];
      const screenRect = (candidate) => ({
        left: w / 2 + sim.transform.x + candidate.left * k,
        right: w / 2 + sim.transform.x + candidate.right * k,
        top: h / 2 + sim.transform.y + candidate.top * k,
        bottom: h / 2 + sim.transform.y + candidate.bottom * k,
      });
      let rect = makeRect(tx, ty);
      let best = { x: tx, y: ty, rect, score: Infinity };
      for (const offset of offsets) {
        const candidateX = horizontal ? tx : tx + offset;
        const candidateY = horizontal ? ty + offset : ty;
        const candidate = makeRect(candidateX, candidateY);
        const sr = screenRect(candidate);
        const overflow =
          Math.max(0, 4 - sr.left) +
          Math.max(0, sr.right - (w - 4)) +
          Math.max(0, 54 - sr.top) +
          Math.max(0, sr.bottom - (h - 4));
        const collisions = occupiedLabels.reduce(
          (count, other) => count + Number(overlaps(candidate, other)),
          0
        );
        const score = collisions * 1000 + overflow;
        if (score < best.score) best = { x: candidateX, y: candidateY, rect: candidate, score };
        if (score === 0) break;
      }
      tx = best.x;
      ty = best.y;
      rect = best.rect;
      occupiedLabels.push(rect);

      ctx.save();
      ctx.globalAlpha = n.fade * (active ? 1 : 0.34);
      ctx.textAlign = align;
      ctx.textBaseline = baseline;
      ctx.lineJoin = "round";
      ctx.lineWidth = 1.8 / k;
      ctx.strokeStyle = withAlpha(colors.bg, 0.86);
      ctx.strokeText(label, tx, ty);
      ctx.fillStyle = n.resolved ? withAlpha(colors.text, 0.96) : withAlpha(colors.muted, 0.95);
      ctx.fillText(label, tx, ty);
      ctx.restore();
    });

    ctx.restore();
    requestAnimationFrame(draw);
  }

  function fitView() {
    if (!sim.nodes.length) {
      sim.transform = { x: 0, y: 0, k: 1 };
      return;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    sim.nodes.forEach((n) => {
      minX = Math.min(minX, n.x);
      maxX = Math.max(maxX, n.x);
      minY = Math.min(minY, n.y);
      maxY = Math.max(maxY, n.y);
    });
    const bw = Math.max(40, maxX - minX);
    const bh = Math.max(40, maxY - minY);
    const parent = els.canvas.parentElement;
    const horizontalPad = 150;
    const topInset = 62;
    const bottomPad = 34;
    const availableWidth = Math.max(80, parent.clientWidth - horizontalPad);
    const availableHeight = Math.max(80, parent.clientHeight - topInset - bottomPad);
    const fittedScale = Math.min(
      1.8,
      Math.max(0.2, Math.min(availableWidth / bw, availableHeight / bh))
    );
    const k = fittedScale * 0.92;
    sim.transform.k = k;
    sim.transform.x = (-(minX + maxX) / 2) * k;
    sim.transform.y = (topInset - bottomPad) / 2 - ((minY + maxY) / 2) * k;
  }

  function canvasPos(evt) {
    const rect = els.canvas.getBoundingClientRect();
    return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
  }

  els.canvas.addEventListener("wheel", (evt) => {
    evt.preventDefault();
    const size = { w: els.canvas.clientWidth, h: els.canvas.clientHeight };
    const p = canvasPos(evt);
    const before = screenToWorld(p.x, p.y, size);
    const factor = evt.deltaY < 0 ? 1.1 : 0.9;
    sim.transform.k = Math.min(3.5, Math.max(0.25, sim.transform.k * factor));
    const after = screenToWorld(p.x, p.y, size);
    sim.transform.x += (after.x - before.x) * sim.transform.k;
    sim.transform.y += (after.y - before.y) * sim.transform.k;
  }, { passive: false });

  els.canvas.addEventListener("pointerdown", (evt) => {
    const size = { w: els.canvas.clientWidth, h: els.canvas.clientHeight };
    const p = canvasPos(evt);
    const node = findNodeAt(p.x, p.y, size);
    els.canvas.setPointerCapture(evt.pointerId);
    if (sim.linkMode) {
      if (node) {
        if (!node.resolved) {
          setStatus("Сначала создайте заметку для этой точки");
          return;
        }
        sim.linkFrom = node;
        sim.linkPointer = screenToWorld(p.x, p.y, size);
      } else {
        const edge = findEdgeAt(p.x, p.y, size);
        if (edge) {
          removeDirectLink(edge.source, edge.target);
        } else {
          sim.panning = true;
          sim.lastX = evt.clientX;
          sim.lastY = evt.clientY;
        }
      }
      return;
    }
    if (node) {
      sim.dragNode = node;
      node.fx = node.x;
      node.fy = node.y;
      sim.alpha = Math.max(sim.alpha, 0.3);
    } else {
      sim.panning = true;
      sim.lastX = evt.clientX;
      sim.lastY = evt.clientY;
    }
  });

  els.canvas.addEventListener("pointermove", (evt) => {
    const size = { w: els.canvas.clientWidth, h: els.canvas.clientHeight };
    const p = canvasPos(evt);
    if (sim.linkMode) {
      if (sim.linkFrom) {
        sim.linkPointer = screenToWorld(p.x, p.y, size);
        sim.hovered = findNodeAt(p.x, p.y, size);
        sim.hoveredEdge = null;
      } else if (sim.panning) {
        sim.transform.x += evt.clientX - sim.lastX;
        sim.transform.y += evt.clientY - sim.lastY;
        sim.lastX = evt.clientX;
        sim.lastY = evt.clientY;
      } else {
        sim.hovered = findNodeAt(p.x, p.y, size);
        sim.hoveredEdge = sim.hovered ? null : findEdgeAt(p.x, p.y, size);
      }
      els.canvas.style.cursor = sim.panning ? "grabbing" : "crosshair";
      return;
    }
    if (sim.dragNode) {
      const world = screenToWorld(p.x, p.y, size);
      sim.dragNode.fx = world.x;
      sim.dragNode.fy = world.y;
      sim.alpha = Math.max(sim.alpha, 0.2);
    } else if (sim.panning) {
      sim.transform.x += evt.clientX - sim.lastX;
      sim.transform.y += evt.clientY - sim.lastY;
      sim.lastX = evt.clientX;
      sim.lastY = evt.clientY;
    } else {
      sim.hovered = findNodeAt(p.x, p.y, size);
      els.canvas.style.cursor = sim.hovered ? "pointer" : "grab";
    }
  });

  function endPointer(evt) {
    if (sim.linkMode && sim.linkFrom) {
      const size = { w: els.canvas.clientWidth, h: els.canvas.clientHeight };
      const p = canvasPos(evt);
      const target = findNodeAt(p.x, p.y, size);
      const source = sim.linkFrom;
      sim.linkFrom = null;
      if (target && target.id !== source.id) {
        createDirectLink(source, target);
      } else if (!target) {
        const world = screenToWorld(p.x, p.y, size);
        const far = Math.hypot(world.x - source.x, world.y - source.y) > source.r + 24 / sim.transform.k;
        if (far) createLinkedNote(source, world);
      }
    }
    if (sim.dragNode) {
      const node = sim.dragNode;
      node.fx = null;
      node.fy = null;
      sim.dragNode = null;
    }
    sim.panning = false;
    try {
      els.canvas.releasePointerCapture(evt.pointerId);
    } catch (_) {}
  }

  els.canvas.addEventListener("pointerup", endPointer);
  els.canvas.addEventListener("pointercancel", endPointer);

  els.canvas.addEventListener("click", (evt) => {
    if (sim.linkMode) return;
    const size = { w: els.canvas.clientWidth, h: els.canvas.clientHeight };
    const p = canvasPos(evt);
    const node = findNodeAt(p.x, p.y, size);
    if (!node) return;
    if (node.resolved && node.note_id) {
      openNote(node.note_id);
    } else {
      createNote(node.title);
    }
  });

  els.canvas.addEventListener("dblclick", (evt) => {
    if (sim.linkMode) return;
    const size = { w: els.canvas.clientWidth, h: els.canvas.clientHeight };
    const p = canvasPos(evt);
    const node = findNodeAt(p.x, p.y, size);
    if (!node) createNote("");
  });

  function setLinkMode(next) {
    sim.linkMode = next;
    sim.linkFrom = null;
    sim.hoveredEdge = null;
    if (els.linkModeBtn) {
      els.linkModeBtn.classList.toggle("is-active", next);
      els.linkModeBtn.setAttribute("aria-pressed", next ? "true" : "false");
    }
    if (els.linkHint) els.linkHint.hidden = !next;
    els.canvas.style.cursor = next ? "crosshair" : "grab";
    setStatus(next ? "Режим связи включён" : "");
  }

  if (els.linkModeBtn) {
    els.linkModeBtn.addEventListener("click", () => setLinkMode(!sim.linkMode));
  }

  if (els.searchToggle && els.searchPopover) {
    els.searchToggle.addEventListener("click", () => {
      setSearchOpen(els.searchPopover.hidden);
    });
    document.addEventListener("pointerdown", (evt) => {
      if (
        !els.searchPopover.hidden &&
        !els.searchPopover.contains(evt.target) &&
        !els.searchToggle.contains(evt.target)
      ) {
        setSearchOpen(false);
      }
    });
  }

  document.addEventListener("keydown", (evt) => {
    if (evt.key !== "Escape") return;
    if (els.searchPopover && !els.searchPopover.hidden) {
      setSearchOpen(false);
      return;
    }
    if (sim.linkFrom) {
      sim.linkFrom = null;
      return;
    }
    if (sim.linkMode) {
      setLinkMode(false);
      return;
    }
    if (!els.editor.hidden) closeEditor();
  });

  document.getElementById("kg-new-note")?.addEventListener("click", () => createNote(""));
  document.getElementById("kg-close-editor")?.remove();
  document.getElementById("kg-delete-note").addEventListener("click", deleteNote);
  els.privateToggle?.addEventListener("change", () => {
    setNotePrivate(!!els.privateToggle.checked);
  });
  const importBtn = document.getElementById("kg-import-todo");
  if (importBtn && urls.importTodo) {
    importBtn.addEventListener("click", async () => {
      const ok = await uiConfirm(
        "Импортировать проекты и задачи из TO-DO в граф знаний?\nСуществующие заметки с теми же названиями будут обновлены.",
        { okText: "Импортировать", danger: false }
      );
      if (!ok) return;
      importBtn.disabled = true;
      try {
        const res = await fetch(urls.importTodo, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "X-Requested-With": "fetch",
          },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Ошибка импорта");
        if (data.graph) setGraph(data.graph);
        if (Array.isArray(data.notes_list)) notes = data.notes_list;
        else {
          const listed = await api(urls.notes);
          notes = listed.notes || [];
        }
        renderNoteList();
        setTimeout(fitView, 200);
        setStatus(
          `Импорт: ${data.projects || 0} проектов, ${data.cards || 0} задач`
        );
      } catch (err) {
        setStatus(err.message || "Ошибка импорта");
      } finally {
        importBtn.disabled = false;
      }
    });
  }
  document.getElementById("kg-fit").addEventListener("click", () => {
    fitView();
  });
  document.getElementById("kg-reheat").addEventListener("click", () => {
    rebuildSimulation(false);
    sim.alpha = 1;
    setTimeout(fitView, 400);
  });
  if (els.showUnresolved) {
    els.showUnresolved.addEventListener("change", () => rebuildSimulation(true));
  }
  if (els.showAllLinks) {
    els.showAllLinks.addEventListener("change", () => {
      sim.showAllLinks = !!els.showAllLinks.checked;
      updateStats();
    });
  }
  if (els.search) els.search.addEventListener("input", renderNoteList);
  els.title.addEventListener("input", scheduleSave);
  els.body.addEventListener("input", scheduleSave);
  els.title.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (mode === "read") setEditorMode("edit");
      els.body.focus();
    }
  });

  window.addEventListener("beforeunload", () => {
    if (dirty) {
      navigator.sendBeacon?.(
        noteUrl(selectedId, "update"),
        new Blob([JSON.stringify({ title: els.title.value, body: els.body.value })], {
          type: "application/json",
        })
      );
    }
  });

  rebuildSimulation(false);
  renderNoteList();
  if (
    restoreNoteId != null &&
    notes.some((note) => note.id === restoreNoteId)
  ) {
    openNote(restoreNoteId);
  }
  requestAnimationFrame(draw);
  setTimeout(fitView, 50);
  setTimeout(fitView, 1400);
  window.addEventListener("resize", () => {
    /* canvas resizes each frame */
  });
})();
