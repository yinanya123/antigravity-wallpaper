"""Zero-dependency Tkinter GUI manager for Antigravity 2.0 Wallpapers."""

from __future__ import annotations

import ctypes
import os
import sys
import tkinter as tk
from tkinter import filedialog, font as tkfont, messagebox, ttk

from agy_wallpaper.config import (
    get_wallpapers_dir,
    import_wallpaper_file,
    list_wallpapers,
    load_config,
    save_config,
)
from agy_wallpaper.patcher import get_status, install_patch, uninstall_patch
from agy_wallpaper.wallpaper_engine import import_we_item, scan_wallpaper_engine


class WallpaperManagerApp:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.root.title("Antigravity 2.0 壁纸管理器（静态 / 动态）")

        self.we_items: list[dict] = []
        self._build_ui()
        self.refresh_all()

    def _build_ui(self) -> None:
        pad = {"padx": 12, "pady": 6}

        # Top status frame
        status_frame = ttk.LabelFrame(self.root, text="Antigravity 2.0 客户端状态")
        status_frame.pack(fill="x", **pad)

        self.status_label = ttk.Label(status_frame, text="检测中...", justify="left")
        self.status_label.pack(side="left", padx=10, pady=8, fill="x", expand=True)

        btn_box = ttk.Frame(status_frame)
        btn_box.pack(side="right", padx=10, pady=8)

        ttk.Button(btn_box, text="安装 / 更新补丁", command=self.on_install).pack(side="left", padx=4)
        ttk.Button(btn_box, text="还原官方原版", command=self.on_uninstall).pack(side="left", padx=4)
        ttk.Button(btn_box, text="刷新状态", command=self.refresh_all).pack(side="left", padx=4)

        # Notebook tabs
        nb = ttk.Notebook(self.root)
        nb.pack(fill="both", expand=True, padx=12, pady=6)

        # Tab 1: Local Wallpaper Library
        tab_lib = ttk.Frame(nb)
        nb.add(tab_lib, text="我的壁纸库（静态 / 动态）")

        lib_top = ttk.Frame(tab_lib)
        lib_top.pack(fill="x", padx=10, pady=8)
        ttk.Button(lib_top, text="+ 导入本地图片 / 视频", command=self.on_pick_local).pack(side="left", padx=4)
        ttk.Button(lib_top, text="设为当前壁纸", command=self.on_activate_selected).pack(side="left", padx=4)
        ttk.Button(lib_top, text="打开壁纸目录", command=self.on_open_dir).pack(side="left", padx=4)

        self.lib_tree = ttk.Treeview(tab_lib, columns=("type", "size", "status"), show="tree headings", height=12)
        self.lib_tree.heading("#0", text="文件名")
        self.lib_tree.heading("type", text="类型")
        self.lib_tree.heading("size", text="大小")
        self.lib_tree.heading("status", text="状态")
        self.lib_tree.column("#0", width=360)
        self.lib_tree.column("type", width=90, anchor="center")
        self.lib_tree.column("size", width=90, anchor="center")
        self.lib_tree.column("status", width=100, anchor="center")
        self.lib_tree.pack(fill="both", expand=True, padx=10, pady=(0, 10))
        self.lib_tree.bind("<Double-1>", lambda _e: self.on_activate_selected())

        # Tab 2: Wallpaper Engine Scanner
        tab_we = ttk.Frame(nb)
        nb.add(tab_we, text="Wallpaper Engine 扫描导入")

        we_top = ttk.Frame(tab_we)
        we_top.pack(fill="x", padx=10, pady=8)
        ttk.Button(we_top, text="自动扫描 Steam 创意工坊", command=self.on_scan_we).pack(side="left", padx=4)
        ttk.Button(we_top, text="导入选中壁纸", command=self.on_import_we).pack(side="left", padx=4)
        ttk.Button(we_top, text="更改目录", command=self.on_pick_we_dir).pack(side="left", padx=4)
        self.we_info = ttk.Label(we_top, text=f"当前目录: {load_config().get('wallpaperEngineDir', '')}")
        self.we_info.pack(side="left", padx=10)

        self.we_tree = ttk.Treeview(tab_we, columns=("kind", "id"), show="tree headings", height=12)
        self.we_tree.heading("#0", text="壁纸标题")
        self.we_tree.heading("kind", text="素材类型")
        self.we_tree.heading("id", text="创意工坊 ID")
        self.we_tree.column("#0", width=400)
        self.we_tree.column("kind", width=110, anchor="center")
        self.we_tree.column("id", width=120, anchor="center")
        self.we_tree.pack(fill="both", expand=True, padx=10, pady=(0, 10))
        self.we_tree.bind("<Double-1>", lambda _e: self.on_import_we())

        # Tab 3: Display Settings
        tab_cfg = ttk.Frame(nb)
        nb.add(tab_cfg, text="视觉参数预设")

        cfg_box = ttk.Frame(tab_cfg)
        cfg_box.pack(fill="both", expand=True, padx=16, pady=12)

        self.mode_var = tk.StringVar(value="always")
        self.opacity_var = tk.DoubleVar(value=0.85)
        self.panel_opacity_var = tk.DoubleVar(value=0.32)
        self.scrim_var = tk.DoubleVar(value=0.22)
        self.blur_var = tk.IntVar(value=0)
        self.glass_var = tk.BooleanVar(value=True)
        self.pause_var = tk.BooleanVar(value=True)

        ttk.Label(cfg_box, text="显示模式:").grid(row=0, column=0, sticky="w", pady=6)
        mode_row = ttk.Frame(cfg_box)
        mode_row.grid(row=0, column=1, sticky="w", pady=6)
        ttk.Radiobutton(mode_row, text="全局显示", variable=self.mode_var, value="always").pack(side="left", padx=6)
        ttk.Radiobutton(mode_row, text="主页高亮（对话页自动淡化）", variable=self.mode_var, value="homepage").pack(side="left", padx=6)
        ttk.Radiobutton(mode_row, text="暂时关闭", variable=self.mode_var, value="off").pack(side="left", padx=6)

        ttk.Label(cfg_box, text="壁纸不透明度:").grid(row=1, column=0, sticky="w", pady=6)
        ttk.Scale(cfg_box, from_=0.1, to=1.0, variable=self.opacity_var, length=320).grid(row=1, column=1, sticky="w", pady=6)

        ttk.Label(cfg_box, text="侧边栏/面板不透明度:").grid(row=2, column=0, sticky="w", pady=6)
        ttk.Scale(cfg_box, from_=0.0, to=0.9, variable=self.panel_opacity_var, length=320).grid(row=2, column=1, sticky="w", pady=6)

        ttk.Label(cfg_box, text="暗色遮罩强度:").grid(row=3, column=0, sticky="w", pady=6)
        ttk.Scale(cfg_box, from_=0.0, to=0.85, variable=self.scrim_var, length=320).grid(row=3, column=1, sticky="w", pady=6)

        ttk.Label(cfg_box, text="背景模糊 (px):").grid(row=4, column=0, sticky="w", pady=6)
        ttk.Scale(cfg_box, from_=0, to=20, variable=self.blur_var, length=320).grid(row=4, column=1, sticky="w", pady=6)

        ttk.Checkbutton(cfg_box, text="界面半透明穿透（毛玻璃效果）", variable=self.glass_var).grid(row=5, column=1, sticky="w", pady=6)
        ttk.Checkbutton(cfg_box, text="窗口失焦或最小化时自动暂停视频省电", variable=self.pause_var).grid(row=6, column=1, sticky="w", pady=6)

        ttk.Button(cfg_box, text="保存参数配置", command=self.on_save_cfg).grid(row=7, column=1, sticky="w", pady=12)

        # Footer tip
        tip = ttk.Label(
            self.root,
            text="提示：安装补丁前请完全退出 Antigravity 2.0（含托盘图标）。启动后在客户端内按 Ctrl+Alt+W 可实时切换与调节。",
            foreground="#555",
        )
        tip.pack(fill="x", padx=14, pady=(0, 8))

    def refresh_all(self) -> None:
        st = get_status()
        patched_txt = "已安装补丁" if st["patched"] else "未安装（官方原版）"
        run_txt = "运行中（安装/还原前请先退出）" if st["running"] else "未运行（可执行安装/还原）"
        self.status_label.config(
            text=f"版本: Antigravity {st['appVersion']}  |  补丁: {patched_txt}  |  进程: {run_txt}\n路径: {st['asarPath']}"
        )

        cfg = load_config()
        self.mode_var.set(cfg.get("displayMode", "always"))
        self.opacity_var.set(float(cfg.get("opacity", 0.85)))
        self.panel_opacity_var.set(float(cfg.get("panelOpacity", 0.32)))
        self.scrim_var.set(float(cfg.get("scrim", 0.22)))
        self.blur_var.set(int(cfg.get("blur", 0)))
        self.glass_var.set(bool(cfg.get("surfaceGlass", True)))
        self.pause_var.set(bool(cfg.get("pauseOnBlur", True)))

        for row in self.lib_tree.get_children():
            self.lib_tree.delete(row)
        active = cfg.get("activeWallpaper", "")
        for item in list_wallpapers():
            kind = "动态视频" if item["type"] == "video" else "静态图片"
            size_mb = f"{item['size'] / (1024 * 1024):.1f} MB"
            flag = "当前使用" if item["name"] == active else ""
            self.lib_tree.insert("", "end", iid=item["name"], text=item["name"], values=(kind, size_mb, flag))

    def on_install(self) -> None:
        try:
            res = install_patch()
            messagebox.showinfo(
                "安装成功",
                f"已成功注入 Antigravity {res['appVersion']}！\n"
                f"原版已自动备份至:\n{res.get('backupPath', '')}\n\n"
                f"现在重新打开 Antigravity 2.0，按 Ctrl+Alt+W 即可使用壁纸面板。",
            )
            self.refresh_all()
        except Exception as exc:
            messagebox.showerror("安装失败", str(exc))

    def on_uninstall(self) -> None:
        if not messagebox.askyesno("确认还原", "确定要还原 Antigravity 2.0 到官方原版吗？（你的壁纸库不会被删除）"):
            return
        try:
            res = uninstall_patch()
            messagebox.showinfo("还原成功", f"已还原为官方原版（方式: {res['method']}）。")
            self.refresh_all()
        except Exception as exc:
            messagebox.showerror("还原失败", str(exc))

    def on_pick_local(self) -> None:
        path = filedialog.askopenfilename(
            title="选择静态图片或动态视频壁纸",
            filetypes=[
                ("图片与视频", "*.mp4 *.webm *.mov *.mkv *.jpg *.jpeg *.png *.webp *.gif *.avif *.bmp"),
                ("动态视频", "*.mp4 *.webm *.mov *.mkv"),
                ("静态图片", "*.jpg *.jpeg *.png *.webp *.gif *.avif *.bmp"),
            ],
        )
        if not path:
            return
        try:
            info = import_wallpaper_file(path, set_active=True)
            messagebox.showinfo("导入成功", f"已导入并设为当前壁纸：\n{info['name']}")
            self.refresh_all()
        except Exception as exc:
            messagebox.showerror("导入失败", str(exc))

    def on_activate_selected(self) -> None:
        sel = self.lib_tree.selection()
        if not sel:
            return
        name = sel[0]
        save_config({"activeWallpaper": name, "enabled": True})
        self.refresh_all()

    def on_open_dir(self) -> None:
        os.startfile(str(get_wallpapers_dir()))

    def on_pick_we_dir(self) -> None:
        chosen = filedialog.askdirectory(title="选择 Wallpaper Engine 目录（431960 或 Steam 根目录）")
        if not chosen:
            return
        save_config({"wallpaperEngineDir": chosen})
        self.we_info.config(text=f"当前目录: {chosen}")
        self.on_scan_we()

    def on_scan_we(self) -> None:
        self.we_items = scan_wallpaper_engine()
        for row in self.we_tree.get_children():
            self.we_tree.delete(row)
        tag_map = {"video": "动态视频", "image": "静态图片", "preview": "场景预览图"}
        for idx, item in enumerate(self.we_items):
            self.we_tree.insert(
                "",
                "end",
                iid=str(idx),
                text=item["title"],
                values=(tag_map.get(item["mediaKind"], item["mediaKind"]), item["id"]),
            )
        self.we_info.config(text=f"共发现 {len(self.we_items)} 个 Wallpaper Engine 壁纸")

    def on_import_we(self) -> None:
        sel = self.we_tree.selection()
        if not sel:
            return
        item = self.we_items[int(sel[0])]
        try:
            info = import_we_item(item, set_active=True)
            messagebox.showinfo("导入成功", f"已导入并设为当前壁纸：\n{info['name']}")
            self.refresh_all()
        except Exception as exc:
            messagebox.showerror("导入失败", str(exc))

    def on_save_cfg(self) -> None:
        save_config(
            {
                "displayMode": self.mode_var.get(),
                "enabled": self.mode_var.get() != "off",
                "opacity": round(float(self.opacity_var.get()), 2),
                "panelOpacity": round(float(self.panel_opacity_var.get()), 2),
                "scrim": round(float(self.scrim_var.get()), 2),
                "blur": int(self.blur_var.get()),
                "surfaceGlass": bool(self.glass_var.get()),
                "pauseOnBlur": bool(self.pause_var.get()),
            }
        )
        messagebox.showinfo("已保存", "配置已保存（如果 Antigravity 正在运行，重启或在应用内按 Ctrl+Alt+W 实时调整）。")


def _enable_hidpi() -> None:
    """Enable Per-Monitor High-DPI rendering on Windows so tkinter UI is razor-sharp."""
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


def run_gui() -> None:
    _enable_hidpi()
    root = tk.Tk()
    # Apply crisp Windows UI font & proportional scaling on HiDPI screens
    try:
        dpi = root.winfo_fpixels("1i")
        scale = max(1.0, dpi / 96.0)
        root.geometry(f"{int(780 * scale)}x{int(600 * scale)}")
        root.minsize(int(680 * scale), int(520 * scale))
        default_font = tkfont.nametofont("TkDefaultFont")
        default_font.configure(family="Microsoft YaHei UI", size=9)
        text_font = tkfont.nametofont("TkTextFont")
        text_font.configure(family="Microsoft YaHei UI", size=9)
        style = ttk.Style(root)
        style.configure("Treeview", rowheight=int(24 * scale), font=("Microsoft YaHei UI", 9))
        style.configure("Treeview.Heading", font=("Microsoft YaHei UI", 9, "bold"))
    except Exception:
        pass
    WallpaperManagerApp(root)
    root.mainloop()


if __name__ == "__main__":
    run_gui()
