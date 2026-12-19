"""Pure-Python Electron ASAR archive reader and surgical patcher.

Reads and writes Electron's Chromium-Pickle ASAR format without requiring Node.js
or external npm packages. Preserves unpacked entries, executable flags, symlinks,
and file integrity metadata.
"""

from __future__ import annotations

import hashlib
import json
import struct
from pathlib import Path
from typing import Any


def _align4(n: int) -> int:
    return (n + 3) & ~3


def _compute_integrity(data: bytes, block_size: int = 4 * 1024 * 1024) -> dict[str, Any]:
    full_hash = hashlib.sha256(data).hexdigest()
    blocks: list[str] = []
    if not data:
        blocks.append(hashlib.sha256(b"").hexdigest())
    else:
        for i in range(0, len(data), block_size):
            blocks.append(hashlib.sha256(data[i : i + block_size]).hexdigest())
    return {
        "algorithm": "SHA256",
        "hash": full_hash,
        "blockSize": block_size,
        "blocks": blocks,
    }


class AsarArchive:
    """In-memory handle for reading and surgically updating an Electron ASAR file."""

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        self.header: dict[str, Any] = {}
        self.base_offset: int = 0
        self._load_header()

    def _load_header(self) -> None:
        with self.path.open("rb") as f:
            raw_prefix = f.read(16)
            if len(raw_prefix) < 16:
                raise ValueError(f"无效的 ASAR 文件（过短）: {self.path}")
            data_size, header_size, header_obj_size, str_size = struct.unpack("<IIII", raw_prefix)
            if data_size != 4:
                raise ValueError(f"不支持的 ASAR pickle 头部: data_size={data_size}")
            json_bytes = f.read(str_size)
            if len(json_bytes) != str_size:
                raise ValueError("ASAR JSON 头部截断")
            self.header = json.loads(json_bytes.decode("utf-8"))
            self.base_offset = 8 + header_size

    def _resolve_node(self, rel_path: str) -> dict[str, Any] | None:
        parts = [p for p in rel_path.replace("\\", "/").split("/") if p]
        node: dict[str, Any] = self.header
        for part in parts:
            files = node.get("files")
            if not isinstance(files, dict) or part not in files:
                return None
            node = files[part]
        return node

    def exists(self, rel_path: str) -> bool:
        return self._resolve_node(rel_path) is not None

    def read_bytes(self, rel_path: str) -> bytes:
        node = self._resolve_node(rel_path)
        if node is None or "files" in node:
            raise FileNotFoundError(f"ASAR 中不存在文件: {rel_path}")
        if node.get("unpacked"):
            unpacked_file = Path(str(self.path) + ".unpacked") / rel_path
            return unpacked_file.read_bytes()
        offset = int(node["offset"])
        size = int(node["size"])
        with self.path.open("rb") as f:
            f.seek(self.base_offset + offset)
            return f.read(size)

    def read_text(self, rel_path: str, encoding: str = "utf-8") -> str:
        return self.read_bytes(rel_path).decode(encoding)

    def write_patched(
        self,
        dest_path: str | Path,
        replacements: dict[str, bytes] | None = None,
        removals: set[str] | None = None,
    ) -> None:
        """Rebuild the ASAR archive with added/replaced/removed files.

        Unmodified packed files are streamed directly from the original archive.
        """
        replacements = {
            k.replace("\\", "/").lstrip("/"): v for k, v in (replacements or {}).items()
        }
        removals = {k.replace("\\", "/").lstrip("/") for k in (removals or set())}

        # Collect existing packed entries and build new header tree
        new_header: dict[str, Any] = {"files": {}}
        data_plan: list[tuple[str, bytes | tuple[int, int]]] = []
        current_offset = 0

        def copy_tree(src_node: dict[str, Any], dst_node: dict[str, Any], prefix: str) -> None:
            nonlocal current_offset
            for name, entry in src_node.get("files", {}).items():
                rel = f"{prefix}/{name}" if prefix else name
                if rel in removals:
                    continue
                if "files" in entry:
                    sub: dict[str, Any] = {"files": {}}
                    if entry.get("unpacked"):
                        sub["unpacked"] = True
                    copy_tree(entry, sub, rel)
                    dst_node["files"][name] = sub
                else:
                    if rel in replacements:
                        payload = replacements[rel]
                        new_entry: dict[str, Any] = {
                            "size": len(payload),
                            "offset": str(current_offset),
                        }
                        if entry.get("executable"):
                            new_entry["executable"] = True
                        if "integrity" in entry:
                            new_entry["integrity"] = _compute_integrity(payload)
                        dst_node["files"][name] = new_entry
                        data_plan.append((rel, payload))
                        current_offset += len(payload)
                    elif entry.get("unpacked") or "link" in entry:
                        dst_node["files"][name] = json.loads(json.dumps(entry))
                    else:
                        old_offset = int(entry["offset"])
                        size = int(entry["size"])
                        new_entry = json.loads(json.dumps(entry))
                        new_entry["offset"] = str(current_offset)
                        dst_node["files"][name] = new_entry
                        data_plan.append((rel, (old_offset, size)))
                        current_offset += size

        copy_tree(self.header, new_header, "")

        # Insert brand-new files from replacements that weren't in original tree
        for rel, payload in replacements.items():
            if rel in removals:
                continue
            parts = rel.split("/")
            node = new_header
            already_exists = True
            for part in parts[:-1]:
                if part not in node["files"]:
                    node["files"][part] = {"files": {}}
                    already_exists = False
                node = node["files"][part]
            fname = parts[-1]
            if not already_exists or fname not in node["files"]:
                node["files"][fname] = {
                    "size": len(payload),
                    "offset": str(current_offset),
                    "integrity": _compute_integrity(payload),
                }
                data_plan.append((rel, payload))
                current_offset += len(payload)

        # Serialize Chromium Pickle header
        json_bytes = json.dumps(new_header, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        str_size = len(json_bytes)
        padded_str_size = _align4(str_size)
        pad_bytes = b"\x00" * (padded_str_size - str_size)

        header_obj_size = 4 + padded_str_size
        header_size = 4 + header_obj_size
        prefix = struct.pack("<IIII", 4, header_size, header_obj_size, str_size)

        dest = Path(dest_path)
        tmp_dest = dest.with_suffix(dest.suffix + ".tmp")
        with self.path.open("rb") as src_f, tmp_dest.open("wb") as dst_f:
            dst_f.write(prefix)
            dst_f.write(json_bytes)
            dst_f.write(pad_bytes)

            for _rel, item in data_plan:
                if isinstance(item, bytes):
                    dst_f.write(item)
                else:
                    old_offset, size = item
                    src_f.seek(self.base_offset + old_offset)
                    remaining = size
                    while remaining > 0:
                        chunk = src_f.read(min(remaining, 1024 * 1024))
                        if not chunk:
                            raise IOError("读取原始 ASAR 数据时意外到达文件末尾")
                        dst_f.write(chunk)
                        remaining -= len(chunk)

        tmp_dest.replace(dest)
