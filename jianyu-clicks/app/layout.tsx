import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "剑鱼标讯点击记录",
  description: "记录剑鱼标讯链接点击，并立即打开原文。",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
