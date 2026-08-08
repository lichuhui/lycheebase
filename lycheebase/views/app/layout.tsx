// @ts-nocheck
import type { ReactNode } from "react";
import "./globals.css";
import { I18nProvider } from "../lib/i18n";
import { INTERACTIONS_JS } from "../lib/interactions";
import { ThemeProvider } from "../lib/theme";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>LycheeBase</title>
      </head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: INTERACTIONS_JS }} />

        <ThemeProvider>
          <I18nProvider>{children}</I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
