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
    const m = p.match(/[a-z]+|\d+(?:\.\d+)?/gi);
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
      // accessory / inspection only — lower priority unless query mentions them
      score -= 5;
    } else if (lv === row.serviceLevel) {
      score += 40;
      reasons.push(`维保等级:${row.serviceLevel}`);
    } else {
      return null;
    }
  }

  if (row.partsIncluded) {
    const pl = partsLabel(item);
    if (item.category === "TM") {
      if (!pl) {
        score -= 8;
      } else if (pl === row.partsIncluded) {
        score += 25;
        reasons.push(row.partsIncluded);
      } else {
        return null;
      }
    }
  }

  const tokens = tokenize(`${row.model} ${row.capacity}`);
  let hit = 0;
  for (const t of tokens) {
    if (hay.includes(t)) {
      hit += 1;
      score += Math.min(18, 6 + t.length);
    }
  }
  if (tokens.length && hit === 0) return null;
  if (tokens.length) {
    reasons.push(`关键词命中 ${hit}/${tokens.length}`);
  }

  if (row.capacity) {
    const cap = normalize(row.capacity);
    if (cap && hay.includes(cap)) {
      score += 20;
      reasons.push(`容量:${row.capacity}`);
    } else {
      // numeric capacity range soft match, e.g. 100 in 80-120
      const num = row.capacity.match(/(\d+(?:\.\d+)?)/);
      if (num) {
        const n = Number(num[1]);
        const ranges = [...hay.matchAll(/(\d+(?:\.\d+)?)[~～\-](\d+(?:\.\d+)?)/g)];
        for (const r of ranges) {
          const a = Number(r[1]);
          const b = Number(r[2]);
          if (n >= Math.min(a, b) && n <= Math.max(a, b)) {
            score += 18;
            reasons.push(`容量落在区间 ${r[1]}-${r[2]}`);
            break;
          }
        }
        if (hay.includes(`>=${num[1]}`) || hay.includes(`≥${num[1]}`)) {
          score += 12;
          reasons.push("容量匹配下限");
        }
      }
    }
  }

  if (item.special) {
    score -= 3;
    reasons.push(item.special);
  }

  if (score < 20) return null;
  return { item, score, reasons };
}

export function findCandidates(
  row: EquipmentRow,
  catalog: PriceItem[],
  limit = 8,
): MatchCandidate[] {
  if (row.matchedCode) {
    const exact = catalog.find((i) => i.code === row.matchedCode);
    if (exact) {
      return [{ item: exact, score: 1000, reasons: ["服务编码精确匹配"] }];
    }
  }

  const scored: MatchCandidate[] = [];
  for (const item of catalog) {
    const m = scoreMatch(row, item);
    if (m) scored.push(m);
  }
  scored.sort((a, b) => b.score - a.score || a.item.code.localeCompare(b.item.code));
  return scored.slice(0, limit);
}

export function applyBestMatch(
  row: EquipmentRow,
  catalog: PriceItem[],
): EquipmentRow {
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
