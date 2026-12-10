export type Category = "UPS" | "TM" | "";

export type ServiceLevel = "简约" | "经典" | "精益" | "卓越" | "";

export interface PriceItem {
  code: string;
  description: string;
  unit: string | null;
  listPrice: number | null;
  category: "UPS" | "TM";
  special: string | null;
  page?: number;
  serviceLevel: ServiceLevel | string | null;
  partsIncluded: boolean | null;
  productKey: string;
}

export interface PriceBook {
  meta: {
    title: string;
    effective: string;
    currency: string;
    sources: string[];
  };
  items: PriceItem[];
}

export interface EquipmentRow {
  id: string;
  category: Category;
  model: string;
  capacity: string;
  quantity: number;
  serviceLevel: ServiceLevel;
  partsIncluded: "" | "包备件" | "不包备件";
  matchedCode: string;
  matchedDescription: string;
  unit: string;
  unitPrice: number | null;
  special: string;
  matchStatus: "未匹配" | "已匹配" | "多候选" | "非标";
  note: string;
}

export interface MatchCandidate {
  item: PriceItem;
  score: number;
  reasons: string[];
}
