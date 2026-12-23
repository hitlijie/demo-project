export function formatShanghai(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}:${pick("second")}`;
}

export function webhookLabel(status: string): { text: string; tone: "ok" | "warn" | "bad" | "muted" } {
  if (status.startsWith("ok:")) {
    return { text: `已送达 ${status.slice(3)}`, tone: "ok" };
  }
  if (status === "no_url") return { text: "未配置地址", tone: "warn" };
  if (status === "no_key") return { text: "未配置密钥", tone: "warn" };
  if (status === "timeout") return { text: "超时", tone: "warn" };
  if (status === "pending") return { text: "发送中", tone: "muted" };
  if (status.startsWith("http_")) return { text: `HTTP ${status.slice(5)}`, tone: "bad" };
  if (status === "bad_url") return { text: "地址无效", tone: "bad" };
  return { text: "失败", tone: "bad" };
}

export function displayText(value: string | null): string {
  if (value == null || value.trim() === "") return "—";
  return value;
}
