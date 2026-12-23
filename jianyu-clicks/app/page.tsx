import { headers } from "next/headers";
import { getIdentity } from "../cursor/identity";
import { listClicks } from "../src/lib/clicks";
import { safeJianyuHref } from "../src/lib/destination";
import { displayText, formatShanghai, webhookLabel } from "../src/lib/format";
import { webhookKeyConfigured, webhookUrlConfigured } from "../src/lib/webhook";
import { TestWebhookButton } from "./test-button";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function HomePage() {
  const identity = await getIdentity(await headers());
  const keyConfigured = webhookKeyConfigured();
  const urlConfigured = webhookUrlConfigured();
  let total = 0;
  let clicks: Awaited<ReturnType<typeof listClicks>>["clicks"] = [];
  let loadError = false;

  if (identity.verified) {
    try {
      const data = await listClicks(identity.sub, identity.stage);
      total = data.total;
      clicks = data.clicks;
    } catch {
      loadError = true;
    }
  }

  return (
    <main className="page">
      <header className="masthead">
        <div className="brand">
          <div className="seal" aria-hidden="true">
            标
          </div>
          <div>
            <h1>剑鱼标讯点击记录</h1>
            <p className="lede">点开标讯链接后，这里记下项目，并马上打开剑鱼原文。</p>
          </div>
        </div>
      </header>

      {identity.verified && identity.simulated ? (
        <p className="notice">
          本机预览使用的是模拟身份，不是你的真实登录。发布后，只有通过 Grok 登录的你能打开这个页面。
        </p>
      ) : null}

      {!identity.verified ? (
        <section className="card gate">
          <h2>需要登录</h2>
          <p className="lede">登录后才能查看点击记录。</p>
        </section>
      ) : (
        <>
          <section className="stats">
            <article className="card stat">
              <span>累计点击</span>
              <strong>{total}</strong>
            </article>
            <article className="card webhook">
              <div>
                <span>例程通知</span>
                <strong>{urlConfigured && keyConfigured ? "已就绪" : "未配齐"}</strong>
                <p>
                  通知地址 WEBHOOK_URL：{urlConfigured ? "已配置" : "未配置"}。发送密钥 WEBHOOK_KEY：
                  {keyConfigured ? "已配置" : "未配置"}。两项都在应用密钥里填写后，点击才会通知例程。没配地址时，点击仍会打开剑鱼原文。密钥不要贴到聊天里。
                </p>
              </div>
              <TestWebhookButton />
            </article>
          </section>

          {loadError ? <p className="error-banner">暂时读不出点击记录，请刷新后再试。</p> : null}

          <section className="card panel" aria-labelledby="recent-heading">
            <h2 id="recent-heading" className="section-label">最近点击</h2>
            {clicks.length === 0 ? (
              <div className="empty">
                <strong>还没有点击</strong>
                从对话或汇总页点开一条标讯后，记录会出现在这里。
              </div>
            ) : (
              <table>
                <caption className="table-note">
                  {total > clicks.length ? `显示最近 ${clicks.length} 条，共 ${total} 条。` : `共 ${total} 条。`}
                  时间是北京时间（UTC+8）。
                </caption>
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>编号</th>
                    <th>项目</th>
                    <th>采购人</th>
                    <th>地区</th>
                    <th>金额</th>
                    <th>通知</th>
                  </tr>
                </thead>
                <tbody>
                  {clicks.map((click, index) => {
                    const href = safeJianyuHref(click.url);
                    const label = webhookLabel(click.webhook_status);
                    const title = displayText(click.title);
                    return (
                      <tr key={`${click.item_id ?? "item"}-${String(click.clicked_at)}-${index}`}>
                        <td className="time" data-label="时间">{formatShanghai(click.clicked_at)}</td>
                        <td className="code" data-label="编号">{displayText(click.item_id)}</td>
                        <td data-label="项目">
                          {href ? (
                            <a className="title-link" href={href} target="_blank" rel="noopener noreferrer">
                              {title === "—" ? "查看原文" : title}
                            </a>
                          ) : (
                            title
                          )}
                        </td>
                        <td data-label="采购人">{displayText(click.buyer)}</td>
                        <td data-label="地区">{displayText(click.area)}</td>
                        <td data-label="金额">{displayText(click.amount)}</td>
                        <td data-label="通知">
                          <span className={`pill ${label.tone}`}>{label.text}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
          <p className="footnote">跳转只接受 jianyu360.cn 和 www.jianyu360.cn 的 https 链接。刷新本页可看到新的点击。</p>
        </>
      )}
    </main>
  );
}
