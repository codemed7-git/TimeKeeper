(function () {
  function parseJsonAttr(el, name) {
    const raw = el.getAttribute(name);
    if (!raw) return [];
    try {
      return JSON.parse(raw);
    } catch (_) {
      return [];
    }
  }

  function money(n) {
    const v = Number(n) || 0;
    return v.toLocaleString("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }

  function filterSubsByParent(parentSelect, subSelect) {
    if (!parentSelect || !subSelect) return;
    const parentId = parentSelect.value;
    const options = Array.from(subSelect.querySelectorAll("option"));
    let firstVisible = null;
    options.forEach((opt) => {
      if (!opt.value) {
        opt.hidden = false;
        return;
      }
      const match = !parentId || opt.getAttribute("data-parent") === parentId;
      opt.hidden = !match;
      if (match && !firstVisible) firstVisible = opt;
    });
    const selected = subSelect.selectedOptions[0];
    if (selected && selected.hidden && firstVisible) {
      const placeholder = subSelect.querySelector('option[value=""]');
      subSelect.value = placeholder ? "" : firstVisible.value;
    }
  }

  function bindParentFilters(root) {
    root.querySelectorAll("[data-finance-parent]").forEach((parentSelect) => {
      const form = parentSelect.closest("form") || root;
      const subSelect = form.querySelector("[data-finance-sub]");
      if (!subSelect) return;
      filterSubsByParent(parentSelect, subSelect);
      parentSelect.addEventListener("change", () => filterSubsByParent(parentSelect, subSelect));
    });
  }

  function localDate(offsetDays) {
    const value = new Date();
    value.setDate(value.getDate() + offsetDays);
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function initQuickExpense(root) {
    const quick = root.querySelector(".finance-quick");
    if (!quick) return;
    const form = quick.querySelector("[data-finance-expense-form]");
    const amountInput = quick.querySelector("[data-finance-amount-input]");
    const parentSelect = quick.querySelector("[data-finance-parent]");
    const subSelect = quick.querySelector("[data-finance-sub]");
    const dateMode = quick.querySelector("[data-finance-date-mode]");
    const dateInput = quick.querySelector("[data-finance-date-input]");

    try {
      const parentId = localStorage.getItem("tk-finance-parent") || "";
      const subId = localStorage.getItem("tk-finance-sub") || "";
      if (parentSelect && parentId) {
        parentSelect.value = parentId;
        filterSubsByParent(parentSelect, subSelect);
      }
      if (subSelect && subId) {
        const option = subSelect.querySelector(`option[value="${CSS.escape(subId)}"]`);
        if (option && !option.hidden) subSelect.value = subId;
      }
    } catch (_) {}

    function selectCategory(parentId, subId) {
      if (parentSelect) parentSelect.value = String(parentId || "");
      filterSubsByParent(parentSelect, subSelect);
      if (subSelect) subSelect.value = String(subId || "");
      quick.querySelectorAll("[data-finance-category]").forEach((button) => {
        button.classList.toggle("is-active", button.dataset.financeCategory === String(subId));
      });
      try {
        localStorage.setItem("tk-finance-parent", String(parentId || ""));
        localStorage.setItem("tk-finance-sub", String(subId || ""));
      } catch (_) {}
    }

    quick.querySelectorAll("[data-finance-amount]").forEach((button) => {
      button.addEventListener("click", () => {
        if (!amountInput) return;
        amountInput.value = button.dataset.financeAmount || "";
        amountInput.focus();
        amountInput.select();
      });
    });

    quick.querySelectorAll("[data-finance-category]").forEach((button) => {
      button.addEventListener("click", () => {
        selectCategory(button.dataset.financeParentId, button.dataset.financeCategory);
        if (amountInput && !amountInput.value) amountInput.focus();
      });
    });

    if (subSelect) {
      subSelect.addEventListener("change", () => {
        const option = subSelect.selectedOptions[0];
        if (!option || !option.value) return;
        selectCategory(option.dataset.parent, option.value);
      });
    }

    if (dateMode && dateInput) {
      dateMode.addEventListener("change", () => {
        const custom = dateMode.value === "custom";
        dateInput.value = custom ? (dateInput.value || localDate(0)) : localDate(dateMode.value === "yesterday" ? -1 : 0);
        dateInput.hidden = !custom;
        if (custom) dateInput.focus();
      });
    }

    if (form) {
      form.addEventListener("submit", () => {
        if (amountInput) amountInput.value = amountInput.value.trim().replace(/\s+/g, "").replace(",", ".");
        if (subSelect && subSelect.value) {
          const option = subSelect.selectedOptions[0];
          try {
            localStorage.setItem("tk-finance-parent", option.dataset.parent || (parentSelect && parentSelect.value) || "");
            localStorage.setItem("tk-finance-sub", subSelect.value);
          } catch (_) {}
        }
      });
    }

    root.querySelectorAll("[data-finance-focus-add]").forEach((button) => {
      button.addEventListener("click", () => {
        quick.scrollIntoView({ behavior: "smooth", block: "center" });
        window.setTimeout(() => amountInput && amountInput.focus(), 250);
      });
    });

    document.addEventListener("keydown", (event) => {
      if (event.altKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        quick.scrollIntoView({ behavior: "smooth", block: "center" });
        amountInput && amountInput.focus();
      }
    });

    const url = new URL(window.location.href);
    if (url.searchParams.get("finance_added") === "1") {
      if (window.uiToast) window.uiToast("Расход добавлен", "success", 2200);
      url.searchParams.delete("finance_added");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      window.setTimeout(() => amountInput && amountInput.focus(), 80);
    }
  }

  function initExpenseEditor(root) {
    const modal = root.getElementById("modal-finance-edit");
    if (!modal) return;
    const dialog = modal.querySelector(".modal__dialog");
    const form = modal.querySelector("[data-finance-edit-form]");
    const amount = modal.querySelector("[data-finance-edit-amount]");
    const dateInput = modal.querySelector("[data-finance-edit-date]");
    const parent = modal.querySelector("[data-finance-edit-parent]");
    const sub = modal.querySelector("[data-finance-edit-sub]");
    const description = modal.querySelector("[data-finance-edit-description]");
    let opener = null;

    function open(button) {
      opener = button;
      form.action = button.dataset.action || "";
      amount.value = button.dataset.amount || "";
      dateInput.value = button.dataset.date || "";
      parent.value = button.dataset.parentId || "";
      filterSubsByParent(parent, sub);
      sub.value = button.dataset.subId || "";
      description.value = button.dataset.description || "";
      modal.hidden = false;
      document.body.classList.add("modal-open");
      window.requestAnimationFrame(() => {
        dialog && dialog.focus();
        amount && amount.select();
      });
    }

    function close() {
      modal.hidden = true;
      document.body.classList.remove("modal-open");
      if (opener) opener.focus();
      opener = null;
    }

    root.querySelectorAll("[data-finance-edit]").forEach((button) => {
      button.addEventListener("click", () => open(button));
    });
    modal.querySelectorAll("[data-close-modal]").forEach((button) => {
      button.addEventListener("click", close);
    });
    document.addEventListener("keydown", (event) => {
      if (!modal.hidden && event.key === "Escape") {
        event.preventDefault();
        close();
      }
    });
  }

  function bindPeriodCustom(root) {
    root.querySelectorAll('input[name="period"]').forEach((input) => {
      input.addEventListener("change", () => {
        const wrap = root.querySelector("[data-custom-range]");
        if (!wrap) return;
        wrap.classList.toggle("is-hidden", input.value !== "custom" || !input.checked);
      });
    });
  }

  function renderBarChart(container, series, opts) {
    if (!container) return;
    const values = series.map((d) => Math.max(0, Number(d.total) || 0));
    const max = Math.max(...values, 1);
    const w = container.clientWidth || 480;
    const h = opts.height || 180;
    const padL = 8;
    const padR = 8;
    const padT = 12;
    const padB = 28;
    const n = Math.max(series.length, 1);
    const gap = opts.gap != null ? opts.gap : 4;
    const barW = Math.max(2, (w - padL - padR - gap * (n - 1)) / n);
    const bars = series
      .map((d, i) => {
        const v = Math.max(0, Number(d.total) || 0);
        const bh = ((h - padT - padB) * v) / max;
        const x = padL + i * (barW + gap);
        const y = h - padB - bh;
        const label = d.label || "";
        const showLabel = n <= 16 || i % Math.ceil(n / 12) === 0;
        return (
          `<g>` +
          `<rect class="finance-svg-bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(bh, v ? 2 : 0).toFixed(1)}" rx="2">` +
          `<title>${label}: ${money(Number(d.total) || 0)} ₽</title></rect>` +
          (showLabel
            ? `<text class="finance-svg-label" x="${(x + barW / 2).toFixed(1)}" y="${h - 8}" text-anchor="middle">${label}</text>`
            : "") +
          `</g>`
        );
      })
      .join("");
    container.innerHTML =
      `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img">` +
      bars +
      `</svg>`;
  }

  function renderFlow(container, series) {
    if (!container || !series.length) return;
    const max = Math.max(
      ...series.flatMap((d) => [Number(d.expense) || 0, Number(d.income) || 0]),
      1
    );
    const w = container.clientWidth || 720;
    const h = 250;
    const padL = 8;
    const padR = 8;
    const padT = 16;
    const padB = 32;
    const n = series.length;
    const groupW = (w - padL - padR) / n;
    const barW = Math.max(3, Math.min(14, (groupW - 8) / 2));
    const plotH = h - padT - padB;
    const bars = series
      .map((d, i) => {
        const expense = Math.max(0, Number(d.expense) || 0);
        const income = Math.max(0, Number(d.income) || 0);
        const cx = padL + i * groupW + groupW / 2;
        const expenseH = (plotH * expense) / max;
        const incomeH = (plotH * income) / max;
        const base = h - padB;
        const label = d.label || "";
        return (
          `<g>` +
          `<rect class="finance-svg-bar" x="${(cx - barW - 1).toFixed(1)}" y="${(base - expenseH).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(expenseH, expense ? 2 : 0).toFixed(1)}" rx="2">` +
          `<title>${label}: расходы ${money(Number(d.expense) || 0)} ₽, доходы ${money(Number(d.income) || 0)} ₽, остаток ${money(Number(d.balance) || 0)} ₽</title></rect>` +
          `<rect class="finance-svg-bar finance-svg-bar--income" x="${(cx + 1).toFixed(1)}" y="${(base - incomeH).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(incomeH, income ? 2 : 0).toFixed(1)}" rx="2">` +
          `<title>${label}: расходы ${money(Number(d.expense) || 0)} ₽, доходы ${money(Number(d.income) || 0)} ₽, остаток ${money(Number(d.balance) || 0)} ₽</title></rect>` +
          `<text class="finance-svg-label" x="${cx.toFixed(1)}" y="${h - 10}" text-anchor="middle">${label}</text>` +
          `</g>`
        );
      })
      .join("");
    container.innerHTML =
      `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img">` +
      bars +
      `</svg>`;
  }

  function renderFlow(container, series) {
    if (!container || !series.length) return;
    const max = Math.max(
      ...series.flatMap((d) => [Number(d.expense) || 0, Number(d.income) || 0]),
      1
    );
    const w = container.clientWidth || 720;
    const h = 250;
    const padL = 8;
    const padR = 8;
    const padT = 16;
    const padB = 32;
    const n = series.length;
    const groupW = (w - padL - padR) / n;
    const barW = Math.max(3, Math.min(14, (groupW - 8) / 2));
    const plotH = h - padT - padB;
    const bars = series
      .map((d, i) => {
        const expense = Math.max(0, Number(d.expense) || 0);
        const income = Math.max(0, Number(d.income) || 0);
        const cx = padL + i * groupW + groupW / 2;
        const expenseH = (plotH * expense) / max;
        const incomeH = (plotH * income) / max;
        const base = h - padB;
        const label = d.label || "";
        return (
          `<g>` +
          `<rect class="finance-svg-bar" x="${(cx - barW - 1).toFixed(1)}" y="${(base - expenseH).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(expenseH, expense ? 2 : 0).toFixed(1)}" rx="2">` +
          `<title>${label}: расходы ${money(Number(d.expense) || 0)} ₽, доходы ${money(Number(d.income) || 0)} ₽, остаток ${money(Number(d.balance) || 0)} ₽</title></rect>` +
          `<rect class="finance-svg-bar finance-svg-bar--income" x="${(cx + 1).toFixed(1)}" y="${(base - incomeH).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(incomeH, income ? 2 : 0).toFixed(1)}" rx="2">` +
          `<title>${label}: расходы ${money(Number(d.expense) || 0)} ₽, доходы ${money(Number(d.income) || 0)} ₽, остаток ${money(Number(d.balance) || 0)} ₽</title></rect>` +
          `<text class="finance-svg-label" x="${cx.toFixed(1)}" y="${h - 10}" text-anchor="middle">${label}</text>` +
          `</g>`
        );
      })
      .join("");
    container.innerHTML =
      `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img">` +
      bars +
      `</svg>`;
  }

  function renderDonut(container, items) {
    if (!container) return;
    const total = items.reduce((s, d) => s + (Number(d.total) || 0), 0) || 1;
    const size = 168;
    const cx = size / 2;
    const cy = size / 2;
    const r = 64;
    const stroke = 22;
    let angle = -Math.PI / 2;
    const arcs = items
      .map((d) => {
        const value = Number(d.total) || 0;
        const frac = value / total;
        const sweep = frac * Math.PI * 2;
        const a0 = angle;
        angle += sweep;
        const a1 = angle;
        const x0 = cx + r * Math.cos(a0);
        const y0 = cy + r * Math.sin(a0);
        const x1 = cx + r * Math.cos(a1);
        const y1 = cy + r * Math.sin(a1);
        const large = sweep > Math.PI ? 1 : 0;
        if (frac <= 0) return "";
        if (frac >= 0.999) {
          return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${d.color}" stroke-width="${stroke}"/>`;
        }
        return (
          `<path d="M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}" ` +
          `fill="none" stroke="${d.color}" stroke-width="${stroke}" stroke-linecap="butt">` +
          `<title>${d.label}: ${money(value)} ₽ (${d.percent}%)</title></path>`
        );
      })
      .join("");
    container.innerHTML =
      `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img">` +
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--border)" stroke-width="${stroke}"/>` +
      arcs +
      `<text class="finance-svg-center" x="${cx}" y="${cy - 4}" text-anchor="middle">${money(total)}</text>` +
      `<text class="finance-svg-center-sub" x="${cx}" y="${cy + 14}" text-anchor="middle">₽</text>` +
      `</svg>`;
  }

  function initDashboard() {
    const root = document.getElementById("finance-dashboard");
    if (!root) return;
    bindPeriodCustom(root);
    const parents = parseJsonAttr(root, "data-parents");
    const daily = parseJsonAttr(root, "data-daily");
    const monthly = parseJsonAttr(root, "data-monthly");
    const weekday = parseJsonAttr(root, "data-weekday");
    const draw = () => {
      renderDonut(document.getElementById("finance-chart-parents"), parents);
      renderBarChart(document.getElementById("finance-chart-daily"), daily, { height: 180, gap: 3 });
      renderFlow(document.getElementById("finance-chart-monthly"), monthly);
      renderBarChart(document.getElementById("finance-chart-weekday"), weekday, { height: 180, gap: 10 });
    };
    draw();
    window.addEventListener("resize", draw);
  }

  function initExpenses() {
    const root = document.getElementById("finance-expenses");
    if (!root) return;
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindParentFilters(document);
    initQuickExpense(document);
    initExpenseEditor(document);
    initDashboard();
    initExpenses();
  });
})();
