import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["fontkit"],
  // The PDF fonts are read from disk, which Next.js can't see by itself.
  outputFileTracingIncludes: { "/p/*/pdf": ["./lib/pdf/fonts/*"], "/proposals/*/proposal": ["./lib/pdf/fonts/*"], "/proposals/*": ["./lib/pdf/fonts/*"], "/api/health": ["./lib/pdf/fonts/*"] },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }, {
      // A client link is a secret: other sites never see it, and no shared cache keeps the page.
      source: "/p/:path*",
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "private, no-store" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ],
    }];
  },
};

export default config;
