import "server-only";
import { sql } from "./db";

const CLICKS_PER_MINUTE = 120;
const TESTS_PER_MINUTE = 12;
const WINDOW_MS = 60_000;

const testHits = new Map<string, number[]>();

export async function clickRecordingAllowed(
  viewerSub: string,
  stage: "production" | "preview",
): Promise<boolean> {
  const rows = await sql<{ total: number | string }>(
    `select count(*) as total from clicks
     where viewer_sub = $1
       and stage = $2
       and clicked_at > now() - interval '1 minute'`,
    [viewerSub, stage],
  );
  return Number(rows[0]?.total ?? 0) < CLICKS_PER_MINUTE;
}

export function testWebhookAllowed(viewerSub: string): boolean {
  const now = Date.now();
  const recent = (testHits.get(viewerSub) ?? []).filter((at) => now - at < WINDOW_MS);
  if (recent.length >= TESTS_PER_MINUTE) {
    testHits.set(viewerSub, recent);
    return false;
  }
  recent.push(now);
  testHits.set(viewerSub, recent);
  return true;
}
