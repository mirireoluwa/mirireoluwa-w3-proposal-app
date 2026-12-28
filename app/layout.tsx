import type { Metadata } from "next";
import { DM_Mono, Instrument_Sans, Public_Sans, Space_Grotesk } from "next/font/google";
import "./tokens.css";
import "./base.css";
import "./app.css";

const heading = Space_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-space-grotesk" });
const body = Instrument_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-instrument-sans", adjustFontFallback: false });
// Instrument Sans has no naira sign or dotted letters (ọ ẹ ṣ). The browser takes only those from Public Sans.
// The setting above matters: without it, Next.js puts Arial between the two.
const extra = Public_Sans({ subsets: ["latin", "latin-ext", "vietnamese"], variable: "--font-public-sans", preload: false });
const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-dm-mono" });

export const metadata: Metadata = {
  title: { default: "Koya proposals", template: "%s · Koya proposals" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable} ${extra.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
