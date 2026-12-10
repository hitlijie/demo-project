import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import type { EquipmentRow, PriceItem } from "../types";
import { createEmptyRow, lineAmount } from "./match";

export function exportQuote(
  rows: EquipmentRow[],
  discountPct: number,
  projectName: string,
) {
  const stamped = new Date().toISOString().slice(0, 10);
  const data = rows.map((r, i) => {
    const amount = lineAmount(r, discountPct);
    return {
      序号: i + 1,
      品类: r.category,
      设备型号: r.model,
      容量规格: r.capacity,
      数量: r.quantity,
      维保等级: r.serviceLevel,
      备件策略: r.partsIncluded,
      服务编码: r.matchedCode,
      服务描述: r.matchedDescription,
      单位: r.unit,
      目录单价: r.unitPrice ?? "",
      折扣百分比: discountPct,
      折后单价:
        r.unitPrice == null
          ? ""
          : Math.round(r.unitPrice * (1 - discountPct / 100) * 100) / 100,
      行合计: amount || "",
      匹配状态: r.matchStatus,
      备注: r.note || r.special,
    };
  });
  const total = rows.reduce((s, r) => s + lineAmount(r, discountPct), 0);
  data.push({
    序号: "",
    品类: "",
    设备型号: "",
    容量规格: "",
    数量: "",
    维保等级: "",
    备件策略: "",
    服务编码: "",
    服务描述: "合计",
    单位: "",
    目录单价: "",
    折扣百分比: discountPct,
    折后单价: "",
    行合计: total,
    匹配状态: "",
    备注: projectName || "",
  } as never);

  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "维保报价");
  const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  saveAs(
    new Blob([buf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${projectName || "维保报价"}_${stamped}.xlsx`,
  );
}

export function exportCatalog(items: PriceItem[]) {
  const rows = items.map((i) => ({
    品类: i.category,
    服务编码: i.code,
    服务描述: i.description,
    单位: i.unit,
    目录价: i.listPrice ?? i.special ?? "",
    维保等级: i.serviceLevel,
    备件: i.partsIncluded == null ? "" : i.partsIncluded ? "包备件" : "不包备件",
    产品键: i.productKey,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "目录价");
  const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  saveAs(
    new Blob([buf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    "CY26_维谛_UPS_TM_维保目录价.xlsx",
  );
}

export function parseEquipmentExcel(file: ArrayBuffer): EquipmentRow[] {
  const wb = XLSX.read(file, { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
  });
  return json.map((raw) => {
    const row = createEmptyRow();
    const get = (...keys: string[]) => {
      for (const k of keys) {
        if (raw[k] != null && String(raw[k]).trim() !== "") return String(raw[k]).trim();
      }
      return "";
    };
    row.category = (get("品类", "category", "Category") || "").toUpperCase() as
      | "UPS"
      | "TM"
      | "";
    if (row.category !== "UPS" && row.category !== "TM") row.category = "";
    row.model = get("设备型号", "型号", "model", "Model");
    row.capacity = get("容量规格", "容量", "capacity", "Capacity");
    row.quantity = Number(get("数量", "qty", "quantity") || 1) || 1;
    const level = get("维保等级", "serviceLevel", "等级");
    if (["简约", "经典", "精益", "卓越"].includes(level)) {
      row.serviceLevel = level as EquipmentRow["serviceLevel"];
    }
    const parts = get("备件策略", "备件", "partsIncluded");
    if (parts.includes("不包")) row.partsIncluded = "不包备件";
    else if (parts.includes("包")) row.partsIncluded = "包备件";
    row.matchedCode = get("服务编码", "code");
    return row;
  });
}

export function downloadTemplate() {
  const ws = XLSX.utils.json_to_sheet([
    {
      品类: "UPS",
      设备型号: "NXL",
      容量规格: "500",
      数量: 2,
      维保等级: "经典",
      备件策略: "",
    },
    {
      品类: "TM",
      设备型号: "Challenger 3000",
      容量规格: "",
      数量: 1,
      维保等级: "精益",
      备件策略: "包备件",
    },
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "设备明细");
  const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  saveAs(
    new Blob([buf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    "设备明细导入模板.xlsx",
  );
}
