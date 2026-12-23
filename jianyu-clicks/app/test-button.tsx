"use client";

import { useState } from "react";

type Tone = "ok" | "warn" | "bad";

export function TestWebhookButton() {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<Tone>("warn");

  async function onClick() {
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch("/api/test-webhook", { method: "POST" });
      const data = (await response.json().catch(() => null)) as {
        status?: number | null;
        error?: string;
      } | null;
      if (typeof data?.status === "number") {
        setTone(data.status >= 200 && data.status < 300 ? "ok" : "bad");
        setMessage(`例程返回 HTTP ${data.status}`);
        return;
      }
      setTone("warn");
      setMessage(data?.error ?? `请求失败（HTTP ${response.status}）`);
    } catch {
      setTone("bad");
      setMessage("无法连接本服务");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="test-row">
      <button type="button" className="test-button" onClick={onClick} disabled={pending}>
        {pending ? "测试中…" : "测试连接"}
      </button>
      {message ? (
        <p className={`test-result ${tone}`} role="status">
          {message}
        </p>
      ) : (
        <p className="test-hint">探测例程，并显示 HTTP 状态码。</p>
      )}
    </div>
  );
}
