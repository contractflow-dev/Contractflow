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
            "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
          "--font-geist-mono":
            "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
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
