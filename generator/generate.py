"""将部署者选择的 API 源地址写入可独立托管的账号站"""

import argparse
import ipaddress
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def api_origin(value: str) -> str:
    """校验 HTTPS 源地址并保留非默认端口"""
    if not re.fullmatch(r"https://(?:\[[\da-f:.]+\]|[\w.-]+)(?::[0-9]+)?/?", value, re.I):
        raise ValueError("Enter an HTTPS origin with just the hostname and optional port")
    address = urlsplit(value)
    host = address.hostname
    if ":" in host:
        host = f"[{ipaddress.IPv6Address(host).compressed}]"
    else:
        # 仅用编码后的标签检查长度，保留浏览器解析国际化域名所需的原始字符
        dns_name = host.removesuffix(".").encode("idna").decode("ascii")
        labels = dns_name.split(".")
        if len(dns_name) > 253 or not all(
            re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in labels
        ):
            raise ValueError("Enter a valid API hostname")
        if re.fullmatch(r"(?:[0-9]+|0x[0-9a-f]*)", labels[-1]):
            host = str(ipaddress.IPv4Address(dns_name))
    port = address.port
    if port == 0:
        raise ValueError("Enter an API port between 1 and 65535")
    return f"https://{host}" if port in (None, 443) else f"https://{host}:{port}"


def write_site(archive: ZipFile, template: Path, origin: str) -> None:
    """写入部署地址，保留其余静态资源的原始内容"""
    marker = b'apiBase:"__CERUNITE_API_ORIGIN__"'
    setting = b"apiBase:" + json.dumps(origin).encode("ascii")
    for path in sorted(template.rglob("*")):
        if not path.is_file():
            continue
        name = path.relative_to(template).as_posix()
        data = path.read_bytes()
        if path.suffix == ".html":
            if data.count(marker) != 1:
                raise ValueError(f"Missing or ambiguous API setting in {name}")
            data = data.replace(marker, setting)
        # 固定文件时间与读权限，同一模板和源地址可重复生成相同的文件
        entry = ZipInfo(name)
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, data, compress_type=ZIP_DEFLATED)


def generate(template: Path, origin: str, output: Path) -> None:
    """把完整站点写成 ZIP，成功后再替换同名输出"""
    origin = api_origin(origin)
    if not (template / "index.html").is_file():
        raise ValueError("The generator is missing its site template")
    output.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=output.parent, delete=False) as temporary:
        staged = Path(temporary.name)
    try:
        with ZipFile(staged, "w") as archive:
            write_site(archive, template, origin)
        staged.chmod(0o644)
        staged.replace(output)
    finally:
        staged.unlink(missing_ok=True)


def main() -> None:
    """从参数、环境变量或交互提示读取部署地址"""
    parser = argparse.ArgumentParser(description="Generate a static Cerunite account site")
    # 生成器和导出的站点共用模板里的构建版本
    template = Path(__file__).resolve().with_name("template")
    info = template / "build-info.json"
    version = json.loads(info.read_text(encoding="utf-8"))["version"] if info.is_file() else "dev"
    parser.add_argument("--version", action="version", version=version)
    parser.add_argument("--api-base", default=os.getenv("NUXT_PUBLIC_API_BASE"),
                        help="public HTTPS origin of the backend")
    parser.add_argument("--output", type=Path, default=Path("cerunite-site.zip"),
                        help="destination ZIP file")
    options = parser.parse_args()
    origin = options.api_base

    # 命令行参数和环境变量都未提供地址时，允许部署者在终端填写
    if not origin and sys.stdin.isatty():
        try:
            origin = input("Backend HTTPS origin: ").strip()
        except EOFError:
            pass
    if not origin:
        parser.error("Supply --api-base or NUXT_PUBLIC_API_BASE, or run with an interactive terminal")
    try:
        generate(template, origin, options.output)
    except (OSError, ValueError) as failure:
        parser.exit(1, f"{parser.prog}: {failure}\n")
    print(f"Generated {options.output}")


if __name__ == "__main__":
    main()
