import type { Metadata } from "next";
import { DM_Mono, Space_Grotesk } from "next/font/google";
import "./tokens.css";
import "./base.css";
import "./app.css";

const sans = Space_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-space-grotesk" });
const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-dm-mono" });

export const metadata: Metadata = {
  title: { default: "Koya proposals", template: "%s · Koya proposals" },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
