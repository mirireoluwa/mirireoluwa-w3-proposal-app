import type { Metadata } from "next";
import { DM_Mono, Instrument_Sans, Public_Sans, Space_Grotesk } from "next/font/google";
import localFont from "next/font/local";
import "./tokens.css";
import "./base.css";
import "./app.css";

const heading = Space_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-space-grotesk" });
const body = Instrument_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-instrument-sans", adjustFontFallback: false });
// Instrument Sans has no naira sign or dotted letters (ọ ẹ ṣ). The browser takes only those from Public Sans.
// The setting above matters: without it, Next.js puts Arial between the two.
const extra = Public_Sans({ subsets: ["latin", "latin-ext", "vietnamese"], variable: "--font-public-sans", preload: false });
// Space Grotesk and DM Mono draw a Yoruba letter's second accent (ẹ́ ọ́) beside the letter. These letters come first, from Public Sans.
const accents = localFont({
  src: "./fonts/public-sans-vietnamese-wght-normal.woff2", weight: "100 900", variable: "--font-accents", preload: false, adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9" }],
});
const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-dm-mono" });

export const metadata: Metadata = {
  title: { default: "Koya proposals", template: "%s · Koya proposals" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable} ${extra.variable} ${mono.variable} ${accents.variable}`}>
      <body>{children}</body>
    </html>
  );
}
