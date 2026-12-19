import type { Metadata } from "next";
import "./globals.css";
import { StoreProvider } from "@/store/provider";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { AppToastProvider } from "@/components/toast/app-toast-provider";
import { themeInitScript } from "@/components/theme/theme-script";

export const metadata: Metadata = {
  title: "Contractflow",
  description: "Contractflow",
  appleWebApp: { title: "ContractFlow" },
};

// Loaded as a stylesheet at runtime: next/font/google downloads fonts at build
// time, which broke the Turbopack build (see commit 43795a6).
// Geist and Geist Mono: the fonts shadcn/ui sets up.
const FONT_STYLESHEET =
  "https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500;600&display=swap";
// Geist has no naira sign (₦), so without this the browser borrows one from
// whatever system font it finds. This file holds Inter's ₦ and nothing else
// (about 1 KB per weight); it follows Geist in the font stacks below, so
// Geist still draws every other character.
const NAIRA_STYLESHEET =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&text=%E2%82%A6&display=swap";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      style={
        {
          "--font-geist-sans":
            "Geist, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
          "--font-geist-mono":
            "'Geist Mono', Inter, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        } as React.CSSProperties
      }
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link rel="stylesheet" href={FONT_STYLESHEET} />
        <link rel="stylesheet" href={NAIRA_STYLESHEET} />
      </head>
      <body>
        <StoreProvider>
          <ThemeProvider>
            <AppToastProvider>{children}</AppToastProvider>
          </ThemeProvider>
        </StoreProvider>
      </body>
    </html>
  );
}
