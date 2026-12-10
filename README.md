# CY26 维谛维保报价助手

基于《CY26 维谛技术 UPS / TM 维保服务产品价目表 V1》目录价，支持录入设备明细、自动匹配服务编码，并导出维保报价 Excel。

## 功能

- 内置 UPS + TM 共约 1945 条 CY26 目录价（生效日 2026-02-13）
- 手动录入或 Excel 导入设备明细
- 按品类、型号、容量、维保等级、备件策略自动匹配
- 支持候选条目人工确认
- 支持折扣，导出报价单 / 完整目录价

## 本地运行

```bash
npm install
npm run dev
```

## 重新解析价目 PDF

```bash
pip install pymupdf
python scripts/parse_pricebooks.py \
  --ups /path/to/UPS.pdf \
  --tm /path/to/TM.pdf \
  --out public/data/pricebook.json
```

## 设备导入模板字段

`品类`、`设备型号`、`容量规格`、`数量`、`维保等级`、`备件策略`
