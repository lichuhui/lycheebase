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

(function () {
  "use strict";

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
    document.documentElement.classList.toggle("dark", resolveTheme(mode) === "dark");
    localStorage.setItem("lb_theme", mode);
    $all("[data-theme-icon]").forEach(function (icon) {
      icon.style.display = icon.getAttribute("data-theme-icon") === mode ? "" : "none";
    });
  }
  var savedTheme = localStorage.getItem("lb_theme") || "system";
  applyTheme(savedTheme);
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-theme-toggle]");
    if (!t) return;
    var order = ["light", "dark", "system"];
    var next = order[(order.indexOf(savedTheme) + 1) % order.length];
    savedTheme = next;
    applyTheme(next);
  });
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
      if (savedTheme === "system") applyTheme("system");
    });
  }

  // ---- language (en / zh) ----
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-lang]");
    if (!t) return;
    var locale = t.getAttribute("data-lang");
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
    var aside = getAside();
    if (!aside) return;
    aside.classList.toggle("w-16", collapsed);
    aside.classList.toggle("w-60", !collapsed);
    localStorage.setItem("lb_sidebar", collapsed ? "collapsed" : "expanded");
    $all("[data-collapse-text]", aside).forEach(function (el) {
      el.style.display = collapsed ? "none" : "";
    });
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-sidebar-toggle]");
    if (!t) return;
    var aside = getAside();
    applyCollapsed(!aside.classList.contains("w-16"));
  });
  document.addEventListener("DOMContentLoaded", function () {
    if (localStorage.getItem("lb_sidebar") === "collapsed") applyCollapsed(true);
  });

  // ---- dropdowns ----
  document.addEventListener("click", function (e) {
    var trigger = e.target.closest && e.target.closest("[data-dropdown-trigger]");
    $all("[data-dropdown-menu]").forEach(function (menu) {
      var owner = menu.closest("[data-dropdown]");
      if (!trigger || !owner || !owner.contains(menu) || !owner.contains(trigger)) {
        menu.style.display = "none";
      }
    });
    if (trigger) {
      var menu = trigger.closest("[data-dropdown]").querySelector("[data-dropdown-menu]");
      var open = menu.style.display !== "none";
      menu.style.display = open ? "none" : "block";
    }
  });

  // ---- tenant switch ----
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-switch-account]");
    if (!t) return;
    fetch("/api/v1/accounts/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ id: t.getAttribute("data-switch-account") }),
    }).then(function (r) {
      if (r.ok) window.location.reload();
    });
  });

  // ---- sign out ----
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-signout]");
    if (t) window.location.href = "/auth/logout";
  });
})();

`;
