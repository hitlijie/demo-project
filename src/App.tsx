import { useEffect, useMemo, useState } from "react";
import type { EquipmentRow, PriceBook, PriceItem } from "./types";
import {
  SERVICE_LEVELS,
  applyBestMatch,
  createEmptyRow,
  findCandidates,
  lineAmount,
  round2,
} from "./lib/match";
import {
  downloadTemplate,
  exportCatalog,
  exportQuote,
  parseEquipmentExcel,
} from "./lib/excel";
import "./App.css";

type Tab = "quote" | "catalog";

export default function App() {
  const [book, setBook] = useState<PriceBook | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("quote");
  const [projectName, setProjectName] = useState("维保报价单");
  const [discountPct, setDiscountPct] = useState(0);
  const [rows, setRows] = useState<EquipmentRow[]>([createEmptyRow()]);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogCategory, setCatalogCategory] = useState<"ALL" | "UPS" | "TM">(
    "ALL",
  );
  const [activeCandidates, setActiveCandidates] = useState<{
    rowId: string;
    list: ReturnType<typeof findCandidates>;
  } | null>(null);

  useEffect(() => {
    fetch("/data/pricebook.json")
      .then((r) => {
        if (!r.ok) throw new Error(`加载目录价失败: ${r.status}`);
        return r.json();
      })
      .then((data: PriceBook) => setBook(data))
      .catch((e: Error) => setError(e.message));
  }, []);

  const catalog = book?.items ?? [];

  const stats = useMemo(() => {
    const ups = catalog.filter((i) => i.category === "UPS").length;
    const tm = catalog.filter((i) => i.category === "TM").length;
    return { ups, tm, total: catalog.length };
  }, [catalog]);

  const totals = useMemo(() => {
    const list = rows.reduce(
      (s, r) => s + (r.unitPrice == null ? 0 : r.unitPrice * r.quantity),
      0,
    );
    const net = rows.reduce((s, r) => s + lineAmount(r, discountPct), 0);
    const matched = rows.filter((r) => r.matchStatus !== "未匹配").length;
    return { list: round2(list), net: round2(net), matched };
  }, [rows, discountPct]);

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return catalog
      .filter((i) =>
        catalogCategory === "ALL" ? true : i.category === catalogCategory,
      )
      .filter((i) => {
        if (!q) return true;
        return (
          i.code.toLowerCase().includes(q) ||
          i.description.toLowerCase().includes(q) ||
          i.productKey.toLowerCase().includes(q)
        );
      })
      .slice(0, 200);
  }, [catalog, catalogQuery, catalogCategory]);

  function updateRow(
    id: string,
    patch: Partial<EquipmentRow>,
    rematch = false,
  ) {
    if (!book) {
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
      return;
    }
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        return rematch ? applyBestMatch(next, book.items) : next;
      }),
    );
  }

  function rematchRow(id: string) {
    if (!book) return;
    setRows((prev) =>
      prev.map((r) => (r.id === id ? applyBestMatch(r, book.items) : r)),
    );
  }

  function rematchAll() {
    if (!book) return;
    setRows((prev) => prev.map((r) => applyBestMatch(r, book.items)));
    setActiveCandidates(null);
  }

  function addRow() {
    setRows((prev) => [...prev, createEmptyRow()]);
  }

  function removeRow(id: string) {
    setRows((prev) =>
      prev.length === 1 ? [createEmptyRow()] : prev.filter((r) => r.id !== id),
    );
    if (activeCandidates?.rowId === id) setActiveCandidates(null);
  }

  async function onImportFile(file: File) {
    if (!book) return;
    const buf = await file.arrayBuffer();
    const imported = parseEquipmentExcel(buf);
    if (!imported.length) {
      setError("导入文件没有可读行，请使用模板格式");
      return;
    }
    setError("");
    setRows(
      imported.map((r) =>
        applyBestMatch(r, book.items, { exactCodeOnly: Boolean(r.matchedCode) }),
      ),
    );
  }

  function showCandidates(row: EquipmentRow) {
    if (!book) return;
    const list = findCandidates(row, book.items, 10);
    setActiveCandidates({ rowId: row.id, list });
  }

  function pickCandidate(rowId: string, item: PriceItem) {
    setRows((prev) =>
      prev.map((r) =>
        r.id === rowId
          ? {
              ...r,
              matchedCode: item.code,
              matchedDescription: item.description,
              unit: item.unit || "",
              unitPrice: item.listPrice,
              special: item.special || "",
              matchStatus: item.special ? "非标" : "已匹配",
              note: "人工选定目录条目",
              category: item.category,
              serviceLevel: (item.serviceLevel as EquipmentRow["serviceLevel"]) || r.serviceLevel,
              partsIncluded:
                item.partsIncluded === true
                  ? "包备件"
                  : item.partsIncluded === false
                    ? "不包备件"
                    : r.partsIncluded,
            }
          : r,
      ),
    );
    setActiveCandidates(null);
  }

  if (error && !book) {
    return (
      <div className="shell">
        <div className="banner error">{error}</div>
      </div>
    );
  }

  if (!book) {
    return (
      <div className="shell">
        <div className="loading">正在加载 CY26 目录价…</div>
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="hero">
        <div className="hero-bg" aria-hidden />
        <div className="hero-inner">
          <p className="brand">VERTIV · CY26</p>
          <h1>维保服务报价助手</h1>
          <p className="lead">
            基于 UPS / TM 官方目录价，录入设备明细后自动匹配服务编码并导出报价。
          </p>
          <div className="hero-meta">
            <span>生效日 {book.meta.effective}</span>
            <span>UPS {stats.ups} 条</span>
            <span>TM {stats.tm} 条</span>
            <span>合计 {stats.total} 条</span>
          </div>
        </div>
      </header>

      <nav className="tabs">
        <button
          className={tab === "quote" ? "active" : ""}
          onClick={() => setTab("quote")}
        >
          设备报价
        </button>
        <button
          className={tab === "catalog" ? "active" : ""}
          onClick={() => setTab("catalog")}
        >
          目录价检索
        </button>
      </nav>

      {error ? <div className="banner error">{error}</div> : null}

      {tab === "quote" ? (
        <section className="panel">
          <div className="toolbar">
            <label className="field grow">
              <span>项目名称</span>
              <input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
              />
            </label>
            <label className="field">
              <span>折扣 %</span>
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={discountPct}
                onChange={(e) => setDiscountPct(Number(e.target.value) || 0)}
              />
            </label>
            <div className="actions">
              <button type="button" onClick={downloadTemplate}>
                下载导入模板
              </button>
              <label className="file-btn">
                导入设备明细
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onImportFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
              <button type="button" className="primary" onClick={rematchAll}>
                全部自动匹配
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => exportQuote(rows, discountPct, projectName)}
              >
                导出报价 Excel
              </button>
            </div>
          </div>

          <div className="summary">
            <div>
              <strong>{rows.length}</strong>
              <span>设备行</span>
            </div>
            <div>
              <strong>{totals.matched}</strong>
              <span>已匹配</span>
            </div>
            <div>
              <strong>{totals.list.toLocaleString("zh-CN")}</strong>
              <span>目录价合计</span>
            </div>
            <div>
              <strong>{totals.net.toLocaleString("zh-CN")}</strong>
              <span>折后合计</span>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>品类</th>
                  <th>设备型号</th>
                  <th>容量/规格</th>
                  <th>数量</th>
                  <th>维保等级</th>
                  <th>备件</th>
                  <th>匹配结果</th>
                  <th>目录单价</th>
                  <th>行合计</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <select
                        value={row.category}
                        onChange={(e) =>
                          updateRow(
                            row.id,
                            {
                              category: e.target
                                .value as EquipmentRow["category"],
                            },
                            true,
                          )
                        }
                      >
                        <option value="">自动</option>
                        <option value="UPS">UPS</option>
                        <option value="TM">TM</option>
                      </select>
                    </td>
                    <td>
                      <input
                        value={row.model}
                        placeholder="如 NXL / Challenger 3000"
                        onChange={(e) =>
                          updateRow(row.id, { model: e.target.value })
                        }
                        onBlur={() => rematchRow(row.id)}
                      />
                    </td>
                    <td>
                      <input
                        value={row.capacity}
                        placeholder="如 500 / 20-35"
                        onChange={(e) =>
                          updateRow(row.id, { capacity: e.target.value })
                        }
                        onBlur={() => rematchRow(row.id)}
                      />
                    </td>
                    <td>
                      <input
                        className="qty"
                        type="number"
                        min={1}
                        value={row.quantity}
                        onChange={(e) =>
                          updateRow(row.id, {
                            quantity: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                      />
                    </td>
                    <td>
                      <select
                        value={row.serviceLevel}
                        onChange={(e) =>
                          updateRow(
                            row.id,
                            {
                              serviceLevel: e.target
                                .value as EquipmentRow["serviceLevel"],
                            },
                            true,
                          )
                        }
                      >
                        {SERVICE_LEVELS.map((lv) => (
                          <option key={lv} value={lv}>
                            {lv}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        value={row.partsIncluded}
                        onChange={(e) =>
                          updateRow(
                            row.id,
                            {
                              partsIncluded: e.target
                                .value as EquipmentRow["partsIncluded"],
                            },
                            true,
                          )
                        }
                      >
                        <option value="">不限</option>
                        <option value="包备件">包备件</option>
                        <option value="不包备件">不包备件</option>
                      </select>
                    </td>
                    <td className="match-cell">
                      <div className={`status s-${row.matchStatus}`}>
                        {row.matchStatus}
                      </div>
                      <div className="code">{row.matchedCode || "—"}</div>
                      <div className="desc" title={row.matchedDescription}>
                        {row.matchedDescription || "填写型号后自动匹配"}
                      </div>
                      {row.note ? <div className="note">{row.note}</div> : null}
                    </td>
                    <td className="num">
                      {row.unitPrice == null
                        ? row.special || "—"
                        : row.unitPrice.toLocaleString("zh-CN")}
                    </td>
                    <td className="num">
                      {lineAmount(row, discountPct).toLocaleString("zh-CN")}
                    </td>
                    <td className="row-actions">
                      <button type="button" onClick={() => rematchRow(row.id)}>
                        匹配
                      </button>
                      <button type="button" onClick={() => showCandidates(row)}>
                        候选
                      </button>
                      <button type="button" onClick={() => removeRow(row.id)}>
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="footer-actions">
            <button type="button" onClick={addRow}>
              + 添加设备行
            </button>
          </div>

          {activeCandidates ? (
            <div className="candidates">
              <div className="candidates-head">
                <h2>候选目录条目</h2>
                <button type="button" onClick={() => setActiveCandidates(null)}>
                  关闭
                </button>
              </div>
              {activeCandidates.list.length === 0 ? (
                <p>没有找到候选，请补充型号关键词或直接在目录价中检索服务编码。</p>
              ) : (
                <ul>
                  {activeCandidates.list.map((c) => (
                    <li key={c.item.code}>
                      <div>
                        <strong>{c.item.code}</strong>
                        <span className="score">分值 {c.score}</span>
                        <div>{c.item.description}</div>
                        <div className="note">
                          {c.item.listPrice?.toLocaleString("zh-CN") ??
                            c.item.special}{" "}
                          · {c.reasons.join("；")}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="primary"
                        onClick={() =>
                          pickCandidate(activeCandidates.rowId, c.item)
                        }
                      >
                        选用
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </section>
      ) : (
        <section className="panel">
          <div className="toolbar">
            <label className="field grow">
              <span>检索服务编码 / 描述</span>
              <input
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="例如 NXL、Challenger、88021486"
              />
            </label>
            <label className="field">
              <span>品类</span>
              <select
                value={catalogCategory}
                onChange={(e) =>
                  setCatalogCategory(e.target.value as typeof catalogCategory)
                }
              >
                <option value="ALL">全部</option>
                <option value="UPS">UPS</option>
                <option value="TM">TM</option>
              </select>
            </label>
            <div className="actions">
              <button type="button" onClick={() => exportCatalog(catalog)}>
                导出完整目录价
              </button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>品类</th>
                  <th>服务编码</th>
                  <th>服务描述</th>
                  <th>单位</th>
                  <th>目录价</th>
                  <th>等级</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredCatalog.map((item) => (
                  <tr key={item.code}>
                    <td>{item.category}</td>
                    <td className="code">{item.code}</td>
                    <td>{item.description}</td>
                    <td>{item.unit}</td>
                    <td className="num">
                      {item.listPrice?.toLocaleString("zh-CN") ??
                        item.special ??
                        "—"}
                    </td>
                    <td>{item.serviceLevel || "—"}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => {
                          const row = createEmptyRow();
                          row.category = item.category;
                          row.model = item.productKey || item.description;
                          row.serviceLevel =
                            (item.serviceLevel as EquipmentRow["serviceLevel"]) ||
                            "经典";
                          row.partsIncluded =
                            item.partsIncluded === true
                              ? "包备件"
                              : item.partsIncluded === false
                                ? "不包备件"
                                : "";
                          row.matchedCode = item.code;
                          row.matchedDescription = item.description;
                          row.unit = item.unit || "";
                          row.unitPrice = item.listPrice;
                          row.special = item.special || "";
                          row.matchStatus = item.special ? "非标" : "已匹配";
                          row.note = "从目录价选用";
                          setRows((prev) => [...prev, row]);
                          setTab("quote");
                        }}
                      >
                        加入报价
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            为保持界面流畅，检索结果最多显示 200 条。导出可获得完整{" "}
            {stats.total} 条目录价。
          </p>
        </section>
      )}

      <footer className="foot">
        数据来源：{book.meta.sources.join("；")}。价格单位：
        {book.meta.currency}。本工具用于目录价测算，最终以商务审批为准。
      </footer>
    </div>
  );
}
