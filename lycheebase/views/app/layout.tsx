// @ts-nocheck
// Root layout. NOTE: must NOT render <html>/<head>/<body> — Mountaineer
// wraps the root layout output in <div id="root"> and generates the outer
// document shell itself. Rendering a nested <html> here makes the browser
// reparse the DOM (nested html/head/body tags are dropped), which breaks
// React hydration (mismatch) and kills every page onClick.
import type { ReactNode } from "react";
import "./globals.css";
import { I18nProvider } from "../lib/i18n";
import { INTERACTIONS_JS } from "../lib/interactions";
import { ThemeProvider } from "../lib/theme";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: INTERACTIONS_JS }} />
      <ThemeProvider>
        <I18nProvider>{children}</I18nProvider>
      {/* impeccable-live-start */}
<script src="http://localhost:8400/live.js?token=9c780a1b-beb0-4fdc-9cdb-fed7f74bc4aa"></script>
{/* impeccable-live-end */}
</ThemeProvider>
    </>
  );
}
