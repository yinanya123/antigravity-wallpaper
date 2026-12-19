"""Safe, reversible ASAR patcher for Antigravity 2.0 Desktop."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from .asar import AsarArchive
from .config import get_backups_dir, get_data_dir, load_config, save_config

PATCH_MARKER_START = "/* AGY_WALLPAPER_PATCH_START */"
PATCH_MARKER_END = "/* AGY_WALLPAPER_PATCH_END */"

PAYLOAD_DIR = Path(__file__).resolve().parent / "payload"


def find_default_asar() -> Path:
    """Locate Antigravity 2.0 resources/app.asar on Windows/macOS/Linux."""
    candidates: list[Path] = []
    if sys.platform == "win32":
        local_app_data = os.environ.get("LOCALAPPDATA", "")
        program_files = os.environ.get("PROGRAMFILES", "")
        if local_app_data:
            candidates.append(Path(local_app_data) / "Programs" / "Antigravity" / "resources" / "app.asar")
        if program_files:
            candidates.append(Path(program_files) / "Antigravity" / "resources" / "app.asar")
    elif sys.platform == "darwin":
        candidates.append(Path("/Applications/Antigravity.app/Contents/Resources/app.asar"))
    else:
        candidates.extend(
            [
                Path("/opt/Antigravity/resources/app.asar"),
                Path("/usr/lib/antigravity/resources/app.asar"),
            ]
        )

    for c in candidates:
        if c.is_file():
            return c
    return candidates[0] if candidates else Path("app.asar")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def is_antigravity_running() -> bool:
    """Check whether Antigravity.exe is currently running on Windows."""
    if sys.platform != "win32":
        return False
    try:
        import ctypes
        from ctypes import wintypes

        TH32CS_SNAPPROCESS = 0x00000002
        INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value

        class PROCESSENTRY32W(ctypes.Structure):
            _fields_ = [
                ("dwSize", wintypes.DWORD),
                ("cntUsage", wintypes.DWORD),
                ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.c_void_p),
                ("th32ModuleID", wintypes.DWORD),
                ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD),
                ("pcPriClassBase", wintypes.LONG),
                ("dwFlags", wintypes.DWORD),
                ("szExeFile", wintypes.WCHAR * 260),
            ]

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        snap = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
        if snap == INVALID_HANDLE_VALUE:
            return False
        try:
            entry = PROCESSENTRY32W()
            entry.dwSize = ctypes.sizeof(PROCESSENTRY32W)
            if kernel32.Process32FirstW(snap, ctypes.byref(entry)):
                while True:
                    if entry.szExeFile.lower() == "antigravity.exe":
                        return True
                    if not kernel32.Process32NextW(snap, ctypes.byref(entry)):
                        break
            return False
        finally:
            kernel32.CloseHandle(snap)
    except Exception:
        try:
            out = subprocess.check_output(
                ["tasklist", "/FI", "IMAGENAME eq Antigravity.exe", "/NH"],
                text=True,
                errors="ignore",
                timeout=3,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            return "Antigravity.exe" in out
        except Exception:
            return False


def _strip_patch_blocks(source: str) -> str:
    while PATCH_MARKER_START in source and PATCH_MARKER_END in source:
        start = source.index(PATCH_MARKER_START)
        end = source.index(PATCH_MARKER_END, start) + len(PATCH_MARKER_END)
        # Strip the single leading newline we inserted before PATCH_MARKER_START
        if start >= 2 and source[start - 2 : start] == "\r\n":
            start -= 2
        elif start >= 1 and source[start - 1 : start] == "\n":
            start -= 1
        source = source[:start] + source[end:]
    return source


def _patch_custom_scheme_js(source: str) -> str:
    clean = _strip_patch_blocks(source)

    # 1. Inject scheme registration inside registerCustomSchemes()
    scheme_anchor = "function registerCustomSchemes() {"
    if scheme_anchor not in clean:
        raise RuntimeError("在 dist/customScheme.js 中未找到 registerCustomSchemes()，可能版本结构已变化。")

    scheme_injection = (
        f"{scheme_anchor}\n"
        f"{PATCH_MARKER_START}\n"
        f"    try {{ require('./wallpaperBackend').registerWallpaperScheme(); }} catch (e) {{ console.error('[agy-wallpaper] registerScheme error:', e); }}\n"
        f"{PATCH_MARKER_END}"
    )
    patched = clean.replace(scheme_anchor, scheme_injection, 1)

    # 2. Inject protocol & IPC handler registration inside registerCustomSchemeHandlers()
    handler_anchor = "function registerCustomSchemeHandlers() {"
    if handler_anchor not in patched:
        raise RuntimeError("在 dist/customScheme.js 中未找到 registerCustomSchemeHandlers()，可能版本结构已变化。")

    handler_injection = (
        f"{handler_anchor}\n"
        f"{PATCH_MARKER_START}\n"
        f"    try {{ require('./wallpaperBackend').registerWallpaperHandlers(); }} catch (e) {{ console.error('[agy-wallpaper] registerHandlers error:', e); }}\n"
        f"{PATCH_MARKER_END}"
    )
    patched = patched.replace(handler_anchor, handler_injection, 1)
    return patched


def _patch_preload_js(source: str, overlay_js_text: str) -> str:
    clean = _strip_patch_blocks(source)

    # IMPORTANT: Electron's sandboxed preload does NOT allow relative require('./...').
    # Inline the overlay payload directly inside an isolated IIFE using require("electron").
    inlined_block = (
        f"{PATCH_MARKER_START}\n"
        f"    try {{\n"
        f"        (function () {{\n"
        f"{overlay_js_text}\n"
        f"        }})();\n"
        f"    }} catch (e) {{ console.error('[agy-wallpaper] overlay error:', e); }}\n"
        f"{PATCH_MARKER_END}"
    )

    anchor = "installHubSurfaceThemeAutoSync();"
    if anchor in clean:
        return clean.replace(anchor, f"{anchor}\n{inlined_block}", 1)

    return clean + f"\n{inlined_block}"


def _get_backup_paths(asar_path: Path) -> tuple[Path, Path]:
    backups_dir = get_backups_dir()
    key = hashlib.sha256(str(asar_path.resolve()).encode("utf-8")).hexdigest()[:12]
    return (
        backups_dir / f"app.asar.{key}.bak",
        backups_dir / f"app.asar.{key}.meta.json",
    )


def get_status(asar_path: Path | None = None) -> dict[str, Any]:
    target = Path(asar_path) if asar_path else find_default_asar()
    result: dict[str, Any] = {
        "asarPath": str(target),
        "exists": target.is_file(),
        "running": is_antigravity_running(),
        "patched": False,
        "appVersion": "unknown",
        "hasBackup": False,
        "backupPath": "",
        "dataDir": str(get_data_dir()),
        "config": load_config(),
    }
    if not target.is_file():
        return result

    archive = AsarArchive(target)
    try:
        pkg = json.loads(archive.read_text("package.json"))
        result["appVersion"] = pkg.get("version", "unknown")
    except Exception:
        pass

    has_backend = archive.exists("dist/wallpaperBackend.js")
    try:
        cs = archive.read_text("dist/customScheme.js")
        pl = archive.read_text("dist/preload.js")
        has_markers = PATCH_MARKER_START in cs and PATCH_MARKER_START in pl
    except Exception:
        has_markers = False

    result["patched"] = bool(has_backend and has_markers)

    bak_path, _meta_path = _get_backup_paths(target)
    result["hasBackup"] = bak_path.is_file()
    result["backupPath"] = str(bak_path) if bak_path.is_file() else ""
    return result


def verify_asar(asar_path: Path | None = None) -> dict[str, Any]:
    """Read-only compatibility verification without modifying any files."""
    target = Path(asar_path) if asar_path else find_default_asar()
    if not target.is_file():
        return {"ok": False, "error": f"找不到 app.asar: {target}"}

    archive = AsarArchive(target)
    checks: dict[str, bool] = {}
    for req in ("package.json", "dist/customScheme.js", "dist/preload.js"):
        checks[req] = archive.exists(req)

    if not all(checks.values()):
        return {"ok": False, "checks": checks, "error": "缺少预期的核心文件"}

    cs = archive.read_text("dist/customScheme.js")
    pl = archive.read_text("dist/preload.js")
    checks["registerCustomSchemes"] = "function registerCustomSchemes() {" in cs
    checks["registerCustomSchemeHandlers"] = "function registerCustomSchemeHandlers() {" in cs
    checks["preloadHookAnchor"] = "installHubSurfaceThemeAutoSync();" in pl

    pkg = json.loads(archive.read_text("package.json"))
    return {
        "ok": all(checks.values()),
        "appVersion": pkg.get("version", "unknown"),
        "checks": checks,
        "alreadyPatched": PATCH_MARKER_START in cs,
    }


def install_patch(
    asar_path: Path | None = None,
    *,
    allow_while_running: bool = False,
) -> dict[str, Any]:
    """Backup original app.asar (if clean) and apply the wallpaper patch."""
    target = Path(asar_path) if asar_path else find_default_asar()
    if not target.is_file():
        raise FileNotFoundError(f"找不到 Antigravity app.asar: {target}")

    # Only block if patching the real installed Antigravity while it is running
    default_asar = find_default_asar()
    is_real_install = target.resolve() == default_asar.resolve() if default_asar.exists() else False
    if is_real_install and not allow_while_running and is_antigravity_running():
        raise RuntimeError(
            "检测到 Antigravity 正在运行！请先完全退出 Antigravity（包括右下角系统托盘图标），然后再执行安装。"
        )

    archive = AsarArchive(target)
    cs_orig = archive.read_text("dist/customScheme.js")
    pl_orig = archive.read_text("dist/preload.js")
    pkg = json.loads(archive.read_text("package.json"))
    app_version = pkg.get("version", "unknown")

    bak_path, meta_path = _get_backup_paths(target)
    is_already_patched = PATCH_MARKER_START in cs_orig or archive.exists("dist/wallpaperBackend.js")

    # Create or refresh backup ONLY when the source archive is unpatched (e.g. fresh install or after official update)
    if not is_already_patched:
        orig_hash = sha256_file(target)
        shutil.copy2(target, bak_path)
        meta = {
            "asarPath": str(target.resolve()),
            "appVersion": app_version,
            "sha256": orig_hash,
            "backedUpAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    # Load JS payloads
    backend_js = (PAYLOAD_DIR / "wallpaperBackend.js").read_bytes()
    overlay_js_text = (PAYLOAD_DIR / "wallpaperOverlay.js").read_text(encoding="utf-8")

    patched_cs = _patch_custom_scheme_js(cs_orig).encode("utf-8")
    patched_pl = _patch_preload_js(pl_orig, overlay_js_text).encode("utf-8")

    archive.write_patched(
        target,
        replacements={
            "dist/customScheme.js": patched_cs,
            "dist/preload.js": patched_pl,
            "dist/wallpaperBackend.js": backend_js,
        },
        removals={"dist/wallpaperOverlay.js"},
    )

    # Ensure config.json exists
    save_config({})

    return {
        "ok": True,
        "asarPath": str(target),
        "appVersion": app_version,
        "backupPath": str(bak_path) if bak_path.is_file() else "",
        "reinstalled": is_already_patched,
    }


def uninstall_patch(
    asar_path: Path | None = None,
    *,
    allow_while_running: bool = False,
) -> dict[str, Any]:
    """Restore original app.asar from backup, or surgically strip the patch."""
    target = Path(asar_path) if asar_path else find_default_asar()
    if not target.is_file():
        raise FileNotFoundError(f"找不到 Antigravity app.asar: {target}")

    default_asar = find_default_asar()
    is_real_install = target.resolve() == default_asar.resolve() if default_asar.exists() else False
    if is_real_install and not allow_while_running and is_antigravity_running():
        raise RuntimeError(
            "检测到 Antigravity 正在运行！请先完全退出 Antigravity（包括右下角系统托盘图标），然后再执行还原。"
        )

    bak_path, meta_path = _get_backup_paths(target)
    if bak_path.is_file():
        # Verify backup hash if metadata exists
        if meta_path.is_file():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                expected = meta.get("sha256")
                if expected and sha256_file(bak_path) != expected:
                    raise RuntimeError("备份文件 SHA-256 校验不一致，将改用精准剥离模式还原。")
            except RuntimeError:
                pass
            except Exception:
                pass
        shutil.copy2(bak_path, target)
        return {"ok": True, "method": "backup-restore", "asarPath": str(target)}

    # Surgical fallback if backup was deleted
    archive = AsarArchive(target)
    cs_clean = _strip_patch_blocks(archive.read_text("dist/customScheme.js")).encode("utf-8")
    pl_clean = _strip_patch_blocks(archive.read_text("dist/preload.js")).encode("utf-8")
    archive.write_patched(
        target,
        replacements={
            "dist/customScheme.js": cs_clean,
            "dist/preload.js": pl_clean,
        },
        removals={"dist/wallpaperBackend.js", "dist/wallpaperOverlay.js"},
    )
    return {"ok": True, "method": "surgical-strip", "asarPath": str(target)}
