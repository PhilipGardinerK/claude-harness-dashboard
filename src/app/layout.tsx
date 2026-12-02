import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import "./globals.css";
import { AppHeader } from "@/components/app-header";
import { DashboardProvider } from "@/components/dashboard-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getToken } from "@/lib/security";

export const metadata: Metadata = {
  title: "Harness Dashboard",
  description: "See what the harness has learned, and test with and without it, side by side.",
};

// Every page shows live data and carries a per-request CSP nonce, so nothing is prerendered.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const nonce = (await headers()).get("x-nonce") ?? undefined; // set per request by src/proxy.ts
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <ThemeProvider nonce={nonce}>
          <TooltipProvider>
            <DashboardProvider token={getToken()}>
              <Suspense fallback={<div className="h-[105px] border-b" />}>
                <AppHeader />
              </Suspense>
              <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">{children}</main>
              <Toaster richColors closeButton />
            </DashboardProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
