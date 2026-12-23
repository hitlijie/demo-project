import "server-only";
import { sql } from "./db";
import { postWebhook } from "./webhook";

export type ClickInput = {
  itemId: string | null;
  title: string | null;
  url: string;
  buyer: string | null;
  area: string | null;
  type: string | null;
  amount: string | null;
};

export type ClickRow = {
  item_id: string | null;
  title: string | null;
  url: string;
  buyer: string | null;
  area: string | null;
  amount: string | null;
  clicked_at: string | Date;
  webhook_status: string;
};

export async function recordClick(
  viewerSub: string,
  stage: "production" | "preview",
  input: ClickInput,
): Promise<void> {
  const clickedAt = new Date().toISOString();
  const inserted = await sql<{ id: number | string }>(
    `insert into clicks (
       viewer_sub, stage, item_id, title, url, buyer, area, type, amount, clicked_at, webhook_status
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending')
     returning id`,
    [
      viewerSub,
      stage,
      input.itemId,
      input.title,
      input.url,
      input.buyer,
      input.area,
      input.type,
      input.amount,
      clickedAt,
    ],
  );
  const id = inserted[0]?.id;
  const payload = {
    item_id: input.itemId,
    title: input.title,
    url: input.url,
    buyer: input.buyer,
    area: input.area,
    type: input.type,
    amount: input.amount,
    clicked_at: clickedAt,
  };
  let status = "error";
  try {
    status = (await postWebhook(payload, 2500)).code;
  } catch {
    status = "error";
  }
  if (id != null) {
    try {
      await sql("update clicks set webhook_status = $1 where id = $2", [status, id]);
    } catch (error) {
      console.error("click status update failed", error instanceof Error ? error.name : "error");
    }
  }
  try {
    await sql(
      `delete from clicks
       where viewer_sub = $1
         and stage = $2
         and id not in (
           select id from clicks
           where viewer_sub = $1
             and stage = $2
           order by clicked_at desc, id desc
           limit 2000
         )`,
      [viewerSub, stage],
    );
  } catch (error) {
    console.error("click retention failed", error instanceof Error ? error.name : "error");
  }
}

export async function listClicks(
  viewerSub: string,
  stage: "production" | "preview",
): Promise<{ total: number; clicks: ClickRow[] }> {
  const totals = await sql<{ total: number | string }>(
    "select count(*) as total from clicks where viewer_sub = $1 and stage = $2",
    [viewerSub, stage],
  );
  const clicks = await sql<ClickRow>(
    `select item_id, title, url, buyer, area, amount, clicked_at, webhook_status
     from clicks
     where viewer_sub = $1
       and stage = $2
     order by clicked_at desc, id desc
     limit 100`,
    [viewerSub, stage],
  );
  return { total: Number(totals[0]?.total ?? 0), clicks };
}
