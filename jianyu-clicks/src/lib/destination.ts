const ALLOWED_HOSTS = new Set(["jianyu360.cn", "www.jianyu360.cn"]);

export type DestinationResult =
  | { ok: true; href: string }
  | { ok: false; error: string };

export function validateDestination(raw: string | null): DestinationResult {
  if (raw == null || raw.trim() === "") {
    return { ok: false, error: "缺少目标地址 to" };
  }
  const input = raw.trim();
  if (input.length > 2048) {
    return { ok: false, error: "目标地址过长" };
  }
  if (/[\u0000-\u001f\u007f\\]/.test(input)) {
    return { ok: false, error: "目标地址包含非法字符" };
  }
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { ok: false, error: "目标地址不是合法的 URL" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "仅允许 https 链接" };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, error: "目标地址不能包含账号信息" };
  }
  if (parsed.port !== "") {
    return { ok: false, error: "仅允许默认 443 端口" };
  }
  if (!ALLOWED_HOSTS.has(parsed.hostname)) {
    return {
      ok: false,
      error: "仅允许跳转到剑鱼标讯（jianyu360.cn 或 www.jianyu360.cn）",
    };
  }
  if (parsed.href.length > 2048 || /[\r\n]/.test(parsed.href)) {
    return { ok: false, error: "目标地址无效" };
  }
  return { ok: true, href: parsed.href };
}

export function safeJianyuHref(value: string): string | null {
  const result = validateDestination(value);
  return result.ok ? result.href : null;
}
