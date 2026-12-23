"""只解压单个应用，使用独立空目录，最后恢复包内相对符号链接。"""
import os
import stat
import shutil
import sys
import zipfile
from pathlib import Path

archive, output, limit = sys.argv[1:]
root = Path(output).resolve()
root.mkdir(mode=0o700)
links = []
names = set()
total = 0
app = None
with zipfile.ZipFile(archive) as z:
    if len(z.infolist()) > 100000:
        raise ValueError("文件数量超过限制")
    for f in z.infolist():
        name = f.filename.rstrip("/")
        if name.startswith("__MACOSX/"):
            continue
        parts = name.split("/")
        if any(p in ("", ".", "..") for p in parts) or any(ord(c)<32 for c in name):
            raise ValueError("无效 ZIP 路径")
        app = app or parts[0]
        if app.strip()!=app or not app.endswith(".app") or parts[0] != app or name in names:
            raise ValueError("请上传仅包含一个顶层 .app 的 ZIP")
        names.add(name)
        total += f.file_size
        if total > int(limit):
            raise ValueError("解压体积超过限制")
        target = root / name
        mode = f.external_attr >> 16
        if f.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        elif stat.S_ISLNK(mode):
            if f.file_size>4096:
                raise ValueError("链接过长")
            dest = z.read(f).decode()
            if os.path.isabs(dest) or os.path.commonpath([root/app,os.path.abspath(target.parent/dest)])!=str(root/app):
                raise ValueError("禁止外部链接")
            target.parent.mkdir(parents=True,exist_ok=True)
            links.append((target,dest))
        elif stat.S_ISREG(mode) or not stat.S_IFMT(mode):
            target.parent.mkdir(parents=True,exist_ok=True)
            with z.open(f) as src, target.open("xb") as out:
                shutil.copyfileobj(src,out)
            target.chmod(0o755 if mode & 0o111 else 0o644)
        else:
            raise ValueError("不支持的文件类型")
    for path,dest in links:
        path.symlink_to(dest)
    for path,_ in links:
        if root/app not in path.resolve(strict=True).parents:
            raise ValueError("链接目标超出应用目录")
if not app or not (root/app/'Contents/Info.plist').is_file():
    raise ValueError("找不到应用 Info.plist")
print(app)
