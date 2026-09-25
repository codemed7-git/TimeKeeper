/* In-page replacements for the browser's alert() / confirm() dialogs.
   - window.uiConfirm(message, opts) -> Promise<boolean>
   - window.uiToast(message, type)   (window.alert is routed here)
   - <form data-confirm="..."> asks for confirmation before submitting. */
(function () {
  let toastHost = null;

  function getToastHost() {
    if (!toastHost) {
      toastHost = document.createElement("div");
      toastHost.className = "ui-toasts";
      toastHost.setAttribute("aria-live", "polite");
      document.body.appendChild(toastHost);
    }
    return toastHost;
  }

  function uiToast(message, type, duration) {
    const el = document.createElement("div");
    el.className = "ui-toast" + (type ? ` ui-toast--${type}` : "");
    el.textContent = String(message == null ? "" : message);
    const close = () => {
      el.classList.add("is-leaving");
      setTimeout(() => el.remove(), 200);
    };
    el.addEventListener("click", close);
    getToastHost().appendChild(el);
    // duration 0 keeps the toast until it is clicked
    if (duration !== 0) setTimeout(close, duration || 5000);
  }

  function uiConfirm(message, opts) {
    const options = opts || {};
    return new Promise((resolve) => {
      const previousFocus = document.activeElement;
      const overlay = document.createElement("div");
      overlay.className = "ui-dialog";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");

      const box = document.createElement("div");
      box.className = "ui-dialog__box";
      const text = document.createElement("p");
      text.className = "ui-dialog__text";
      text.textContent = message;
      const actions = document.createElement("div");
      actions.className = "ui-dialog__actions";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "btn btn--ghost";
      cancel.textContent = options.cancelText || "Отмена";
      const ok = document.createElement("button");
      ok.type = "button";
      ok.className = "btn " + (options.danger === false ? "btn--primary" : "btn--danger");
      ok.textContent = options.okText || "Подтвердить";
      actions.append(cancel, ok);
      box.append(text, actions);
      overlay.appendChild(box);
      document.body.appendChild(overlay);

      function finish(result) {
        document.removeEventListener("keydown", onKey, true);
        overlay.remove();
        if (previousFocus && previousFocus.focus) previousFocus.focus();
        resolve(result);
      }
      function onKey(event) {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        } else if (event.key === "Enter" && document.activeElement !== cancel) {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
        }
      }
      document.addEventListener("keydown", onKey, true);
      cancel.addEventListener("click", () => finish(false));
      ok.addEventListener("click", () => finish(true));
      overlay.addEventListener("mousedown", (event) => {
        if (event.target === overlay) finish(false);
      });
      ok.focus();
    });
  }

  window.uiToast = uiToast;
  window.uiConfirm = uiConfirm;
  window.alert = (message) => uiToast(message, "error");

  // Capture phase so we run before any other submit handler on the page.
  document.addEventListener(
    "submit",
    (event) => {
      const form = event.target;
      if (!form || !form.dataset || form.dataset.confirm == null) return;
      if (form.dataset.confirmed === "1") {
        delete form.dataset.confirmed;
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      uiConfirm(form.dataset.confirm).then((yes) => {
        if (!yes) return;
        form.dataset.confirmed = "1";
        form.requestSubmit(event.submitter || undefined);
      });
    },
    true
  );
})();
