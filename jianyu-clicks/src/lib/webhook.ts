import "server-only";

const DEFAULT_WEBHOOK_URL =
  "https://api2.cursor.sh/automations/webhook/16a74178-a587-5471-9050-6d6db4ad3d17";

export type WebhookCall = {
  code: string;
  httpStatus: number | null;
};

export function webhookKeyConfigured(): boolean {
  return (process.env.WEBHOOK_KEY?.trim() ?? "") !== "";
}

function webhookEndpoint(): string {
  const configured = process.env.WEBHOOK_URL?.trim() ?? "";
  return configured !== "" ? configured : DEFAULT_WEBHOOK_URL;
}

export async function postWebhook(body: unknown, timeoutMs: number): Promise<WebhookCall> {
  const key = process.env.WEBHOOK_KEY?.trim() ?? "";
  if (key === "") return { code: "no_key", httpStatus: null };

  let target: URL;
  try {
    target = new URL(webhookEndpoint());
  } catch {
    return { code: "bad_url", httpStatus: null };
  }
  if (target.protocol !== "https:" || target.username !== "" || target.password !== "") {
    return { code: "bad_url", httpStatus: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(target, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.status >= 200 && response.status < 300) {
      return { code: `ok:${response.status}`, httpStatus: response.status };
    }
    return { code: `http_${response.status}`, httpStatus: response.status };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "AbortError" || name === "TimeoutError") {
      return { code: "timeout", httpStatus: null };
    }
    return { code: "error", httpStatus: null };
  } finally {
    clearTimeout(timer);
  }
}
