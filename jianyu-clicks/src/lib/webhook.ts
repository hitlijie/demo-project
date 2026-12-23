import "server-only";

export type WebhookCall = {
  code: string;
  httpStatus: number | null;
};

export function webhookKeyConfigured(): boolean {
  return (process.env.WEBHOOK_KEY?.trim() ?? "") !== "";
}

export function webhookUrlConfigured(): boolean {
  return (process.env.WEBHOOK_URL?.trim() ?? "") !== "";
}

function webhookEndpoint(): string | null {
  const configured = process.env.WEBHOOK_URL?.trim() ?? "";
  return configured !== "" ? configured : null;
}

export async function postWebhook(body: unknown, timeoutMs: number): Promise<WebhookCall> {
  const endpoint = webhookEndpoint();
  if (endpoint == null) return { code: "no_url", httpStatus: null };

  let target: URL;
  try {
    target = new URL(endpoint);
  } catch {
    return { code: "bad_url", httpStatus: null };
  }
  if (
    target.protocol !== "https:" ||
    target.hostname === "" ||
    target.username !== "" ||
    target.password !== ""
  ) {
    return { code: "bad_url", httpStatus: null };
  }

  const key = process.env.WEBHOOK_KEY?.trim() ?? "";
  if (key === "") return { code: "no_key", httpStatus: null };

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
