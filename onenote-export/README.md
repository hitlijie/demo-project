# OneNote 工作账户导出（Windows）

适用场景：工作或学校 Microsoft 365 账户，使用 Windows 版 OneNote。目标是完整备份（A）和迁移到其他平台（D）。

本目录提供 `export_onenote.py`，通过 Microsoft Graph OneNote API 把笔记本导出为 HTML 与资源文件。只依赖 Python 标准库，已在 Python 3.12 上测试。

## 一、完整备份（.onepkg）

这一步必须在你自己的 Windows 电脑上手工完成，脚本无法代劳。

1. 使用 Microsoft 365 中的 OneNote 桌面应用，不要使用旧版“OneNote for Windows 10”。
2. 打开笔记本，确认所有分区已同步。
3. 选择 File > Export > Export Current > Notebook > OneNote Package (*.onepkg)，点击 Export 并保存到本地。
4. 对每个笔记本重复上述操作。大笔记本可能需要 5 至 20 分钟，期间界面可能无响应。
5. 用 File > Open > Browse 重新打开 .onepkg，确认分区和页面齐全。

来源：[伊利诺伊大学帮助文档](https://answers.illinois.edu/illinois.vetmed/161140)、[密歇根大学帮助文档](https://teamdynamix.umich.edu/TDClient/30/Portal/KB/Article/5900/Microsoft-365-Export-OneNote-Notebooks)。工作账户的网页版不支持整本导出，见 [Microsoft 支持](https://support.microsoft.com/en-us/onenote/export-and-import-onenote-notebooks)。

.onepkg 只能由 Windows 版 OneNote 打开，迁移到其他平台需要下面的 HTML 导出。

## 二、前置检查

- 确认账户不在中国区云（世纪互联运营）。Graph “获取页面”接口在该云中标记为不可用，见 [Microsoft Graph 文档](https://learn.microsoft.com/en-us/graph/api/page-get?tabs=http&view=graph-rest-1.0)。
- 先运行盘点，记录笔记本、分区、页面数量作为基线（见第四节）。

## 三、注册 Entra 应用并取得令牌

1. 在 Microsoft Entra 管理中心注册一个应用，记录“应用程序（客户端）ID”和租户 ID。
2. 添加 Microsoft Graph 委派权限 `Notes.Read`。该权限是读取页面的最低权限，见上面的 Graph 文档。
3. 是否需要管理员同意取决于租户策略，本次未能核实，需要在你的租户中确认。如果被拒绝，请联系 IT 管理员，或改用第三方工具并评估其隐私风险。
4. 使用设备代码登录时，需要在应用的“身份验证”页启用“允许公共客户端流”（推测，属于 Microsoft 身份平台通用做法，未在本次核实）。

获取令牌有两种方式，二选一：

- 设备代码登录：运行脚本时传入 `--client-id`，按提示在浏览器中登录。
- 环境变量：把已有的访问令牌放入 `GRAPH_ACCESS_TOKEN`。令牌不要写入文件或命令行。

## 四、运行

在 PowerShell 中，先盘点：

```powershell
python export_onenote.py --client-id <应用ID> --tenant <租户ID> --inventory-only --out out
```

再用一个测试分区验证：

```powershell
python export_onenote.py --client-id <应用ID> --tenant <租户ID> --only-section "测试分区" --limit-pages 3 --out out
```

确认 HTML、图片和附件正常后，导出全部：

```powershell
python export_onenote.py --client-id <应用ID> --tenant <租户ID> --out out
```

输出结构：

- `out/<笔记本>/<分区组>/<分区>/NNN-<标题>-<ID>.html`：页面内容。
- `out/.../NNN-<标题>-<ID>_files/`：该页面引用的图片和附件，HTML 中的链接已改为相对路径。
- `out/manifest.json`：目录结构、页面 ID、错误列表和汇总数量。盘点模式生成 `inventory.json`。

行为说明：

- 已存在的页面文件会被跳过，可安全重跑；加 `--force` 覆盖。
- 遇到 429 或 5xx 会按 `Retry-After` 或指数退避重试，最多 5 次。
- 令牌只会发送到 Graph 与 onenote.com 域名，其他域名的链接保持原样。
- 单页失败不会中止整个导出，失败原因记录在 `manifest.json`。有失败时退出码为 1。

## 五、转换与迁移

安装 [pandoc](https://pandoc.org/) 后，可将 HTML 转为 Markdown：

```powershell
Get-ChildItem out -Recurse -Filter *.html | ForEach-Object {
  pandoc -f html -t gfm-raw_html --wrap=none $_.FullName -o ($_.FullName -replace '\.html$', '.md')
}
```

再按目标平台的导入方式导入 Markdown。第三方迁移工具（如 NotePorter、NoteMigrator）未经本次核实，使用前请评估授权范围与隐私风险。

## 六、验收

- 对比 `manifest.json` 的汇总数量与盘点基线，并检查 `errors` 是否为空。
- 抽查表格、图片、公式、附件和内部链接。
- 手写笔迹在 HTML 中可能无法完整保留（推测），请在测试分区中确认；必要时以 .onepkg 备份为准。

## 测试

```bash
python3 -m unittest
```

测试使用本地模拟的 Graph 服务，不会访问真实账户。
