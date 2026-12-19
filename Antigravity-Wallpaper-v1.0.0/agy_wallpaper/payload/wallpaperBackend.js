"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { Readable } = require("stream");
const electron = require("electron");

const SCHEME = "agy-wallpaper";

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".bmp"]);
const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".mkv", ".ogg", ".m4v"]);

const MIME_MAP = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".ogg": "video/ogg",
  ".m4v": "video/mp4",
};

const DEFAULT_CONFIG = {
  enabled: true,
  activeWallpaper: "",
  wallpaperEngineDir: "",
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
};

function getDataDir() {
  const dir = path.join(os.homedir(), ".antigravity-wallpaper");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getWallpapersDir() {
  const dir = path.join(getDataDir(), "wallpapers");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getConfigPath() {
  return path.join(getDataDir(), "config.json");
}

function loadConfig() {
  const cfg = Object.assign({}, DEFAULT_CONFIG);
  try {
    const p = getConfigPath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
      if (parsed && typeof parsed === "object") {
        Object.assign(cfg, parsed);
      }
    }
  } catch (err) {
    console.error("[agy-wallpaper] loadConfig failed:", err);
  }
  return cfg;
}

function saveConfig(updates) {
  const cfg = loadConfig();
  if (updates && typeof updates === "object") {
    Object.assign(cfg, updates);
  }
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), "utf8");
  return cfg;
}

function classifyMedia(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (VIDEO_EXTS.has(ext)) return "video";
  if (IMAGE_EXTS.has(ext)) return "image";
  return "unknown";
}

function listWallpapers() {
  const dir = getWallpapersDir();
  const items = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const type = classifyMedia(entry.name);
      if (type === "unknown") continue;
      const full = path.join(dir, entry.name);
      const stat = fs.statSync(full);
      items.push({
        name: entry.name,
        type,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    }
    items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  } catch (err) {
    console.error("[agy-wallpaper] listWallpapers failed:", err);
  }
  return items;
}

function broadcastState() {
  const payload = {
    config: loadConfig(),
    wallpapers: listWallpapers(),
    dataDir: getDataDir(),
  };
  for (const win of electron.BrowserWindow.getAllWindows()) {
    try {
      if (!win.isDestroyed()) {
        win.webContents.send("agy-wallpaper:state-updated", payload);
      }
    } catch {
      // ignore closed windows
    }
  }
  return payload;
}

function copyIntoLibrary(srcPath, preferredName) {
  const wpDir = getWallpapersDir();
  const baseName = preferredName || path.basename(srcPath);
  const ext = path.extname(baseName);
  const stem = path.basename(baseName, ext).replace(/[<>:"/\\|?*]+/g, "_").slice(0, 80) || "wallpaper";
  let targetName = `${stem}${ext}`;
  let targetPath = path.join(wpDir, targetName);
  let idx = 1;
  while (fs.existsSync(targetPath) && path.resolve(targetPath) !== path.resolve(srcPath)) {
    targetName = `${stem}_${idx}${ext}`;
    targetPath = path.join(wpDir, targetName);
    idx++;
  }
  if (path.resolve(targetPath) !== path.resolve(srcPath)) {
    fs.copyFileSync(srcPath, targetPath);
  }
  return targetName;
}

function discoverWallpaperEngineDirs() {
  const roots = new Set();
  const steamRoots = [];

  const cfg = loadConfig();
  if (cfg.wallpaperEngineDir && typeof cfg.wallpaperEngineDir === "string") {
    const customDir = cfg.wallpaperEngineDir.trim();
    if (customDir && fs.existsSync(customDir)) {
      if (path.basename(customDir) === "431960") {
        roots.add(path.resolve(customDir));
      } else {
        steamRoots.push(customDir);
      }
    }
  }

  if (process.platform === "win32") {
    const pf86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
    const pf = process.env["PROGRAMFILES"] || "C:\\Program Files";
    steamRoots.push(path.join(pf86, "Steam"));
    steamRoots.push(path.join(pf, "Steam"));
    for (const drive of ["C", "D", "E", "F", "G", "H"]) {
      steamRoots.push(`${drive}:\\Steam`);
      steamRoots.push(`${drive}:\\SteamLibrary`);
      steamRoots.push(`${drive}:\\Games\\Steam`);
      steamRoots.push(`${drive}:\\Games\\SteamLibrary`);
    }
  } else if (process.platform === "darwin") {
    steamRoots.push(path.join(os.homedir(), "Library", "Application Support", "Steam"));
  } else {
    steamRoots.push(path.join(os.homedir(), ".local", "share", "Steam"));
  }

  // Parse libraryfolders.vdf if available
  for (const sr of [...steamRoots]) {
    const vdf = path.join(sr, "steamapps", "libraryfolders.vdf");
    if (fs.existsSync(vdf)) {
      try {
        const txt = fs.readFileSync(vdf, "utf8");
        const re = /"path"\s+"([^"]+)"/g;
        let m;
        while ((m = re.exec(txt)) !== null) {
          steamRoots.push(m[1].replace(/\\\\/g, "\\"));
        }
      } catch {
        // ignore
      }
    }
  }

  for (const sr of steamRoots) {
    const workshop = path.join(sr, "steamapps", "workshop", "content", "431960");
    if (fs.existsSync(workshop)) {
      roots.add(path.resolve(workshop));
    }
  }
  return Array.from(roots);
}

function scanWallpaperEngine() {
  const dirs = discoverWallpaperEngineDirs();
  const results = [];
  for (const workshopDir of dirs) {
    let entries;
    try {
      entries = fs.readdirSync(workshopDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const itemDir = path.join(workshopDir, entry.name);
      const projPath = path.join(itemDir, "project.json");
      if (!fs.existsSync(projPath)) continue;
      try {
        const proj = JSON.parse(fs.readFileSync(projPath, "utf8"));
        const title = String(proj.title || entry.name);
        const rawType = String(proj.type || "unknown").toLowerCase();
        const fileRel = typeof proj.file === "string" ? proj.file : "";
        const previewRel = typeof proj.preview === "string" ? proj.preview : "";

        let bestPath = "";
        let mediaKind = "scene";

        if (fileRel) {
          const candidate = path.join(itemDir, fileRel);
          if (fs.existsSync(candidate) && classifyMedia(candidate) !== "unknown") {
            bestPath = candidate;
            mediaKind = classifyMedia(candidate);
          }
        }
        if (!bestPath && previewRel) {
          const previewPath = path.join(itemDir, previewRel);
          if (fs.existsSync(previewPath) && classifyMedia(previewPath) !== "unknown") {
            bestPath = previewPath;
            mediaKind = "preview";
          }
        }

        if (bestPath) {
          results.push({
            id: entry.name,
            title,
            weType: rawType,
            mediaKind,
            filePath: bestPath,
            fileName: path.basename(bestPath),
          });
        }
      } catch {
        // skip malformed project.json
      }
    }
  }
  // Prefer direct video/image over scene previews
  results.sort((a, b) => {
    const rank = (k) => (k === "video" ? 0 : k === "image" ? 1 : 2);
    return rank(a.mediaKind) - rank(b.mediaKind) || a.title.localeCompare(b.title);
  });
  return { workshopDirs: dirs, items: results };
}

function handleWallpaperProtocol(request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405 });
  }
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (url.hostname !== "media") {
    return new Response(null, { status: 404 });
  }

  let filename;
  try {
    filename = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  } catch {
    return new Response(null, { status: 400 });
  }

  // Prevent path traversal: allow only flat filenames inside wallpapers dir
  if (!filename || filename.includes("/") || filename.includes("\\") || filename.includes("..")) {
    return new Response(null, { status: 403 });
  }

  const wpDir = path.resolve(getWallpapersDir());
  const fullPath = path.resolve(wpDir, filename);
  if (!fullPath.startsWith(wpDir + path.sep) || !fs.existsSync(fullPath)) {
    return new Response(null, { status: 404 });
  }

  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    return new Response(null, { status: 404 });
  }
  const totalSize = stat.size;
  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_MAP[ext] || "application/octet-stream";

  function openSafeStream(opts) {
    const rs = fs.createReadStream(fullPath, opts);
    rs.on("error", () => {});
    return Readable.toWeb(rs);
  }

  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    if (!match) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }
    const start = match[1] ? parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
    if (isNaN(start) || isNaN(end) || start > end || start >= totalSize) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }
    const chunkSize = end - start + 1;
    return new Response(request.method === "HEAD" ? null : openSafeStream({ start, end }), {
      status: 206,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(chunkSize),
        "Content-Range": `bytes ${start}-${end}/${totalSize}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
      },
    });
  }

  return new Response(request.method === "HEAD" ? null : openSafeStream(), {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(totalSize),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    },
  });
}

let schemeRegistered = false;
let handlersRegistered = false;

function registerWallpaperScheme() {
  if (schemeRegistered) return;
  schemeRegistered = true;
  electron.protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        bypassCSP: true,
      },
    },
  ]);
}

function registerWallpaperHandlers() {
  if (handlersRegistered) return;
  handlersRegistered = true;

  electron.protocol.handle(SCHEME, handleWallpaperProtocol);

  electron.ipcMain.handle("agy-wallpaper:get-state", () => {
    return {
      config: loadConfig(),
      wallpapers: listWallpapers(),
      dataDir: getDataDir(),
    };
  });

  electron.ipcMain.handle("agy-wallpaper:save-config", (_event, updates) => {
    saveConfig(updates);
    return broadcastState();
  });

  electron.ipcMain.handle("agy-wallpaper:pick-file", async (event) => {
    const win = electron.BrowserWindow.fromWebContents(event.sender) || undefined;
    const res = await electron.dialog.showOpenDialog(win, {
      title: "选择静态图片或动态视频壁纸",
      properties: ["openFile"],
      filters: [
        {
          name: "图片与视频壁纸",
          extensions: ["mp4", "webm", "mov", "mkv", "jpg", "jpeg", "png", "webp", "gif", "avif", "bmp"],
        },
        { name: "动态视频", extensions: ["mp4", "webm", "mov", "mkv"] },
        { name: "静态图片", extensions: ["jpg", "jpeg", "png", "webp", "gif", "avif", "bmp"] },
      ],
    });
    if (res.canceled || !res.filePaths || !res.filePaths.length) {
      return { canceled: true };
    }
    const chosen = res.filePaths[0];
    const savedName = copyIntoLibrary(chosen);
    saveConfig({ activeWallpaper: savedName, enabled: true });
    return Object.assign({ canceled: false, added: savedName }, broadcastState());
  });

  electron.ipcMain.handle("agy-wallpaper:scan-we", () => {
    return scanWallpaperEngine();
  });

  electron.ipcMain.handle("agy-wallpaper:import-we-item", (_event, item) => {
    if (!item || !item.filePath || !fs.existsSync(item.filePath)) {
      throw new Error("找不到 Wallpaper Engine 素材文件");
    }
    const ext = path.extname(item.filePath);
    const safeTitle = String(item.title || item.id || "we_wallpaper").trim();
    const savedName = copyIntoLibrary(item.filePath, `${safeTitle}${ext}`);
    saveConfig({ activeWallpaper: savedName, enabled: true });
    return Object.assign({ added: savedName }, broadcastState());
  });

  electron.ipcMain.handle("agy-wallpaper:delete-wallpaper", (_event, filename) => {
    if (!filename || filename.includes("/") || filename.includes("\\") || filename.includes("..")) {
      return broadcastState();
    }
    const full = path.join(getWallpapersDir(), filename);
    if (fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
    const cfg = loadConfig();
    if (cfg.activeWallpaper === filename) {
      const remaining = listWallpapers();
      saveConfig({ activeWallpaper: remaining.length ? remaining[0].name : "" });
    }
    return broadcastState();
  });

  electron.ipcMain.handle("agy-wallpaper:open-folder", () => {
    electron.shell.openPath(getWallpapersDir());
    return { ok: true };
  });
}

module.exports = {
  SCHEME,
  registerWallpaperScheme,
  registerWallpaperHandlers,
};
