import { requireIdentity } from "../../../cursor/identity";
import { allowsSameOriginWrite } from "../../../src/lib/guard";
import { testWebhookAllowed } from "../../../src/lib/rate";
import { postWebhook } from "../../../src/lib/webhook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (!allowsSameOriginWrite(request)) {
    return Response.json(
      { ok: false, error: "拒绝跨站请求" },
      { status: 403, headers: { "cache-control": "private, no-store" } },
    );
  }

  if (!testWebhookAllowed(identity.sub.slice(0, 200))) {
    return Response.json(
      { ok: false, error: "点得太快了，请稍后再试" },
      { status: 429, headers: { "cache-control": "private, no-store" } },
    );
  }

  const result = await postWebhook({ action: "ping" }, 8000);
  if (result.code === "no_url") {
    return Response.json(
      { ok: false, error: "WEBHOOK_URL 未配置" },
      { status: 200, headers: { "cache-control": "private, no-store" } },
    );
  }
  if (result.code === "no_key") {
    return Response.json(
      { ok: false, error: "WEBHOOK_KEY 未配置" },
      { status: 200, headers: { "cache-control": "private, no-store" } },
    );
  }
  if (result.httpStatus == null) {
    const error =
      result.code === "timeout" ? "连接超时" : result.code === "bad_url" ? "WEBHOOK_URL 无效" : "无法连接例程";
    return Response.json(
      { ok: false, status: null, error },
      { status: 502, headers: { "cache-control": "private, no-store" } },
    );
  }
  return Response.json(
    {
      ok: result.httpStatus >= 200 && result.httpStatus < 300,
      status: result.httpStatus,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
