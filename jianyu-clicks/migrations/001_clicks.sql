create table if not exists clicks (
  id bigserial primary key,
  viewer_sub text not null,
  stage text not null,
  item_id text,
  title text,
  url text not null,
  buyer text,
  area text,
  type text,
  amount text,
  clicked_at timestamptz not null,
  webhook_status text not null
);

create index if not exists clicks_viewer_stage_clicked_idx
  on clicks (viewer_sub, stage, clicked_at desc, id desc);
