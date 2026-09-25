/* Sidebar widget: shows the running countdown task from the tracker on every
   page and notifies when its time runs out. Never throws into the page. */
(function () {
  const box = document.getElementById("tracker-mini");
  if (!box) return;
  const timeEl = document.getElementById("tracker-mini-time");
  const titleEl = document.getElementById("tracker-mini-title");
  const barEl = document.getElementById("tracker-mini-bar");
  const originalTitle = document.title;

  let active = null; // { id, title, budget_seconds, remaining_seconds, running_since }
  let finishing = false;

  function fmt(total) {
    const s = Math.max(0, Math.round(total));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(r).padStart(2, "0");
    return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
  }

  function remainingOf(item) {
    const started = new Date(item.running_since).getTime();
    if (isNaN(started)) return item.remaining_seconds;
    return item.remaining_seconds - (Date.now() - started) / 1000;
  }

  function remaining() {
    return active ? remainingOf(active) : 0;
  }

  function render() {
    if (!active) {
      box.hidden = true;
      document.title = originalTitle;
      return;
    }
    const left = remaining();
    box.hidden = false;
    timeEl.textContent = fmt(left);
    titleEl.textContent = active.title;
    box.title = `${active.title}: осталось ${fmt(left)}`;
    if (active.budget_seconds) {
      const pct = ((active.budget_seconds - left) / active.budget_seconds) * 100;
      barEl.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    }
    document.title = `${fmt(left)} · ${originalTitle}`;
  }

  function notifyFinished(title) {
    const message = `Время задачи «${title}» истекло`;
    try {
      if (window.uiToast) window.uiToast(message, "success", 0);
    } catch (_) {}
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("TimeKeeper", { body: message });
      }
    } catch (_) {}
  }

  async function refresh() {
    try {
      const res = await fetch(box.dataset.activeUrl, { headers: { "X-Requested-With": "fetch" } });
      if (!res.ok) throw new Error("failed");
      const data = await res.json();
      const prev = active;
      active = data.active || null;
      // Stopped elsewhere (e.g. the tracker page paused it at zero): still notify.
      if (prev && !active && !finishing && remainingOf(prev) <= 1) notifyFinished(prev.title);
    } catch (_) {
      // keep showing the last known state; try again on the next poll
    }
    render();
  }

  async function finish() {
    if (finishing || !active) return;
    finishing = true;
    const done = active;
    try {
      // Stops the task on the server so the spent time is saved.
      const url = box.dataset.pauseUrl.replace("111111", String(done.id));
      await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" },
        body: "{}",
      });
    } catch (_) {}
    active = null;
    render();
    notifyFinished(done.title);
    document.dispatchEvent(new CustomEvent("tracker:changed"));
    finishing = false;
  }

  setInterval(() => {
    if (!active) return;
    render();
    if (remaining() <= 0) finish();
  }, 1000);
  setInterval(refresh, 15000);
  document.addEventListener("tracker:changed", () => {
    if (!finishing) refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  refresh();
})();
