// @ts-nocheck
// Inlined by layout.tsx — native interactivity (see interactions.js for docs).
export const INTERACTIONS_JS = `
// @ts-nocheck
// Native interactivity layer — Mountaineer's SSR hydration is broken in this
// dependency combo (bundler emits \`i().hydrateRoot\` against react-dom/client's
// named exports → "hydrateRoot is not a function"), so React onClick/useState
// never attach. These tiny vanilla handlers drive the shell interactions
// (theme, sidebar collapse, dropdowns, tenant switch) directly on the DOM.
// Component markup exposes data-* hooks; this script runs once on load.

(() => {
  function $all(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  // ---- theme (dark / light / system) ----
  function resolveTheme(mode) {
    if (mode === "system") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return mode;
  }
  function applyTheme(mode) {
    document.documentElement.setAttribute("data-theme", resolveTheme(mode));
    localStorage.setItem("lb_theme", mode);
    $all("[data-theme-icon]").forEach((icon) => {
      icon.style.display = icon.getAttribute("data-theme-icon") === mode ? "" : "none";
    });
  }
  let savedTheme = localStorage.getItem("lb_theme") || "system";
  applyTheme(savedTheme);
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-theme-toggle]");
    if (!t) return;
    const order = ["light", "dark", "system"];
    const next = order[(order.indexOf(savedTheme) + 1) % order.length];
    savedTheme = next;
    applyTheme(next);
  });
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (savedTheme === "system") applyTheme("system");
    });
  }

  // ---- language (en / zh) ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-lang]");
    if (!t) return;
    const locale = t.getAttribute("data-lang");
    localStorage.setItem("lb_locale", locale);
    window.location.reload();
  });

  // ---- sidebar collapse ----
  // The script runs before SSR markup is in the DOM, so resolve the aside
  // lazily inside handlers (a top-level querySelector would be null here).
  function getAside() {
    return document.querySelector("aside[data-sidebar]");
  }
  function applyCollapsed(collapsed) {
    const aside = getAside();
    if (!aside) return;
    aside.classList.toggle("w-16", collapsed);
    aside.classList.toggle("w-60", !collapsed);
    localStorage.setItem("lb_sidebar", collapsed ? "collapsed" : "expanded");
    $all("[data-collapse-text]", aside).forEach((el) => {
      el.style.display = collapsed ? "none" : "";
    });
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-sidebar-toggle]");
    if (!t) return;
    const aside = getAside();
    applyCollapsed(!aside.classList.contains("w-16"));
  });
  document.addEventListener("DOMContentLoaded", () => {
    if (localStorage.getItem("lb_sidebar") === "collapsed") applyCollapsed(true);
  });

  // ---- dropdowns ----
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest?.("[data-dropdown-trigger]");
    $all("[data-dropdown-menu]").forEach((menu) => {
      const owner = menu.closest("[data-dropdown]");
      if (!trigger || !owner || !owner.contains(menu) || !owner.contains(trigger)) {
        menu.style.display = "none";
      }
    });
    if (trigger) {
      const menu = trigger.closest("[data-dropdown]").querySelector("[data-dropdown-menu]");
      const open = menu.style.display !== "none";
      menu.style.display = open ? "none" : "block";
    }
  });

  // ---- tenant switch ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-switch-account]");
    if (!t) return;
    fetch("/api/v1/accounts/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ id: t.getAttribute("data-switch-account") }),
    }).then((r) => {
      if (r.ok) window.location.reload();
    });
  });

  // ---- sign out ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-signout]");
    if (t) window.location.href = "/auth/logout";
  });

  // ---- account / user data (React never hydrates, so fetch natively) ----
  function postJson(path) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: "{}",
    }).then(function (r) {
      return r.ok ? r.json() : null;
    });
  }
  document.addEventListener("DOMContentLoaded", function () {
    postJson("/api/v1/accounts/list").then(function (d) {
      if (!d || !d.accounts || !d.accounts.length) return;
      var current = d.accounts.find(function (a) { return a.is_default; }) || d.accounts[0];
      var nameEl = document.querySelector("[data-account-name]");
      if (nameEl) nameEl.textContent = current.name;
      var menu = document.querySelector("[data-account-menu]");
      if (menu) {
        menu.innerHTML = "";
        d.accounts.forEach(function (a) {
          var li = document.createElement("li");
          var btn = document.createElement("button");
          btn.type = "button";
          btn.setAttribute("data-switch-account", a.id);
          btn.textContent = a.name + "  " + a.code + (a.is_default ? "  ✓" : "");
          li.appendChild(btn);
          menu.appendChild(li);
        });
      }
    });
    postJson("/api/v1/auth/me").then(function (d) {
      if (!d || !d.email) return;
      var el = document.querySelector("[data-user-email]");
      if (el) el.textContent = d.email;
    });
  });
})();
`;
