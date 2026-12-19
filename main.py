"""Antigravity 2.0 Wallpaper Manager CLI."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from agy_wallpaper.config import (
    import_wallpaper_file,
    list_wallpapers,
    load_config,
    save_config,
)
from agy_wallpaper.patcher import get_status, install_patch, uninstall_patch, verify_asar
from agy_wallpaper.wallpaper_engine import import_we_item, scan_wallpaper_engine


def cmd_status(args: argparse.Namespace) -> int:
    st = get_status(Path(args.asar) if args.asar else None)
    print(json.dumps(st, ensure_ascii=False, indent=2))
    return 0


def cmd_verify(args: argparse.Namespace) -> int:
    res = verify_asar(Path(args.asar) if args.asar else None)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0 if res.get("ok") else 1


def cmd_install(args: argparse.Namespace) -> int:
    try:
        res = install_patch(
            Path(args.asar) if args.asar else None,
            allow_while_running=args.force,
        )
        print("安装成功！")
        print(f"  目标文件: {res['asarPath']}")
        print(f"  应用版本: {res['appVersion']}")
        if res.get("backupPath"):
            print(f"  原始备份: {res['backupPath']}")
        print("\n重新启动 Antigravity 2.0 后，按 Ctrl+Alt+W 或点击右下角「壁纸」按钮即可切换静态/动态壁纸。")
        return 0
    except Exception as exc:
        print(f"安装失败: {exc}", file=sys.stderr)
        return 1


def cmd_uninstall(args: argparse.Namespace) -> int:
    try:
        res = uninstall_patch(
            Path(args.asar) if args.asar else None,
            allow_while_running=args.force,
        )
        print(f"已还原 Antigravity 原始文件（方式: {res['method']}）。")
        return 0
    except Exception as exc:
        print(f"还原失败: {exc}", file=sys.stderr)
        return 1


def cmd_import(args: argparse.Namespace) -> int:
    try:
        info = import_wallpaper_file(args.file, set_active=not args.no_activate)
        kind = "动态视频" if info["type"] == "video" else "静态图片"
        print(f"已导入{kind}: {info['name']} -> {info['path']}")
        if not args.no_activate:
            print("已设为当前壁纸。")
        return 0
    except Exception as exc:
        print(f"导入失败: {exc}", file=sys.stderr)
        return 1


def cmd_list(_args: argparse.Namespace) -> int:
    cfg = load_config()
    items = list_wallpapers()
    if not items:
        print("当前壁纸库为空。请使用 `python main.py import <图片或视频路径>` 导入壁纸。")
        return 0
    for idx, item in enumerate(items, 1):
        mark = "*" if item["name"] == cfg.get("activeWallpaper") else " "
        kind = "动态" if item["type"] == "video" else "静态"
        mb = item["size"] / (1024 * 1024)
        print(f"[{mark}] {idx}. [{kind}] {item['name']} ({mb:.1f} MB)")
    return 0


def cmd_set(args: argparse.Namespace) -> int:
    items = list_wallpapers()
    names = {i["name"] for i in items}
    if args.name not in names:
        print(f"壁纸库中找不到: {args.name}", file=sys.stderr)
        return 1
    save_config({"activeWallpaper": args.name, "enabled": True})
    print(f"已切换当前壁纸为: {args.name}")
    return 0


def cmd_scan_we(args: argparse.Namespace) -> int:
    items = scan_wallpaper_engine(args.steam_dir)
    if not items:
        print("未在常见 Steam 目录中检测到 Wallpaper Engine (431960) 壁纸。")
        print("你可以通过 `--steam-dir <你的Steam目录>` 指定路径，或直接 `import` 本地文件。")
        return 0
    print(f"共扫描到 {len(items)} 个 Wallpaper Engine 壁纸：")
    for idx, item in enumerate(items, 1):
        tag = {"video": "动态视频", "image": "静态图片", "preview": "场景预览图"}.get(
            item["mediaKind"], item["mediaKind"]
        )
        print(f"  {idx:2d}. [{tag}] {item['title']}  (ID: {item['id']})")
    if args.pick is not None:
        if 1 <= args.pick <= len(items):
            chosen = items[args.pick - 1]
            info = import_we_item(chosen, set_active=True)
            print(f"\n已导入并设为当前壁纸: {info['name']}")
        else:
            print(f"编号超出范围: 1..{len(items)}", file=sys.stderr)
            return 1
    return 0


def cmd_gui(_args: argparse.Namespace) -> int:
    from gui import run_gui

    run_gui()
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="agy-wallpaper",
        description="Antigravity 2.0 桌面端自定义静态/动态壁纸管理工具",
    )
    sub = parser.add_subparsers(dest="command")

    p_st = sub.add_parser("status", help="查看当前安装状态与配置")
    p_st.add_argument("--asar", help="自定义 app.asar 路径")
    p_st.set_defaults(func=cmd_status)

    p_vf = sub.add_parser("verify", help="只读检测 app.asar 兼容性")
    p_vf.add_argument("--asar", help="自定义 app.asar 路径")
    p_vf.set_defaults(func=cmd_verify)

    p_in = sub.add_parser("install", help="备份并安装壁纸补丁到 Antigravity 2.0")
    p_in.add_argument("--asar", help="自定义 app.asar 路径")
    p_in.add_argument("--force", action="store_true", help="跳过进程运行检查")
    p_in.set_defaults(func=cmd_install)

    p_un = sub.add_parser("uninstall", help="还原 Antigravity 2.0 官方原版 app.asar")
    p_un.add_argument("--asar", help="自定义 app.asar 路径")
    p_un.add_argument("--force", action="store_true", help="跳过进程运行检查")
    p_un.set_defaults(func=cmd_uninstall)

    p_imp = sub.add_parser("import", help="导入本地图片或视频到壁纸库")
    p_imp.add_argument("file", help="图片(.jpg/.png/.webp/.gif)或视频(.mp4/.webm/.mov)路径")
    p_imp.add_argument("--no-activate", action="store_true", help="仅导入不立即激活")
    p_imp.set_defaults(func=cmd_import)

    p_ls = sub.add_parser("list", help="列出壁纸库中的所有壁纸")
    p_ls.set_defaults(func=cmd_list)

    p_set = sub.add_parser("set", help="按文件名切换当前壁纸")
    p_set.add_argument("name", help="壁纸库中的文件名")
    p_set.set_defaults(func=cmd_set)

    p_we = sub.add_parser("scan-we", help="扫描 Steam Wallpaper Engine 创意工坊壁纸")
    p_we.add_argument("--steam-dir", help="手动指定 Steam 安装目录")
    p_we.add_argument("--pick", type=int, help="直接导入指定编号的壁纸")
    p_we.set_defaults(func=cmd_scan_we)

    p_gui = sub.add_parser("gui", help="启动图形化管理界面")
    p_gui.set_defaults(func=cmd_gui)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if not hasattr(args, "func"):
        parser.print_help()
        return 0
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
