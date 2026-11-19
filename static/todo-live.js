/* Автообновление TO-DO: если данные изменились (например, агентом), страница перезагружается. */
(function () {
  const POLL_MS = 2000;
  let baseline = null;
  let busy = false;

  async function fetchVersion() {
    const res = await fetch("/api/todo/version", { cache: "no-store" });
    if (!res.ok) throw new Error("bad status");
    return (await res.json()).version;
  }

  function userIsBusy() {
    if (document.querySelector(".modal:not([hidden])")) return true;
    if (document.querySelector(".is-dragging, .is-column-dragging")) return true;
    const a = document.activeElement;
    return !!(a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable));
  }

  async function tick() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const v = await fetchVersion();
      if (baseline === null) baseline = v;
      else if (v !== baseline && !userIsBusy()) window.location.reload();
    } catch (e) {
      /* сервер недоступен — попробуем в следующий раз */
    } finally {
      busy = false;
    }
  }

  // Собственные изменения пользователя не должны вызывать перезагрузку.
  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const res = await origFetch(input, init);
    const method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
    if (method !== "GET" && res.ok && baseline !== null) {
      fetchVersion().then((v) => { baseline = v; }).catch(() => {});
    }
    return res;
  };

  document.addEventListener("visibilitychange", tick);
  setInterval(tick, POLL_MS);
  tick();
})();
