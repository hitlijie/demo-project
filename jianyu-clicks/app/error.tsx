"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="page">
      <section className="card gate">
        <h1>页面暂时打不开</h1>
        <p className="lede">点击记录没有读出来。可以再试一次。</p>
        <button type="button" className="test-button" onClick={() => reset()}>
          重试
        </button>
      </section>
    </main>
  );
}
