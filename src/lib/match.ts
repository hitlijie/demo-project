import type {
  EquipmentRow,
  MatchCandidate,
  PriceItem,
  ServiceLevel,
} from "../types";

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[－—–]/g, "-")
    .replace(/\s+/g, "")
    .replace(/[()（）\[\]【】]/g, "")
    .replace(/台年|单位:?/g, "");
}

function tokenize(text: string): string[] {
  const n = normalize(text);
  const parts = n.split(/[^a-z0-9\u4e00-\u9fff.+~>=<]+/i).filter(Boolean);
  const extras: string[] = [];
  for (const p of parts) {
    const m = p.match(/[a-z]+|\d+(?:\.\d+)?|[a-z]+\d+/gi);
    if (m && m.length > 1) extras.push(...m.map((x) => x.toLowerCase()));
  }
  return [...new Set([...parts, ...extras])].filter((t) => t.length >= 2);
}

function levelOf(item: PriceItem): string {
  return (item.serviceLevel || "").replace("维保", "");
}

function partsLabel(item: PriceItem): string {
  if (item.partsIncluded === true) return "包备件";
  if (item.partsIncluded === false) return "不包备件";
  return "";
}

function extractNumber(text: string): number | null {
  const m = String(text).match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function hasStandaloneToken(hay: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![0-9.a-z])${escaped}(?![0-9.a-z])`, "i").test(hay);
}

function capacityFits(hay: string, capacityRaw: string): {
  hit: boolean;
  exact: boolean;
  soft: boolean;
} {
  const capNorm = normalize(capacityRaw);
  if (!capNorm) return { hit: false, exact: false, soft: false };
  // Avoid "500" matching inside "5000"
  if (hasStandaloneToken(hay, capNorm)) {
    return { hit: true, exact: true, soft: false };
  }

  const n = extractNumber(capacityRaw);
  if (n == null) return { hit: false, exact: false, soft: false };

  const ranges = [...hay.matchAll(/(\d+(?:\.\d+)?)[~～\-](\d+(?:\.\d+)?)/g)];
  for (const r of ranges) {
    const a = Number(r[1]);
    const b = Number(r[2]);
    if (n >= Math.min(a, b) && n <= Math.max(a, b)) {
      return { hit: true, exact: false, soft: true };
    }
  }

  // Compact ranges like NXL400-599
  const compact = [...hay.matchAll(/([a-z]*)(\d+(?:\.\d+)?)[~～\-](\d+(?:\.\d+)?)/gi)];
  for (const r of compact) {
    const a = Number(r[2]);
    const b = Number(r[3]);
    if (n >= Math.min(a, b) && n <= Math.max(a, b)) {
      return { hit: true, exact: false, soft: true };
    }
  }

  const ge = [...hay.matchAll(/(?:>=|≥)(\d+(?:\.\d+)?)/g)];
  for (const m of ge) {
    if (n >= Number(m[1])) return { hit: true, exact: false, soft: true };
  }

  const bare = new RegExp(`(?<![0-9.])${n}(?![0-9.])`);
  if (bare.test(hay)) return { hit: true, exact: true, soft: false };

  return { hit: false, exact: false, soft: false };
}

export function scoreMatch(
  row: EquipmentRow,
  item: PriceItem,
): MatchCandidate | null {
  if (row.category && item.category !== row.category) return null;

  const reasons: string[] = [];
  let score = 0;

  const query = normalize(`${row.model} ${row.capacity}`);
  const hay = normalize(`${item.description} ${item.productKey}`);
  if (!query) return null;

  if (row.matchedCode && row.matchedCode === item.code) {
    return {
      item,
      score: 1000,
      reasons: ["服务编码精确匹配"],
    };
  }

  if (row.serviceLevel) {
    const lv = levelOf(item);
    if (!lv) {
      score -= 12;
    } else if (lv === row.serviceLevel) {
      score += 45;
      reasons.push(`维保等级:${row.serviceLevel}`);
    } else {
      return null;
    }
  }

  if (row.partsIncluded) {
    const pl = partsLabel(item);
    if (item.category === "TM") {
      if (!pl) {
        score -= 10;
      } else if (pl === row.partsIncluded) {
        score += 30;
        reasons.push(row.partsIncluded);
      } else {
        return null;
      }
    }
  }

  const modelTokens = tokenize(row.model);
  if (!modelTokens.length) return null;

  let hit = 0;
  for (const t of modelTokens) {
    // require token boundary-ish match to avoid nxl -> nxlmss over-matching without credit distinction
    if (hay.includes(t)) {
      hit += 1;
      score += Math.min(22, 8 + t.length);
    }
  }
  if (hit === 0) return null;
  reasons.push(`型号关键词 ${hit}/${modelTokens.length}`);

  // Prefer cleaner family names: penalize extra family words not in query
  const productTokens = tokenize(item.productKey).filter(
    (t) => !/^\d+$/.test(t) && !["ups", "cooling", "pdu"].includes(t),
  );
  const unused = productTokens.filter(
    (t) => !modelTokens.some((m) => t.includes(m) || m.includes(t)),
  );
  if (unused.length) {
    score -= Math.min(24, unused.length * 6);
  }

  if (row.capacity) {
    const fit = capacityFits(hay, row.capacity);
    if (fit.exact) {
      score += 35;
      reasons.push(`容量精确:${row.capacity}`);
    } else if (fit.soft) {
      score += 28;
      reasons.push(`容量落在型号区间`);
    } else {
      // capacity provided but not reflected in item — heavy penalty
      score -= 40;
      reasons.push("容量未匹配");
    }
  }

  if (item.special) {
    score -= 3;
    reasons.push(item.special);
  }

  // Prefer main maintenance SKUs over accessory/inspection if model looks like equipment
  if (/巡检|耗材|报告|服务费|人工费/.test(item.description)) {
    score -= 15;
  }

  if (score < 25) return null;
  return { item, score, reasons };
}

export function findCandidates(
  row: EquipmentRow,
  catalog: PriceItem[],
  limit = 8,
  options?: { exactCodeOnly?: boolean },
): MatchCandidate[] {
  if (options?.exactCodeOnly && row.matchedCode) {
    const exact = catalog.find((i) => i.code === row.matchedCode);
    if (exact) {
      return [{ item: exact, score: 1000, reasons: ["服务编码精确匹配"] }];
    }
  }

  // Rematch should ignore a previously selected code so grade/parts changes re-score.
  const searchRow = { ...row, matchedCode: "" };
  const scored: MatchCandidate[] = [];
  for (const item of catalog) {
    const m = scoreMatch(searchRow, item);
    if (m) scored.push(m);
  }
  scored.sort(
    (a, b) => b.score - a.score || a.item.code.localeCompare(b.item.code),
  );
  return scored.slice(0, limit);
}

export function applyBestMatch(
  row: EquipmentRow,
  catalog: PriceItem[],
  options?: { exactCodeOnly?: boolean },
): EquipmentRow {
  if (options?.exactCodeOnly && row.matchedCode) {
    const exact = catalog.find((i) => i.code === row.matchedCode);
    if (exact) {
      return {
        ...row,
        matchedCode: exact.code,
        matchedDescription: exact.description,
        unit: exact.unit || "",
        unitPrice: exact.listPrice,
        special: exact.special || "",
        matchStatus: exact.special ? "非标" : "已匹配",
        note: "服务编码精确匹配",
        category: exact.category,
      };
    }
  }

  const cands = findCandidates(row, catalog, 5);
  if (!cands.length) {
    return {
      ...row,
      matchedCode: "",
      matchedDescription: "",
      unit: "",
      unitPrice: null,
      special: "",
      matchStatus: "未匹配",
      note: row.model ? "未找到足够相近的目录价条目" : row.note,
    };
  }
  const top = cands[0];
  const ambiguous =
    cands.length > 1 && cands[1].score >= top.score - 8 && top.score < 900;
  return {
    ...row,
    matchedCode: top.item.code,
    matchedDescription: top.item.description,
    unit: top.item.unit || "",
    unitPrice: top.item.listPrice,
    special: top.item.special || "",
    matchStatus: top.item.special
      ? "非标"
      : ambiguous
        ? "多候选"
        : "已匹配",
    note: ambiguous
      ? `候选 ${cands.length} 条，已取最高分；请人工确认`
      : top.reasons.join("；"),
  };
}

export function createEmptyRow(): EquipmentRow {
  return {
    id: crypto.randomUUID(),
    category: "",
    model: "",
    capacity: "",
    quantity: 1,
    serviceLevel: "经典",
    partsIncluded: "",
    matchedCode: "",
    matchedDescription: "",
    unit: "",
    unitPrice: null,
    special: "",
    matchStatus: "未匹配",
    note: "",
  };
}

export function lineAmount(row: EquipmentRow, discountPct: number): number {
  if (row.unitPrice == null) return 0;
  const factor = Math.max(0, 1 - discountPct / 100);
  return round2(row.unitPrice * row.quantity * factor);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export const SERVICE_LEVELS: ServiceLevel[] = ["简约", "经典", "精益", "卓越"];
