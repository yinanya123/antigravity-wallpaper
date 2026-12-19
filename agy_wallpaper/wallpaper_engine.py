"""Wallpaper Engine Steam Workshop (431960) scanner and importer."""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any

from .config import classify_media, import_wallpaper_file, load_config


def discover_workshop_dirs(extra_steam_dir: str | None = None) -> list[Path]:
    """Locate Wallpaper Engine workshop/content/431960 folders."""
    direct_workshop_candidates: list[Path] = []
    steam_roots: list[Path] = []

    configured_dir = load_config().get("wallpaperEngineDir")
    if isinstance(configured_dir, str) and configured_dir.strip():
        p = Path(configured_dir.strip()).expanduser()
        direct_workshop_candidates.append(p)
        steam_roots.append(p)

    if extra_steam_dir:
        p = Path(extra_steam_dir).expanduser()
        direct_workshop_candidates.append(p)
        steam_roots.append(p)

    if sys.platform == "win32":
        pf86 = os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")
        pf = os.environ.get("PROGRAMFILES", r"C:\Program Files")
        steam_roots.extend([Path(pf86) / "Steam", Path(pf) / "Steam"])
        for drive in ("C", "D", "E", "F", "G", "H"):
            steam_roots.extend(
                [
                    Path(f"{drive}:\\Steam"),
                    Path(f"{drive}:\\SteamLibrary"),
                    Path(f"{drive}:\\Games\\Steam"),
                    Path(f"{drive}:\\Games\\SteamLibrary"),
                ]
            )
    elif sys.platform == "darwin":
        steam_roots.append(Path.home() / "Library" / "Application Support" / "Steam")
    else:
        steam_roots.append(Path.home() / ".local" / "share" / "Steam")

    # Parse libraryfolders.vdf to discover custom Steam library drives
    expanded_roots = list(steam_roots)
    for root in steam_roots:
        vdf = root / "steamapps" / "libraryfolders.vdf"
        if vdf.is_file():
            try:
                txt = vdf.read_text(encoding="utf-8", errors="ignore")
                for match in re.finditer(r'"path"\s+"([^"]+)"', txt):
                    lib_path = match.group(1).replace("\\\\", "\\")
                    expanded_roots.append(Path(lib_path))
            except Exception:
                pass

    found: list[Path] = []
    seen: set[str] = set()
    for cand in direct_workshop_candidates:
        if cand.is_dir() and cand.name == "431960":
            key = str(cand.resolve()).lower()
            if key not in seen:
                seen.add(key)
                found.append(cand.resolve())
    for root in expanded_roots:
        workshop = root / "steamapps" / "workshop" / "content" / "431960"
        if workshop.is_dir():
            key = str(workshop.resolve()).lower()
            if key not in seen:
                seen.add(key)
                found.append(workshop.resolve())
    return found


def scan_wallpaper_engine(extra_steam_dir: str | None = None) -> list[dict[str, Any]]:
    """Return discovered Wallpaper Engine items sorted by direct media first."""
    items: list[dict[str, Any]] = []
    for workshop_dir in discover_workshop_dirs(extra_steam_dir):
        for entry in workshop_dir.iterdir():
            if not entry.is_dir():
                continue
            proj_file = entry / "project.json"
            if not proj_file.is_file():
                continue
            try:
                proj = json.loads(proj_file.read_text(encoding="utf-8", errors="ignore"))
            except Exception:
                continue

            title = str(proj.get("title") or entry.name)
            we_type = str(proj.get("type") or "unknown").lower()
            file_rel = proj.get("file") if isinstance(proj.get("file"), str) else ""
            preview_rel = proj.get("preview") if isinstance(proj.get("preview"), str) else ""

            best_path: Path | None = None
            media_kind = "scene"

            if file_rel:
                cand = entry / file_rel
                if cand.is_file() and classify_media(cand.name) != "unknown":
                    best_path = cand
                    media_kind = classify_media(cand.name)

            if best_path is None and preview_rel:
                prev = entry / preview_rel
                if prev.is_file() and classify_media(prev.name) != "unknown":
                    best_path = prev
                    media_kind = "preview"

            if best_path is not None:
                items.append(
                    {
                        "id": entry.name,
                        "title": title,
                        "weType": we_type,
                        "mediaKind": media_kind,
                        "filePath": str(best_path),
                        "fileName": best_path.name,
                    }
                )

    rank = {"video": 0, "image": 1, "preview": 2}
    items.sort(key=lambda x: (rank.get(x["mediaKind"], 9), x["title"].lower()))
    return items


def import_we_item(item: dict[str, Any], set_active: bool = True) -> dict[str, Any]:
    """Import a scanned Wallpaper Engine item into ~/.antigravity-wallpaper/wallpapers."""
    src = Path(item["filePath"])
    if not src.is_file():
        raise FileNotFoundError(f"找不到素材文件: {src}")
    return import_wallpaper_file(src, set_active=set_active)
