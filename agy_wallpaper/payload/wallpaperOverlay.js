"use strict";

const { ipcRenderer } = require("electron");

const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".mkv", ".ogg", ".m4v"]);

function isVideoName(name) {
  if (!name) return false;
  const dot = name.lastIndexOf(".");
  if (dot < 0) return false;
  return VIDEO_EXTS.has(name.slice(dot).toLowerCase());
}

function formatSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function installWallpaperOverlay() {
  const g = globalThis;
  if (!g.document || (g.top && g.self && g.top !== g.self)) {
    return;
  }
  if (g.__agyWallpaperInstalled) {
    return;
  }
  g.__agyWallpaperInstalled = true;

  let state = {
    config: {
      enabled: true,
      activeWallpaper: "",
      displayMode: "always",
      opacity: 0.85,
      chatOpacity: 0.55,
      scrim: 0.22,
      panelOpacity: 0.32,
      blur: 0,
      brightness: 100,
      fit: "cover",
      playbackRate: 1.0,
      pauseOnBlur: true,
      showFloatingButton: true,
      surfaceGlass: true,
    },
    wallpapers: [],
    dataDir: "",
  };

  let drawerOpen = false;
  let weItems = null;
  let weLoading = false;
  let currentRenderedKey = "";
  let activeVideoEl = null;

  function isHomepageView() {
    try {
      const p = (g.location && g.location.pathname) || "/";
      if (/\/(conversation|chat|session|thread)\//i.test(p)) {
        return false;
      }
      // Heuristic: if there are multiple rendered chat message articles/turns, treat as chat view
      const msgCandidates = g.document.querySelectorAll(
        '[data-message-id], [data-testid*="message"], [class*="message-list"] > *, article'
      );
      if (msgCandidates.length >= 2) {
        return false;
      }
      return true;
    } catch {
      return true;
    }
  }

  function ensureStyle() {
    let styleEl = g.document.getElementById("agy-wallpaper-style");
    if (!styleEl) {
      styleEl = g.document.createElement("style");
      styleEl.id = "agy-wallpaper-style";
      (g.document.head || g.document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = `
      :root {
        --agy-wp-opacity: 0.72;
        --agy-wp-blur: 0px;
        --agy-wp-brightness: 100%;
        --agy-wp-scrim: 0.35;
      }
      html[data-agy-wp-active="1"],
      html[data-agy-wp-active="1"] body {
        background: transparent !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] #root,
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] #app,
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] main {
        background-color: transparent !important;
        background-image: none !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-soft="main"] {
        background-color: transparent !important;
        background-image: none !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-soft="fade"] {
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
        opacity: 0 !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-soft="panel"] {
        background-color: var(--agy-wp-soft-bg, rgba(14, 16, 22, 0.32)) !important;
        background-image: none !important;
        border-color: rgba(255, 255, 255, 0.08) !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-soft="panel"][data-agy-wp-blur="1"] {
        backdrop-filter: blur(12px) !important;
      }
      /* Unified left sidebar: one clean frosted glass backdrop, zero patchy black project headers */
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-sidebar="1"] {
        background-color: var(--agy-wp-soft-bg, rgba(14, 16, 22, 0.32)) !important;
        background-image: none !important;
        border-right: 1px solid rgba(255, 255, 255, 0.08) !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-sidebar="1"][data-agy-wp-blur="1"] {
        backdrop-filter: blur(14px) !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-sidebar="1"] :is(div, section, header, footer, nav, ul, li, aside) {
        background-color: transparent !important;
        background-image: none !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-sidebar="1"] :is(button, a) {
        background-color: transparent !important;
        background-image: none !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-sidebar="1"] :is(button, a):hover,
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-sidebar="1"] :is(button, a)[aria-current="page"],
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-sidebar="1"] :is(button, a)[aria-selected="true"],
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-sidebar="1"] :is(button, a)[data-active="true"],
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-sidebar="1"] :is(button, a)[data-state="active"] {
        background-color: rgba(255, 255, 255, 0.13) !important;
        border-radius: 8px;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-soft="corner"] {
        background-color: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
        border-color: transparent !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-soft="topbtn"] {
        background-color: rgba(255, 255, 255, 0.14) !important;
        background-image: none !important;
        border: 1px solid rgba(255, 255, 255, 0.16) !important;
        box-shadow: none !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-soft="topbtn"]:hover {
        background-color: rgba(255, 255, 255, 0.24) !important;
      }
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-nopseudo="1"]::before,
      html[data-agy-wp-active="1"][data-agy-wp-glass="1"] [data-agy-wp-nopseudo="1"]::after {
        background: transparent !important;
        background-image: none !important;
      }
      html[data-agy-wp-active="1"] .window-controls {
        z-index: 2147482000 !important;
        background: transparent !important;
      }
      html[data-agy-wp-active="1"] .window-controls a,
      html[data-agy-wp-active="1"] .window-controls button {
        background: transparent;
        backdrop-filter: none;
        filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.45));
      }
      #agy-wallpaper-layer {
        position: fixed;
        inset: 0;
        z-index: -1;
        pointer-events: none;
        overflow: hidden;
        opacity: var(--agy-wp-opacity);
        transition: opacity 0.35s ease;
        user-select: none;
      }
      #agy-wallpaper-layer[data-hidden="1"] {
        display: none;
      }
      #agy-wallpaper-layer > .agy-wp-media {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        filter: blur(var(--agy-wp-blur)) brightness(var(--agy-wp-brightness));
        transform: scale(1.02);
        transition: filter 0.2s ease;
      }
      #agy-wallpaper-scrim {
        position: absolute;
        inset: 0;
        background: rgba(8, 10, 16, var(--agy-wp-scrim));
        pointer-events: none;
      }
      #agy-wp-fab {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 2147483000;
        height: 34px;
        padding: 0 12px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        background: rgba(20, 22, 28, 0.72);
        backdrop-filter: blur(12px);
        color: #f3f4f6;
        font-size: 12px;
        font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.32);
        opacity: 0.72;
        transition: opacity 0.18s ease, transform 0.18s ease, background 0.18s ease;
      }
      #agy-wp-fab:hover {
        opacity: 1;
        transform: translateY(-1px);
        background: rgba(30, 34, 44, 0.9);
      }
      #agy-wp-drawer-backdrop {
        position: fixed;
        inset: 0;
        z-index: 2147483001;
        background: rgba(0, 0, 0, 0.38);
        backdrop-filter: blur(3px);
        display: flex;
        justify-content: flex-end;
        font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
      }
      #agy-wp-drawer {
        width: 368px;
        max-width: 92vw;
        height: 100%;
        background: rgba(18, 20, 26, 0.94);
        backdrop-filter: blur(20px);
        color: #eef1f6;
        border-left: 1px solid rgba(255, 255, 255, 0.12);
        box-shadow: -8px 0 32px rgba(0, 0, 0, 0.45);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .agy-wp-header {
        padding: 16px 18px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .agy-wp-title {
        font-size: 15px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .agy-wp-body {
        flex: 1;
        overflow-y: auto;
        padding: 14px 18px 24px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .agy-wp-section {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .agy-wp-label {
        font-size: 12px;
        color: #9ca3af;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .agy-wp-row {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
      }
      .agy-wp-btn {
        padding: 7px 12px;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(255, 255, 255, 0.07);
        color: #f3f4f6;
        font-size: 12px;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease;
      }
      .agy-wp-btn:hover {
        background: rgba(255, 255, 255, 0.14);
      }
      .agy-wp-btn-primary {
        background: #3b82f6;
        border-color: #3b82f6;
        color: #fff;
      }
      .agy-wp-btn-primary:hover {
        background: #2563eb;
      }
      .agy-wp-seg {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
      }
      .agy-wp-seg button {
        padding: 6px 8px;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(255, 255, 255, 0.04);
        color: #cbd5e1;
        font-size: 12px;
        cursor: pointer;
      }
      .agy-wp-seg button.active {
        background: rgba(59, 130, 246, 0.25);
        border-color: #60a5fa;
        color: #fff;
        font-weight: 600;
      }
      .agy-wp-slider {
        width: 100%;
        accent-color: #60a5fa;
        cursor: pointer;
      }
      .agy-wp-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 220px;
        overflow-y: auto;
      }
      .agy-wp-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.09);
        background: rgba(255, 255, 255, 0.04);
        cursor: pointer;
        font-size: 12px;
      }
      .agy-wp-item:hover {
        background: rgba(255, 255, 255, 0.09);
      }
      .agy-wp-item.active {
        border-color: #60a5fa;
        background: rgba(59, 130, 246, 0.2);
      }
      .agy-wp-badge {
        font-size: 10px;
        padding: 2px 6px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.12);
        color: #e2e8f0;
        flex-shrink: 0;
      }
      .agy-wp-badge.video {
        background: rgba(168, 85, 247, 0.28);
        color: #e9d5ff;
      }
      .agy-wp-badge.image {
        background: rgba(16, 185, 129, 0.25);
        color: #a7f3d0;
      }
      .agy-wp-name {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .agy-wp-del {
        border: none;
        background: transparent;
        color: #9ca3af;
        cursor: pointer;
        font-size: 13px;
        padding: 2px 5px;
        border-radius: 4px;
      }
      .agy-wp-del:hover {
        color: #f87171;
        background: rgba(248, 113, 113, 0.15);
      }
      .agy-wp-toggle {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
        color: #d1d5db;
      }
    `;
  }

  function ensureLayer() {
    if (!g.document.body) return null;
    let layer = g.document.getElementById("agy-wallpaper-layer");
    if (!layer) {
      layer = g.document.createElement("div");
      layer.id = "agy-wallpaper-layer";
      g.document.body.insertBefore(layer, g.document.body.firstChild);
    }
    return layer;
  }

  function clearSoftenedContainers() {
    if (!g.document) return;
    const els = g.document.querySelectorAll("[data-agy-wp-soft], [data-agy-wp-sidebar], [data-agy-wp-nopseudo]");
    for (let i = 0; i < els.length; i++) {
      els[i].removeAttribute("data-agy-wp-soft");
      els[i].removeAttribute("data-agy-wp-sidebar");
      els[i].removeAttribute("data-agy-wp-rgb");
      els[i].removeAttribute("data-agy-wp-blur");
      els[i].removeAttribute("data-agy-wp-nopseudo");
      els[i].style.removeProperty("--agy-wp-soft-bg");
    }
  }

  function softenOpaqueContainers() {
    const cfg = state.config || {};
    const active = Boolean(cfg.enabled && cfg.displayMode !== "off" && cfg.activeWallpaper && cfg.surfaceGlass);
    if (!active || !g.document.body) {
      clearSoftenedContainers();
      return;
    }

    const vw = g.innerWidth || 1200;
    const vh = g.innerHeight || 800;
    const panelAlpha = Math.max(0, Math.min(0.95, Number(cfg.panelOpacity ?? 0.08)));
    const skipTags = new Set(["VIDEO", "IMG", "SVG", "CANVAS", "PRE", "CODE", "TEXTAREA", "INPUT", "BUTTON", "A", "IFRAME", "WEBVIEW", "SCRIPT", "STYLE"]);

    // Size-pruned BFS up to depth 20:
    // - Main canvas, full-width wrappers, top/bottom edge bars -> transparent ("main")
    // - Top-right window controls container -> seamless transparent ("corner")
    // - Left/right sidebar outer shell -> single subtle glass veil ("panel"),
    //   and all nested sidebar sections inside it -> transparent ("main") so there is zero double-darkening!
    const queue = [{ el: g.document.body, depth: 0, inSidebar: false }];
    let visited = 0;
    while (queue.length && visited < 900) {
      const { el, depth, inSidebar } = queue.shift();
      if (!el || el.nodeType !== 1) continue;
      if (skipTags.has(el.tagName)) continue;
      const id = el.id || "";
      if (id.startsWith("agy-wp") || id.startsWith("agy-wallpaper")) continue;
      if (el.getAttribute("contenteditable") === "true") continue;
      const role = (el.getAttribute("role") || "").toLowerCase();
      if (role === "dialog" || role === "alertdialog" || role === "menu" || role === "listbox" || role === "tooltip") {
        continue;
      }

      visited++;
      let nextInSidebar = inSidebar;
      if (depth > 0) {
        try {
          const rect = el.getBoundingClientRect();
          const isTopRightCorner =
            rect.top <= 56 &&
            rect.right >= vw - 24 &&
            rect.width >= 24 &&
            rect.width <= 280 &&
            rect.height >= 20 &&
            rect.height <= 64;
          const isLargeArea = rect.width >= vw * 0.22 && rect.height >= vh * 0.22;
          const isSidebarShell =
            rect.width >= 44 &&
            rect.width <= vw * 0.42 &&
            rect.height >= vh * 0.45 &&
            (rect.left <= 60 || rect.right >= vw - 60);
          const isSidebarChild =
            inSidebar &&
            rect.width >= 40 &&
            rect.height >= 28;
          const isEdgeBar =
            rect.width >= vw * 0.30 &&
            rect.height >= 20 &&
            rect.height <= vh * 0.32 &&
            (rect.bottom >= vh - 40 || rect.top <= 60);

          if (!isLargeArea && !isSidebarShell && !isSidebarChild && !isEdgeBar && !isTopRightCorner) {
            continue;
          }

          if (isSidebarShell) {
            nextInSidebar = true;
          }

          const cs = g.getComputedStyle(el);
          const z = parseInt(cs.zIndex, 10);
          if (!isNaN(z) && z >= 40 && cs.position !== "static" && !isSidebarShell && !isEdgeBar && !isTopRightCorner) {
            continue;
          }

          const existingSoft = el.getAttribute("data-agy-wp-soft");
          const bg = cs.backgroundColor || "";
          const bgImg = cs.backgroundImage || "none";
          const hasGradient = bgImg !== "none" && bgImg.includes("gradient");
          const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(bg);
          const alpha = m ? (m[4] === undefined ? 1 : parseFloat(m[4])) : 0;

          if (existingSoft === "panel") {
            const rgb = el.getAttribute("data-agy-wp-rgb") || (m ? `${m[1]}, ${m[2]}, ${m[3]}` : "18, 20, 26");
            el.style.setProperty("--agy-wp-soft-bg", `rgba(${rgb}, ${panelAlpha})`);
            el.setAttribute("data-agy-wp-blur", panelAlpha > 0.02 ? "1" : "0");
          } else if (!existingSoft && (alpha > 0.45 || ((isEdgeBar || isSidebarChild || isTopRightCorner) && hasGradient))) {
            if (isTopRightCorner) {
              el.setAttribute("data-agy-wp-soft", "corner");
            } else if (inSidebar) {
              // Inside an already-softened sidebar: strip nested opaque section backgrounds so sidebar merges into wallpaper
              el.setAttribute("data-agy-wp-soft", "main");
            } else {
              const borderRad = parseFloat(cs.borderTopLeftRadius || "0") || 0;
              const isComposerCard =
                isEdgeBar &&
                borderRad >= 10 &&
                rect.bottom < vh - 8 &&
                rect.top > 8 &&
                Boolean(el.querySelector && el.querySelector('textarea, [contenteditable="true"]'));
              const isMainCanvas = rect.width >= vw * 0.40 && rect.height >= vh * 0.35;
              const isFooterOrHeaderWrapper =
                !isComposerCard &&
                isEdgeBar &&
                (rect.bottom >= vh - 12 || rect.top <= 12 || rect.width >= vw * 0.42);
              if (isMainCanvas || isFooterOrHeaderWrapper) {
                el.setAttribute("data-agy-wp-soft", "main");
              } else if (isSidebarShell || isLargeArea || isComposerCard) {
                const rgb = m ? `${m[1]}, ${m[2]}, ${m[3]}` : "18, 20, 26";
                el.setAttribute("data-agy-wp-soft", "panel");
                el.setAttribute("data-agy-wp-rgb", rgb);
                el.style.setProperty("--agy-wp-soft-bg", `rgba(${rgb}, ${panelAlpha})`);
                el.setAttribute("data-agy-wp-blur", panelAlpha > 0.02 ? "1" : "0");
                if (isSidebarShell) nextInSidebar = true;
              }
            }
          }
        } catch {
          // ignore
        }
      }

      if (depth < 20) {
        const children = el.children;
        for (let i = 0; i < children.length && i < 32; i++) {
          queue.push({ el: children[i], depth: depth + 1, inSidebar: nextInSidebar });
        }
      }
    }

    // Direct hit-test pass using elementsFromPoint() — catches arbitrarily deep React wrappers,
    // the black gradient fade bar directly ABOVE the chat composer, the left sidebar shell,
    // and harsh black square buttons in the top-right header.
    if (typeof g.document.elementsFromPoint === "function") {
      const probePoints = [
        // Bottom edge
        { x: Math.round(vw * 0.50), y: vh - 6, kind: "bottom" },
        { x: Math.round(vw * 0.68), y: vh - 8, kind: "bottom" },
        // Left sidebar shell probe
        { x: Math.min(80, Math.round(vw * 0.06)), y: Math.round(vh * 0.50), kind: "sidebar" },
        // Top-right corner & toolbar buttons (eliminates abrupt black square button)
        { x: vw - 22, y: 20, kind: "corner" },
        { x: vw - 76, y: 20, kind: "corner" },
        { x: vw - 115, y: 20, kind: "corner" },
        { x: vw - 145, y: 20, kind: "corner" },
      ];

      // Dynamically probe RIGHT ABOVE the chat input box (where the black fade gradient bar sits!)
      try {
        const inputs = g.document.querySelectorAll('textarea, [contenteditable="true"]');
        for (let i = 0; i < inputs.length; i++) {
          const ir = inputs[i].getBoundingClientRect();
          if (ir.width >= 200 && ir.bottom >= vh * 0.55) {
            const cx = Math.round((ir.left + ir.right) / 2);
            const lx = Math.round(ir.left + 40);
            const rx = Math.round(ir.right - 40);
            for (const dy of [8, 22, 38, 56, 76]) {
              const py = Math.round(ir.top - dy);
              if (py > 60) {
                probePoints.push({ x: cx, y: py, kind: "fadebar" });
                probePoints.push({ x: lx, y: py, kind: "fadebar" });
                probePoints.push({ x: rx, y: py, kind: "fadebar" });
              }
            }
            break;
          }
        }
      } catch {
        // ignore
      }

      // Pick the outermost full-height left sidebar shell so the CSS descendant rule covers
      // "+ New Conversation", "Projects", every sticky project header, and "Settings" uniformly.
      let existingSidebar = g.document.querySelector('[data-agy-wp-sidebar="1"]');
      if (!existingSidebar) {
        try {
          const sideStack = g.document.elementsFromPoint(Math.min(80, Math.round(vw * 0.06)), Math.round(vh * 0.50));
          let outermost = null;
          for (let s = 0; s < sideStack.length; s++) {
            const el = sideStack[s];
            if (!el || el === g.document.documentElement || el === g.document.body) continue;
            const r = el.getBoundingClientRect();
            if (r.left <= 20 && r.height >= vh * 0.72 && r.width >= 150 && r.width <= 420) {
              outermost = el;
            }
          }
          if (outermost) {
            outermost.setAttribute("data-agy-wp-sidebar", "1");
            outermost.setAttribute("data-agy-wp-rgb", "14, 16, 22");
            existingSidebar = outermost;
          }
        } catch {
          // ignore
        }
      }
      if (existingSidebar) {
        const rgb = existingSidebar.getAttribute("data-agy-wp-rgb") || "14, 16, 22";
        existingSidebar.style.setProperty("--agy-wp-soft-bg", `rgba(${rgb}, ${panelAlpha})`);
        existingSidebar.setAttribute("data-agy-wp-blur", panelAlpha > 0.02 ? "1" : "0");
      }

      for (let p = 0; p < probePoints.length; p++) {
        const pt = probePoints[p];
        if (pt.x < 0 || pt.y < 0 || pt.x >= vw || pt.y >= vh) continue;
        let stack;
        try {
          stack = g.document.elementsFromPoint(pt.x, pt.y);
        } catch {
          continue;
        }
        for (let s = 0; s < stack.length; s++) {
          const el = stack[s];
          if (!el || el === g.document.documentElement || el === g.document.body) continue;
          const id = el.id || "";
          if (id.startsWith("agy-wp") || id.startsWith("agy-wallpaper")) continue;
          if (el.getAttribute("contenteditable") === "true") continue;
          const role = (el.getAttribute("role") || "").toLowerCase();
          if (role === "dialog" || role === "alertdialog" || role === "menu" || role === "listbox" || role === "tooltip") {
            continue;
          }

          // Top-right corner: allow softening harsh solid-black <button> squares into translucent glass
          if (pt.kind === "corner" && (el.tagName === "BUTTON" || el.tagName === "A")) {
            try {
              const csBtn = g.getComputedStyle(el);
              const bgBtn = csBtn.backgroundColor || "";
              const mb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(bgBtn);
              const ab = mb ? (mb[4] === undefined ? 1 : parseFloat(mb[4])) : 0;
              const lum = mb ? (Number(mb[1]) + Number(mb[2]) + Number(mb[3])) / 3 : 255;
              if (ab > 0.55 && lum < 60) {
                el.setAttribute("data-agy-wp-soft", "topbtn");
              }
            } catch {
              // ignore
            }
            continue;
          }

          if (skipTags.has(el.tagName)) continue;

          try {
            const cs = g.getComputedStyle(el);
            for (const pseudo of ["::before", "::after"]) {
              const pcs = g.getComputedStyle(el, pseudo);
              const pBg = pcs.backgroundColor || "";
              const pImg = pcs.backgroundImage || "none";
              const pm = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(pBg);
              const pAlpha = pm ? (pm[4] === undefined ? 1 : parseFloat(pm[4])) : 0;
              if (pAlpha > 0.12 || (pImg !== "none" && pImg.includes("gradient"))) {
                el.setAttribute("data-agy-wp-nopseudo", "1");
              }
            }

            const bg = cs.backgroundColor || "";
            const bgImg = cs.backgroundImage || "none";
            const hasGrad = bgImg !== "none" && bgImg.includes("gradient");
            const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(bg);
            const alpha = m ? (m[4] === undefined ? 1 : parseFloat(m[4])) : 0;

            const rect = el.getBoundingClientRect();

            if (pt.kind === "sidebar") {
              // Pick the single outermost left sidebar shell (touches left edge, spans most of window height)
              if (!existingSidebar && rect.left <= 20 && rect.height >= vh * 0.72 && rect.width >= 150 && rect.width <= 420) {
                el.setAttribute("data-agy-wp-sidebar", "1");
                el.setAttribute("data-agy-wp-rgb", "14, 16, 22");
                el.style.setProperty("--agy-wp-soft-bg", `rgba(14, 16, 22, ${panelAlpha})`);
                el.setAttribute("data-agy-wp-blur", panelAlpha > 0.02 ? "1" : "0");
              }
              continue;
            }

            if (alpha <= 0.12 && !hasGrad) continue;

            if (pt.kind === "corner") {
              if (rect.width <= 300 && rect.height <= 72) {
                el.setAttribute("data-agy-wp-soft", "corner");
              } else {
                el.setAttribute("data-agy-wp-soft", "main");
              }
            } else if (pt.kind === "fadebar") {
              // Any wide gradient fade strip or opaque dark band sitting above the chat composer
              if (hasGrad || (rect.width >= vw * 0.35 && rect.height <= 140)) {
                el.setAttribute("data-agy-wp-soft", "main");
                el.setAttribute("data-agy-wp-nopseudo", "1");
              }
            } else if (pt.kind === "bottom") {
              if (rect.width >= vw * 0.25 || rect.bottom >= vh - 6) {
                const borderRad = parseFloat(cs.borderTopLeftRadius || "0") || 0;
                const isInputBox =
                  borderRad >= 10 &&
                  rect.bottom < vh - 10 &&
                  Boolean(el.querySelector && el.querySelector('textarea, [contenteditable="true"]'));
                if (!isInputBox) {
                  el.setAttribute("data-agy-wp-soft", "main");
                }
              }
            }
          } catch {
            // ignore
          }
        }
      }
    }

    // Clear pointer-events:none gradient fade strips (which elementsFromPoint() skips!)
    // 1) Walk ancestors & siblings around the chat composer input
    // 2) Scan class/style gradient/fade/pointer-events-none overlays across the document
    try {
      const candidates = new Set();
      const inputs = g.document.querySelectorAll('textarea, [contenteditable="true"]');
      for (let i = 0; i < inputs.length; i++) {
        let cur = inputs[i];
        for (let up = 0; up < 10 && cur && cur !== g.document.body; up++) {
          candidates.add(cur);
          if (cur.parentElement) {
            const sibs = cur.parentElement.children;
            for (let j = 0; j < sibs.length && j < 20; j++) {
              candidates.add(sibs[j]);
              const grand = sibs[j].children;
              for (let k = 0; k < grand.length && k < 10; k++) {
                candidates.add(grand[k]);
              }
            }
          }
          cur = cur.parentElement;
        }
      }
      const tagged = g.document.querySelectorAll(
        '[class*="gradient" i], [class*="fade" i], [class*="pointer-events-none" i], [style*="gradient" i]'
      );
      for (let i = 0; i < tagged.length && i < 120; i++) {
        candidates.add(tagged[i]);
      }

      candidates.forEach((el) => {
        if (!el || el.nodeType !== 1 || el === g.document.body || el === g.document.documentElement) return;
        if (skipTags.has(el.tagName)) return;
        const id = el.id || "";
        if (id.startsWith("agy-wp") || id.startsWith("agy-wallpaper")) return;
        if (el.getAttribute("contenteditable") === "true") return;
        try {
          const rect = el.getBoundingClientRect();
          if (rect.width < vw * 0.25 || rect.height <= 0 || rect.height > 240) return;
          const cs = g.getComputedStyle(el);
          const bgImg = cs.backgroundImage || "none";
          const hasGrad = bgImg !== "none" && bgImg.includes("gradient");
          const bg = cs.backgroundColor || "";
          const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(bg);
          const alpha = m ? (m[4] === undefined ? 1 : parseFloat(m[4])) : 0;
          const isPtrNone = cs.pointerEvents === "none";

          for (const pseudo of ["::before", "::after"]) {
            const pcs = g.getComputedStyle(el, pseudo);
            const pImg = pcs.backgroundImage || "none";
            if (pImg !== "none" && pImg.includes("gradient")) {
              el.setAttribute("data-agy-wp-nopseudo", "1");
            }
          }

          if (isPtrNone && (hasGrad || alpha > 0.12 || (cs.boxShadow && cs.boxShadow !== "none"))) {
            const hasInteractive = Boolean(el.querySelector && el.querySelector('textarea, input, button, [contenteditable="true"]'));
            el.setAttribute("data-agy-wp-soft", hasInteractive ? "main" : "fade");
          } else if (hasGrad) {
            const hasInteractive = Boolean(el.querySelector && el.querySelector('textarea, [contenteditable="true"]'));
            el.setAttribute("data-agy-wp-soft", hasInteractive ? "main" : "fade");
          }
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
  }

  function applyVisualVars() {
    const cfg = state.config || {};
    const active = Boolean(cfg.enabled && cfg.displayMode !== "off" && cfg.activeWallpaper);
    const root = g.document.documentElement;
    if (root) {
      root.setAttribute("data-agy-wp-active", active ? "1" : "0");
      root.setAttribute("data-agy-wp-glass", cfg.surfaceGlass ? "1" : "0");
      const effectiveOpacity =
        cfg.displayMode === "homepage" && !isHomepageView()
          ? Number(cfg.chatOpacity ?? 0.28)
          : Number(cfg.opacity ?? 0.72);
      root.style.setProperty("--agy-wp-opacity", String(effectiveOpacity));
      root.style.setProperty("--agy-wp-blur", `${Number(cfg.blur ?? 0)}px`);
      root.style.setProperty("--agy-wp-brightness", `${Number(cfg.brightness ?? 100)}%`);
      root.style.setProperty("--agy-wp-scrim", String(Number(cfg.scrim ?? 0.35)));
    }
    if (activeVideoEl) {
      activeVideoEl.style.objectFit = cfg.fit === "contain" ? "contain" : "cover";
      try {
        activeVideoEl.playbackRate = Number(cfg.playbackRate || 1.0);
      } catch {
        // ignore
      }
    }
    const imgEl = g.document.getElementById("agy-wallpaper-img");
    if (imgEl) {
      imgEl.style.objectFit = cfg.fit === "contain" ? "contain" : "cover";
    }
  }

  function renderWallpaper() {
    ensureStyle();
    const layer = ensureLayer();
    if (!layer) return;

    const cfg = state.config || {};
    const active = Boolean(cfg.enabled && cfg.displayMode !== "off" && cfg.activeWallpaper);
    layer.setAttribute("data-hidden", active ? "0" : "1");

    const nextKey = active ? cfg.activeWallpaper : "";
    if (nextKey !== currentRenderedKey) {
      currentRenderedKey = nextKey;
      if (activeVideoEl) {
        try {
          activeVideoEl.pause();
          activeVideoEl.removeAttribute("src");
          activeVideoEl.load();
        } catch {
          // ignore
        }
      }
      activeVideoEl = null;
      layer.innerHTML = "";

      if (active) {
        const mediaUrl = `agy-wallpaper://media/${encodeURIComponent(cfg.activeWallpaper)}`;
        if (isVideoName(cfg.activeWallpaper)) {
          const video = g.document.createElement("video");
          video.id = "agy-wallpaper-video";
          video.className = "agy-wp-media";
          video.src = mediaUrl;
          video.autoplay = true;
          video.loop = true;
          video.muted = true;
          video.playsInline = true;
          video.preload = "auto";
          video.style.objectFit = cfg.fit === "contain" ? "contain" : "cover";
          video.addEventListener("loadedmetadata", () => {
            try {
              video.playbackRate = Number(cfg.playbackRate || 1.0);
            } catch {}
            video.play().catch(() => {});
          });
          layer.appendChild(video);
          activeVideoEl = video;
        } else {
          const img = g.document.createElement("img");
          img.id = "agy-wallpaper-img";
          img.className = "agy-wp-media";
          img.src = mediaUrl;
          img.alt = "";
          img.draggable = false;
          img.style.objectFit = cfg.fit === "contain" ? "contain" : "cover";
          layer.appendChild(img);
        }

        const scrim = g.document.createElement("div");
        scrim.id = "agy-wallpaper-scrim";
        layer.appendChild(scrim);
      }
    }

    applyVisualVars();
    renderFab();
  }

  function renderFab() {
    if (!g.document.body) return;
    let fab = g.document.getElementById("agy-wp-fab");
    const show = state.config && state.config.showFloatingButton !== false;
    if (!show) {
      if (fab) fab.remove();
      return;
    }
    if (!fab) {
      fab = g.document.createElement("button");
      fab.id = "agy-wp-fab";
      fab.type = "button";
      fab.title = "Antigravity 壁纸设置 (Ctrl+Alt+W)";
      fab.textContent = "壁纸";
      fab.addEventListener("click", () => toggleDrawer(true));
      g.document.body.appendChild(fab);
    }
  }

  function updateConfig(partial) {
    state.config = Object.assign({}, state.config, partial);
    renderWallpaper();
    ipcRenderer.invoke("agy-wallpaper:save-config", partial).catch(() => {});
  }

  function toggleDrawer(open) {
    drawerOpen = typeof open === "boolean" ? open : !drawerOpen;
    const existing = g.document.getElementById("agy-wp-drawer-backdrop");
    if (!drawerOpen) {
      if (existing) existing.remove();
      return;
    }
    renderDrawer();
  }

  function renderDrawer() {
    if (!drawerOpen || !g.document.body) return;
    let backdrop = g.document.getElementById("agy-wp-drawer-backdrop");
    if (!backdrop) {
      backdrop = g.document.createElement("div");
      backdrop.id = "agy-wp-drawer-backdrop";
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) toggleDrawer(false);
      });
      g.document.body.appendChild(backdrop);
    }

    const cfg = state.config || {};
    const drawer = g.document.createElement("div");
    drawer.id = "agy-wp-drawer";

    // Header
    const header = g.document.createElement("div");
    header.className = "agy-wp-header";
    const title = g.document.createElement("div");
    title.className = "agy-wp-title";
    title.textContent = "反重力壁纸中心 (Ctrl+Alt+W)";
    const closeBtn = g.document.createElement("button");
    closeBtn.className = "agy-wp-btn";
    closeBtn.textContent = "关闭";
    closeBtn.addEventListener("click", () => toggleDrawer(false));
    header.append(title, closeBtn);

    const body = g.document.createElement("div");
    body.className = "agy-wp-body";

    // 1. Display Mode
    const modeSec = g.document.createElement("div");
    modeSec.className = "agy-wp-section";
    const modeLabel = g.document.createElement("div");
    modeLabel.className = "agy-wp-label";
    modeLabel.textContent = "显示模式";
    const seg = g.document.createElement("div");
    seg.className = "agy-wp-seg";
    [
      ["homepage", "主页高亮"],
      ["always", "全局显示"],
      ["off", "暂时关闭"],
    ].forEach(([val, text]) => {
      const b = g.document.createElement("button");
      b.textContent = text;
      if (cfg.displayMode === val) b.className = "active";
      b.addEventListener("click", () => {
        updateConfig({ displayMode: val, enabled: val !== "off" });
        renderDrawer();
      });
      seg.appendChild(b);
    });
    modeSec.append(modeLabel, seg);
    body.appendChild(modeSec);

    // 2. Import actions
    const actSec = g.document.createElement("div");
    actSec.className = "agy-wp-section";
    const actRow = g.document.createElement("div");
    actRow.className = "agy-wp-row";

    const pickBtn = g.document.createElement("button");
    pickBtn.className = "agy-wp-btn agy-wp-btn-primary";
    pickBtn.textContent = "+ 选择本地图片 / 视频";
    pickBtn.addEventListener("click", async () => {
      const res = await ipcRenderer.invoke("agy-wallpaper:pick-file");
      if (res && !res.canceled && res.config) {
        state = res;
        renderWallpaper();
        renderDrawer();
      }
    });

    const scanBtn = g.document.createElement("button");
    scanBtn.className = "agy-wp-btn";
    scanBtn.textContent = weLoading ? "扫描中..." : "扫描 Wallpaper Engine";
    scanBtn.addEventListener("click", async () => {
      weLoading = true;
      renderDrawer();
      try {
        const res = await ipcRenderer.invoke("agy-wallpaper:scan-we");
        weItems = (res && res.items) || [];
      } catch {
        weItems = [];
      }
      weLoading = false;
      renderDrawer();
    });

    const folderBtn = g.document.createElement("button");
    folderBtn.className = "agy-wp-btn";
    folderBtn.textContent = "打开壁纸目录";
    folderBtn.addEventListener("click", () => {
      ipcRenderer.invoke("agy-wallpaper:open-folder").catch(() => {});
    });

    actRow.append(pickBtn, scanBtn, folderBtn);
    actSec.appendChild(actRow);
    body.appendChild(actSec);

    // 3. Wallpaper Engine scan results (if scanned)
    if (Array.isArray(weItems)) {
      const weSec = g.document.createElement("div");
      weSec.className = "agy-wp-section";
      const weLbl = g.document.createElement("div");
      weLbl.className = "agy-wp-label";
      weLbl.textContent = `Wallpaper Engine 扫描结果 (${weItems.length})`;
      weSec.appendChild(weLbl);

      if (weItems.length === 0) {
        const empty = g.document.createElement("div");
        empty.style.fontSize = "12px";
        empty.style.color = "#9ca3af";
        empty.textContent = "未检测到 Steam Wallpaper Engine 创意工坊壁纸，可直接使用上方“选择本地图片/视频”。";
        weSec.appendChild(empty);
      } else {
        const list = g.document.createElement("div");
        list.className = "agy-wp-list";
        weItems.slice(0, 60).forEach((item) => {
          const row = g.document.createElement("div");
          row.className = "agy-wp-item";
          const badge = g.document.createElement("span");
          badge.className = `agy-wp-badge ${item.mediaKind === "video" ? "video" : "image"}`;
          badge.textContent = item.mediaKind === "video" ? "动态" : item.mediaKind === "image" ? "静态" : "预览图";
          const name = g.document.createElement("span");
          name.className = "agy-wp-name";
          name.textContent = item.title;
          name.title = item.filePath;
          const imp = g.document.createElement("span");
          imp.className = "agy-wp-badge";
          imp.textContent = "导入";
          row.append(badge, name, imp);
          row.addEventListener("click", async () => {
            const res = await ipcRenderer.invoke("agy-wallpaper:import-we-item", item);
            if (res && res.config) {
              state = res;
              renderWallpaper();
              renderDrawer();
            }
          });
          list.appendChild(row);
        });
        weSec.appendChild(list);
      }
      body.appendChild(weSec);
    }

    // 4. Local Library
    const libSec = g.document.createElement("div");
    libSec.className = "agy-wp-section";
    const libLbl = g.document.createElement("div");
    libLbl.className = "agy-wp-label";
    libLbl.textContent = `我的壁纸库 (${(state.wallpapers || []).length})`;
    libSec.appendChild(libLbl);

    const list = g.document.createElement("div");
    list.className = "agy-wp-list";
    if (!state.wallpapers || !state.wallpapers.length) {
      const empty = g.document.createElement("div");
      empty.style.fontSize = "12px";
      empty.style.color = "#9ca3af";
      empty.textContent = "壁纸库为空，请点击上方按钮导入图片或视频。";
      list.appendChild(empty);
    } else {
      state.wallpapers.forEach((wp) => {
        const row = g.document.createElement("div");
        row.className = `agy-wp-item${cfg.activeWallpaper === wp.name ? " active" : ""}`;
        const badge = g.document.createElement("span");
        badge.className = `agy-wp-badge ${wp.type}`;
        badge.textContent = wp.type === "video" ? "动态" : "静态";
        const name = g.document.createElement("span");
        name.className = "agy-wp-name";
        name.textContent = `${wp.name} (${formatSize(wp.size)})`;
        name.title = wp.name;
        const del = g.document.createElement("button");
        del.className = "agy-wp-del";
        del.textContent = "×";
        del.title = "从壁纸库删除";
        del.addEventListener("click", async (e) => {
          e.stopPropagation();
          const res = await ipcRenderer.invoke("agy-wallpaper:delete-wallpaper", wp.name);
          if (res && res.config) {
            state = res;
            renderWallpaper();
            renderDrawer();
          }
        });
        row.append(badge, name, del);
        row.addEventListener("click", () => {
          updateConfig({
            activeWallpaper: wp.name,
            enabled: true,
            displayMode: cfg.displayMode === "off" ? "homepage" : cfg.displayMode,
          });
          renderDrawer();
        });
        list.appendChild(row);
      });
    }
    libSec.appendChild(list);
    body.appendChild(libSec);

    // 5. Sliders
    function addSlider(labelText, key, min, max, step, formatFn) {
      const sec = g.document.createElement("div");
      sec.className = "agy-wp-section";
      const lbl = g.document.createElement("div");
      lbl.className = "agy-wp-label";
      const valSpan = g.document.createElement("span");
      const curVal = Number(cfg[key] ?? min);
      valSpan.textContent = formatFn(curVal);
      lbl.append(g.document.createTextNode(labelText), valSpan);

      const input = g.document.createElement("input");
      input.type = "range";
      input.className = "agy-wp-slider";
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(curVal);
      input.addEventListener("input", () => {
        const v = Number(input.value);
        valSpan.textContent = formatFn(v);
        state.config[key] = v;
        applyVisualVars();
        if (key === "panelOpacity") {
          softenOpaqueContainers();
        }
      });
      input.addEventListener("change", () => {
        updateConfig({ [key]: Number(input.value) });
      });
      sec.append(lbl, input);
      body.appendChild(sec);
    }

    addSlider("壁纸不透明度", "opacity", 0.05, 1.0, 0.01, (v) => `${Math.round(v * 100)}%`);
    if (cfg.displayMode === "homepage") {
      addSlider("对话页淡化不透明度", "chatOpacity", 0.0, 0.9, 0.01, (v) => `${Math.round(v * 100)}%`);
    }
    addSlider("侧边栏/面板不透明度", "panelOpacity", 0.0, 0.9, 0.01, (v) => `${Math.round(v * 100)}%`);
    addSlider("暗色遮罩强度", "scrim", 0.0, 0.85, 0.01, (v) => `${Math.round(v * 100)}%`);
    addSlider("背景模糊度", "blur", 0, 24, 1, (v) => `${v}px`);
    addSlider("背景亮度", "brightness", 40, 140, 2, (v) => `${v}%`);
    if (isVideoName(cfg.activeWallpaper)) {
      addSlider("视频播放速度", "playbackRate", 0.25, 2.0, 0.05, (v) => `${v.toFixed(2)}x`);
    }

    // 6. Toggles
    function addToggle(labelText, key) {
      const row = g.document.createElement("label");
      row.className = "agy-wp-toggle";
      const cb = g.document.createElement("input");
      cb.type = "checkbox";
      cb.checked = Boolean(cfg[key]);
      cb.addEventListener("change", () => {
        updateConfig({ [key]: cb.checked });
      });
      row.append(g.document.createTextNode(labelText), cb);
      body.appendChild(row);
    }

    addToggle("界面半透明穿透（毛玻璃）", "surfaceGlass");
    addToggle("失焦或最小化时暂停视频省电", "pauseOnBlur");
    addToggle("显示右下角快捷按钮", "showFloatingButton");

    drawer.append(header, body);
    backdrop.innerHTML = "";
    backdrop.appendChild(drawer);
  }

  function handlePlaybackState() {
    if (!activeVideoEl) return;
    const cfg = state.config || {};
    if (!cfg.pauseOnBlur) {
      activeVideoEl.play().catch(() => {});
      return;
    }
    if (g.document.hidden || !g.document.hasFocus()) {
      activeVideoEl.pause();
    } else {
      activeVideoEl.play().catch(() => {});
    }
  }

  async function bootstrap() {
    try {
      const initial = await ipcRenderer.invoke("agy-wallpaper:get-state");
      if (initial && initial.config) {
        state = initial;
      }
    } catch (err) {
      console.error("[agy-wallpaper] get-state failed:", err);
    }
    renderWallpaper();

    ipcRenderer.on("agy-wallpaper:state-updated", (_event, nextState) => {
      if (nextState && nextState.config) {
        state = nextState;
        renderWallpaper();
        if (drawerOpen) renderDrawer();
      }
    });

    g.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === "w" || e.key === "W")) {
        e.preventDefault();
        toggleDrawer();
      } else if (e.key === "Escape" && drawerOpen) {
        toggleDrawer(false);
      }
    });

    g.addEventListener("blur", handlePlaybackState);
    g.addEventListener("focus", handlePlaybackState);
    g.document.addEventListener("visibilitychange", handlePlaybackState);

    // Keep layer mounted & sync homepage vs chat view smoothly
    softenOpaqueContainers();
    if (typeof g.MutationObserver === "function") {
      if (g.document.documentElement) {
        new g.MutationObserver(() => {
          clearSoftenedContainers();
          softenOpaqueContainers();
        }).observe(g.document.documentElement, {
          attributes: true,
          attributeFilter: ["class", "data-theme"],
        });
      }
      if (g.document.body) {
        let softenTimer = null;
        const mo = new g.MutationObserver(() => {
          if (softenTimer) return;
          softenTimer = g.setTimeout(() => {
            softenTimer = null;
            softenOpaqueContainers();
          }, 180);
        });
        mo.observe(g.document.body, { childList: true, subtree: true });
      }
    }
    g.setInterval(() => {
      if (g.document.body && !g.document.getElementById("agy-wallpaper-layer")) {
        renderWallpaper();
      } else {
        applyVisualVars();
        softenOpaqueContainers();
      }
    }, 600);
  }

  if (g.document.readyState === "loading") {
    g.document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
  } else {
    bootstrap();
  }
}

installWallpaperOverlay();
