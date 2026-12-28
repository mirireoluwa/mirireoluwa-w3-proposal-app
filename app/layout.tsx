import type { Metadata } from "next";
import { Geist } from "next/font/google";
import localFont from "next/font/local";
import "./tokens.css";
import "./base.css";
import "./app.css";

const sans = Geist({ subsets: ["latin", "latin-ext"], variable: "--font-geist" });
// Geist's web files have no naira sign, so this one character comes from Inter.
const naira = localFont({
  src: "./fonts/naira.woff2", weight: "100 900", variable: "--font-naira", adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+20A6" }],
});

export const metadata: Metadata = {
  title: { default: "Koya proposals", template: "%s · Koya proposals" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${naira.variable}`}>
      <body>{children}</body>
    </html>
  );
}
