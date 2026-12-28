import type { Metadata } from "next";
import { DM_Mono, Public_Sans, Space_Grotesk } from "next/font/google";
import "./tokens.css";
import "./base.css";
import "./app.css";

const heading = Space_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-space-grotesk" });
// Has the naira sign and dotted letters (ọ ẹ ṣ), so prices and names never fall back to another font.
const body = Public_Sans({ subsets: ["latin", "latin-ext", "vietnamese"], variable: "--font-public-sans" });
const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-dm-mono" });

export const metadata: Metadata = {
  title: { default: "Koya proposals", template: "%s · Koya proposals" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
