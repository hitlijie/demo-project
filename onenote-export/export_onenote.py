#!/usr/bin/env python3
"""通过 Microsoft Graph OneNote API 把笔记本导出为 HTML 与资源文件。

仅使用 Python 标准库。访问令牌通过环境变量或设备代码登录获取，
不会出现在命令行参数中，也不会写入磁盘。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterator

GRAPH_BASE = "https://graph.microsoft.com"
AUTHORITY = "https://login.microsoftonline.com"
SCOPE = "https://graph.microsoft.com/Notes.Read"
PAGE_SIZE = 100
MAX_RETRIES = 5

RESOURCE_URL = re.compile(
    r"https?://[^\s\"'<>]+?/resources/(?P<id>[^/\s\"'<>]+)/\$value", re.IGNORECASE
)
ATTACHMENT_NAME = re.compile(r'data-attachment="([^"]+)"')


class GraphError(RuntimeError):
    pass


@dataclass
class Stats:
    notebooks: int = 0
    sections: int = 0
    pages: int = 0
    resources: int = 0
    skipped: int = 0
    errors: list[str] = field(default_factory=list)


def safe_name(name: str, limit: int = 60) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(" .")
    return (cleaned or "untitled")[:limit]


def host_allowed(url: str, base: str) -> bool:
    host = urllib.parse.urlparse(url).netloc.lower()
    base_host = urllib.parse.urlparse(base).netloc.lower()
    return host == base_host or host == "onenote.com" or host.endswith(".onenote.com")


class GraphClient:
    def __init__(
        self,
        token: str,
        base: str = GRAPH_BASE,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._token = token
        self.base = base.rstrip("/")
        self._sleep = sleep

    def _open(self, url: str, accept: str) -> tuple[bytes, str]:
        if not host_allowed(url, self.base):
            raise GraphError(f"拒绝向非 Microsoft 主机发送令牌: {url}")
        request = urllib.request.Request(
            url,
            headers={"Authorization": f"Bearer {self._token}", "Accept": accept},
        )
        for attempt in range(MAX_RETRIES + 1):
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    return response.read(), response.headers.get("Content-Type", "")
            except urllib.error.HTTPError as err:
                retriable = err.code in (429, 502, 503, 504)
                if not retriable or attempt == MAX_RETRIES:
                    detail = err.read().decode("utf-8", "replace")[:300]
                    raise GraphError(f"HTTP {err.code} {url}: {detail}") from err
                retry_after = err.headers.get("Retry-After", "")
                delay = float(retry_after) if retry_after.isdigit() else 2**attempt
                self._sleep(delay)
            except urllib.error.URLError as err:
                if attempt == MAX_RETRIES:
                    raise GraphError(f"网络错误 {url}: {err.reason}") from err
                self._sleep(2**attempt)
        raise GraphError(f"请求失败: {url}")

    def get_json(self, url: str) -> dict[str, Any]:
        body, _ = self._open(url, "application/json")
        return json.loads(body)

    def get_bytes(self, url: str, accept: str = "*/*") -> tuple[bytes, str]:
        return self._open(url, accept)

    def url(self, path: str) -> str:
        return f"{self.base}/v1.0/me/onenote/{path.lstrip('/')}"

    def collection(self, url: str) -> Iterator[dict[str, Any]]:
        """遍历集合；优先使用 @odata.nextLink，缺失时用 top/skip 翻页。"""
        separator = "&" if "?" in url else "?"
        next_url: str | None = f"{url}{separator}top={PAGE_SIZE}"
        skip = 0
        while next_url:
            payload = self.get_json(next_url)
            items = payload.get("value", [])
            yield from items
            skip += len(items)
            link = payload.get("@odata.nextLink")
            if link:
                next_url = link
            elif len(items) >= PAGE_SIZE:
                next_url = f"{url}{separator}top={PAGE_SIZE}&skip={skip}"
            else:
                next_url = None


def device_code_token(
    client_id: str,
    tenant: str,
    authority: str = AUTHORITY,
    scope: str = SCOPE,
    sleep: Callable[[float], None] = time.sleep,
    notify: Callable[[str], None] = print,
) -> str:
    """设备代码登录。应用需在 Entra 中启用“允许公共客户端流”。"""

    def post(url: str, fields: dict[str, str]) -> dict[str, Any]:
        data = urllib.parse.urlencode(fields).encode()
        try:
            with urllib.request.urlopen(url, data=data, timeout=60) as response:
                return json.loads(response.read())
        except urllib.error.HTTPError as err:
            return json.loads(err.read())

    base = f"{authority.rstrip('/')}/{tenant}/oauth2/v2.0"
    flow = post(f"{base}/devicecode", {"client_id": client_id, "scope": scope})
    if "device_code" not in flow:
        raise GraphError(f"设备代码登录失败: {flow.get('error_description', flow)}")
    notify(flow.get("message", f"请访问 {flow['verification_uri']} 并输入 {flow['user_code']}"))

    interval = int(flow.get("interval", 5))
    deadline = time.monotonic() + int(flow.get("expires_in", 900))
    while time.monotonic() < deadline:
        sleep(interval)
        result = post(
            f"{base}/token",
            {
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
                "client_id": client_id,
                "device_code": flow["device_code"],
            },
        )
        if "access_token" in result:
            return result["access_token"]
        error = result.get("error")
        if error == "authorization_pending":
            continue
        if error == "slow_down":
            interval += 5
            continue
        raise GraphError(f"登录失败: {result.get('error_description', error)}")
    raise GraphError("设备代码已过期，请重新运行")


def walk_sections(
    client: GraphClient, parent_path: str, trail: tuple[str, ...]
) -> Iterator[tuple[tuple[str, ...], dict[str, Any]]]:
    """递归产出 (所在路径, 分区)，覆盖嵌套分区组。"""
    for section in client.collection(client.url(f"{parent_path}/sections")):
        yield trail, section
    for group in client.collection(client.url(f"{parent_path}/sectionGroups")):
        yield from walk_sections(
            client,
            f"sectionGroups/{group['id']}",
            trail + (safe_name(group.get("displayName", "group")),),
        )


def page_file_stem(index: int, page: dict[str, Any]) -> str:
    title = safe_name(page.get("title") or "untitled", 50)
    short_id = safe_name(page["id"].split("!")[-1], 12)
    return f"{index:03d}-{title}-{short_id}"


def export_page(
    client: GraphClient,
    page: dict[str, Any],
    directory: Path,
    stem: str,
    stats: Stats,
) -> dict[str, Any]:
    body, _ = client.get_bytes(client.url(f"pages/{page['id']}/content"), "text/html")
    html = body.decode("utf-8", "replace")
    files_dir = directory / f"{stem}_files"
    resources: dict[str, str] = {}

    def fetch(match: re.Match[str]) -> str:
        url = match.group(0)
        if not host_allowed(url, client.base):
            return url
        resource_id = match.group("id")
        if resource_id in resources:
            return resources[resource_id]
        data, content_type = client.get_bytes(url)
        tag_start = html.rfind("<", 0, match.start())
        tag_end = html.find(">", match.end())
        tag = html[tag_start : tag_end + 1] if tag_start >= 0 and tag_end >= 0 else ""
        attachment = ATTACHMENT_NAME.search(tag)
        extension = Path(attachment.group(1)).suffix if attachment else ""
        if not extension and "/" in content_type:
            extension = "." + content_type.split(";")[0].split("/")[-1].split("+")[0]
        files_dir.mkdir(parents=True, exist_ok=True)
        filename = f"{safe_name(resource_id, 80)}{extension}"
        (files_dir / filename).write_bytes(data)
        relative = urllib.parse.quote(f"{files_dir.name}/{filename}")
        resources[resource_id] = relative
        stats.resources += 1
        return relative

    html = RESOURCE_URL.sub(fetch, html)
    (directory / f"{stem}.html").write_text(html, encoding="utf-8")
    return {"file": f"{stem}.html", "resources": sorted(resources.values())}


def run(
    client: GraphClient,
    out_dir: Path,
    inventory_only: bool = False,
    only_section: str | None = None,
    limit_pages: int | None = None,
    force: bool = False,
    log: Callable[[str], None] = print,
) -> tuple[dict[str, Any], Stats]:
    stats = Stats()
    manifest: dict[str, Any] = {"notebooks": []}
    out_dir.mkdir(parents=True, exist_ok=True)

    for notebook in client.collection(client.url("notebooks")):
        stats.notebooks += 1
        notebook_name = notebook.get("displayName", "notebook")
        notebook_entry: dict[str, Any] = {
            "id": notebook["id"],
            "name": notebook_name,
            "sections": [],
        }
        manifest["notebooks"].append(notebook_entry)
        log(f"笔记本: {notebook_name}")

        for trail, section in walk_sections(
            client, f"notebooks/{notebook['id']}", (safe_name(notebook_name),)
        ):
            section_name = section.get("displayName", "section")
            if only_section and section_name.lower() != only_section.lower():
                continue
            stats.sections += 1
            directory = out_dir.joinpath(*trail, safe_name(section_name))
            section_entry: dict[str, Any] = {
                "id": section["id"],
                "name": section_name,
                "path": "/".join(trail + (safe_name(section_name),)),
                "pages": [],
            }
            notebook_entry["sections"].append(section_entry)

            pages = client.collection(
                client.url(f"sections/{section['id']}/pages?pagelevel=true")
            )
            for index, page in enumerate(pages, start=1):
                if limit_pages is not None and index > limit_pages:
                    break
                stats.pages += 1
                entry: dict[str, Any] = {
                    "id": page["id"],
                    "title": page.get("title", ""),
                    "level": page.get("level"),
                    "order": page.get("order", index),
                    "lastModified": page.get("lastModifiedDateTime"),
                }
                section_entry["pages"].append(entry)
                if inventory_only:
                    continue
                directory.mkdir(parents=True, exist_ok=True)
                stem = page_file_stem(index, page)
                target = directory / f"{stem}.html"
                if target.exists() and not force:
                    stats.skipped += 1
                    entry["file"] = target.name
                    continue
                try:
                    entry.update(export_page(client, page, directory, stem, stats))
                except GraphError as err:
                    message = f"{section_entry['path']}/{page.get('title', page['id'])}: {err}"
                    stats.errors.append(message)
                    entry["error"] = str(err)
                    log(f"  失败: {message}")

    manifest["summary"] = {
        "notebooks": stats.notebooks,
        "sections": stats.sections,
        "pages": stats.pages,
        "resources": stats.resources,
        "skipped": stats.skipped,
        "errors": stats.errors,
    }
    name = "inventory.json" if inventory_only else "manifest.json"
    (out_dir / name).write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return manifest, stats


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default="onenote-export-output", help="输出目录")
    parser.add_argument("--inventory-only", action="store_true", help="仅盘点数量，不下载内容")
    parser.add_argument("--only-section", help="只导出指定名称的分区，用于先行验证")
    parser.add_argument("--limit-pages", type=int, help="每个分区最多导出的页数")
    parser.add_argument("--force", action="store_true", help="覆盖已存在的页面文件")
    parser.add_argument("--token-env", default="GRAPH_ACCESS_TOKEN", help="保存令牌的环境变量名")
    parser.add_argument("--client-id", help="Entra 应用（客户端）ID，用于设备代码登录")
    parser.add_argument("--tenant", default="organizations", help="租户 ID 或 organizations")
    parser.add_argument("--graph-base", default=GRAPH_BASE, help="Graph 根地址")
    parser.add_argument("--authority", default=AUTHORITY, help="登录授权地址")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    token = os.environ.get(args.token_env)
    if not token:
        if not args.client_id:
            print(
                f"未找到令牌：请设置环境变量 {args.token_env}，或使用 --client-id 进行设备代码登录。",
                file=sys.stderr,
            )
            return 2
        token = device_code_token(args.client_id, args.tenant, args.authority)

    client = GraphClient(token, args.graph_base)
    try:
        _, stats = run(
            client,
            Path(args.out),
            inventory_only=args.inventory_only,
            only_section=args.only_section,
            limit_pages=args.limit_pages,
            force=args.force,
        )
    except GraphError as err:
        print(f"导出中止: {err}", file=sys.stderr)
        return 1

    print(
        f"完成：笔记本 {stats.notebooks}，分区 {stats.sections}，页面 {stats.pages}，"
        f"资源 {stats.resources}，跳过 {stats.skipped}，失败 {len(stats.errors)}"
    )
    return 1 if stats.errors else 0


if __name__ == "__main__":
    sys.exit(main())
