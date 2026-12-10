#!/usr/bin/env python3
"""Parse CY26 Vertiv UPS/TM PM PDF price books into JSON/CSV."""

from __future__ import annotations

import argparse
import csv
import json
import re
from pathlib import Path

import pymupdf

LEVELS = ["卓越维保", "精益维保", "经典维保", "简约维保"]


def extract_items(path: Path, category: str, y_bin: int = 8) -> list[dict]:
    doc = pymupdf.open(path)
    items: list[dict] = []
    for page_index, page in enumerate(doc):
        d = page.get_text("dict")
        spans = []
        for b in d["blocks"]:
            if b.get("type") != 0:
                continue
            for line in b.get("lines", []):
                for s in line.get("spans", []):
                    t = s["text"].strip()
                    if not t:
                        continue
                    if (
                        t.startswith("CY26")
                        or t.startswith("Sorted")
                        or t.startswith("Effective")
                        or t.startswith("--")
                        or t in ("服务编码", "服务描述", "单位", "目录价")
                    ):
                        continue
                    x0, y0, x1, y1 = s["bbox"]
                    spans.append({"t": t, "x0": x0, "ym": (y0 + y1) / 2})

        codes = [
            s for s in spans if re.match(r"^880[\w]+$", s["t"]) and s["x0"] < 120
        ]
        others = [
            s
            for s in spans
            if not (re.match(r"^880[\w]+$", s["t"]) and s["x0"] < 120)
        ]
        codes.sort(key=lambda s: s["ym"])
        records = [
            {
                "code": c["t"],
                "ym": c["ym"],
                "desc": [],
                "unit": None,
                "price_raw": None,
                "page": page_index + 1,
            }
            for c in codes
        ]

        def find_record(ym: float) -> int | None:
            best = None
            best_score = 1e9
            for i, r in enumerate(records):
                dy = ym - r["ym"]
                if dy < -12 or dy > 32:
                    continue
                score = abs(dy)
                if score < best_score:
                    best_score = score
                    best = i
            return best

        for s in others:
            idx = find_record(s["ym"])
            if idx is None:
                continue
            t, x = s["t"], s["x0"]
            if t in ("ANN", "EA") and x > 400:
                records[idx]["unit"] = t
            elif x > 470 and (re.match(r"^[0-9,\s\.]+$", t) or "非标" in t):
                records[idx]["price_raw"] = t
            else:
                records[idx]["desc"].append((s["x0"], s["ym"], t))

        for r in records:
            r["desc"].sort(key=lambda p: (round(p[1] / y_bin) * y_bin, p[0]))
            desc = "".join(p[2] for p in r["desc"])
            desc = re.sub(r"\s+", " ", desc).strip()
            price = None
            special = None
            if r["price_raw"]:
                if "非标" in r["price_raw"]:
                    special = "非标下单"
                else:
                    pr = re.sub(r"[,\s]", "", r["price_raw"])
                    if re.match(r"^\d+(\.\d+)?$", pr):
                        price = float(pr)
            items.append(
                {
                    "code": r["code"],
                    "description": desc,
                    "unit": r["unit"],
                    "listPrice": price,
                    "category": category,
                    "special": special,
                    "page": r["page"],
                }
            )
    return items


def enrich(it: dict) -> dict:
    d = it["description"]
    level = None
    for lv in LEVELS:
        if lv in d:
            level = lv.replace("维保", "")
            break
    parts_included = None
    if "不包备件" in d:
        parts_included = False
    elif "包备件" in d or "含备件" in d:
        parts_included = True
    fam = d
    for lv in LEVELS:
        fam = fam.replace(lv, "")
    fam = fam.replace("不包备件", "").replace("包备件", "").replace("含备件", "")
    fam = re.sub(r"[，,].*$", "", fam).strip("-－ _")
    it["serviceLevel"] = level
    it["partsIncluded"] = parts_included
    it["productKey"] = fam
    return it


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ups", required=True, type=Path)
    parser.add_argument("--tm", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()

    ups = [enrich(r) for r in extract_items(args.ups, "UPS")]
    tm = [enrich(r) for r in extract_items(args.tm, "TM")]
    data = {
        "meta": {
            "title": "CY26 VERTIV UPS/TM PM Price Book",
            "effective": "2026-02-13",
            "currency": "CNY",
            "sources": [
                "CY26 维谛技术UPS维保服务产品价目表V1.pdf",
                "CY26 维谛技术TM维保服务产品价目表V1.pdf",
            ],
        },
        "items": ups + tm,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    csv_path = args.out.with_suffix(".csv")
    with csv_path.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "category",
                "code",
                "description",
                "unit",
                "listPrice",
                "serviceLevel",
                "partsIncluded",
                "productKey",
                "special",
            ],
        )
        writer.writeheader()
        for r in ups + tm:
            writer.writerow({k: r.get(k) for k in writer.fieldnames})
    print(f"Wrote {len(ups)+len(tm)} items -> {args.out} / {csv_path}")


if __name__ == "__main__":
    main()
