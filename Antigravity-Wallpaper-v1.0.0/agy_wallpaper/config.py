"""Configuration and local wallpaper library management."""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path
from typing import Any

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".bmp"}
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".mkv", ".ogg", ".m4v"}
SUPPORTED_EXTENSIONS = IMAGE_EXTENSIONS | VIDEO_EXTENSIONS

DEFAULT_CONFIG: dict[str, Any] = {
    "enabled": True,
    "activeWallpaper": "",
    "wallpaperEngineDir": "",
    "displayMode": "always",  # "always" | "homepage" | "off"
    "opacity": 0.85,
    "chatOpacity": 0.55,
    "scrim": 0.22,
    "panelOpacity": 0.32,
    "blur": 0,
    "brightness": 100,
    "fit": "cover",  # "cover" | "contain"
    "playbackRate": 1.0,
    "pauseOnBlur": True,
    "showFloatingButton": True,
    "surfaceGlass": True,
}


def get_data_dir() -> Path:
    """Return ~/.antigravity-wallpaper directory (or AGY_WALLPAPER_DATA_DIR override)."""
    override = os.environ.get("AGY_WALLPAPER_DATA_DIR")
    data_dir = Path(override).expanduser() if override else (Path.home() / ".antigravity-wallpaper")
    data_dir.mkdir(parents=True, exist_ok=True)
    return data_dir


def get_wallpapers_dir() -> Path:
    """Return ~/.antigravity-wallpaper/wallpapers directory."""
    wp_dir = get_data_dir() / "wallpapers"
    wp_dir.mkdir(parents=True, exist_ok=True)
    return wp_dir


def get_backups_dir() -> Path:
    """Return ~/.antigravity-wallpaper/backups directory."""
    backup_dir = get_data_dir() / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    return backup_dir


def get_config_path() -> Path:
    return get_data_dir() / "config.json"


def load_config() -> dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    cfg_path = get_config_path()
    if cfg_path.exists():
        try:
            raw = json.loads(cfg_path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                cfg.update(raw)
        except Exception:
            pass
    return cfg


def save_config(updates: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config()
    cfg.update(updates)
    cfg_path = get_config_path()
    cfg_path.write_text(
        json.dumps(cfg, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return cfg


def classify_media(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext in VIDEO_EXTENSIONS:
        return "video"
    if ext in IMAGE_EXTENSIONS:
        return "image"
    return "unknown"


def list_wallpapers() -> list[dict[str, Any]]:
    wp_dir = get_wallpapers_dir()
    items: list[dict[str, Any]] = []
    for entry in sorted(wp_dir.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if not entry.is_file():
            continue
        media_type = classify_media(entry.name)
        if media_type == "unknown":
            continue
        stat = entry.stat()
        items.append(
            {
                "name": entry.name,
                "path": str(entry),
                "type": media_type,
                "size": stat.st_size,
            }
        )
    return items


def import_wallpaper_file(src_path: str | os.PathLike[str], set_active: bool = True) -> dict[str, Any]:
    src = Path(src_path).expanduser().resolve()
    if not src.is_file():
        raise FileNotFoundError(f"找不到壁纸文件: {src}")

    media_type = classify_media(src.name)
    if media_type == "unknown":
        raise ValueError(
            f"不支持的文件格式: {src.suffix}（支持图片: {', '.join(sorted(IMAGE_EXTENSIONS))}；"
            f"视频: {', '.join(sorted(VIDEO_EXTENSIONS))}）"
        )

    wp_dir = get_wallpapers_dir()
    target = wp_dir / src.name
    if target.exists() and target.resolve() != src:
        stem = src.stem
        suffix = src.suffix
        idx = 1
        while (wp_dir / f"{stem}_{idx}{suffix}").exists():
            idx += 1
        target = wp_dir / f"{stem}_{idx}{suffix}"

    if target.resolve() != src:
        shutil.copy2(src, target)

    if set_active:
        save_config({"activeWallpaper": target.name, "enabled": True})

    return {
        "name": target.name,
        "path": str(target),
        "type": media_type,
        "size": target.stat().st_size,
    }
