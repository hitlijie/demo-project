import { requireIdentity } from "../../cursor/identity";
import { recordClick } from "../../src/lib/clicks";
import { validateDestination } from "../../src/lib/destination";
import { cleanText } from "../../src/lib/fields";
import { allowsClickNavigation } from "../../src/lib/guard";
import { clickRecordingAllowed } from "../../src/lib/rate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (!allowsClickNavigation(request)) {
    return Response.json(
      { error: "请从链接打开，不能用图片或脚本触发" },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }

  const params = new URL(request.url).searchParams;
  const destination = validateDestination(params.get("to"));
  if (!destination.ok) {
    return Response.json(
      { error: destination.error },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const viewerSub = identity.sub.slice(0, 200);
  try {
    if (!(await clickRecordingAllowed(viewerSub, identity.stage))) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: destination.href,
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        },
      });
    }
    await recordClick(viewerSub, identity.stage, {
      itemId: cleanText(params.get("id"), 64),
      title: cleanText(params.get("title"), 300),
      url: destination.href,
      buyer: cleanText(params.get("buyer"), 200),
      area: cleanText(params.get("area"), 80),
      type: cleanText(params.get("type"), 80),
      amount: cleanText(params.get("amount"), 80),
    });
  } catch (error) {
    console.error("recordClick failed", error instanceof Error ? error.name : "error");
    return Response.json(
      { error: "点击没有记下来，这次没有跳转" },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: destination.href,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
