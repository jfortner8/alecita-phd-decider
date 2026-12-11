import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import { Suspense } from "react";
import SideNav from "@/components/SideNav";
import { ChoicesStatus } from "@/components/choices/SchoolActions";
import { ThemeProvider, themeInitScript } from "@/components/theme/ThemeProvider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Alecita PhD Tracker",
  description: "Tracking Alecita's PhD decision",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex h-full flex-col md:flex-row short:flex-row">
        {/* Injected into <head> before hydration so there's no theme flash. */}
        <Script
          id="theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: themeInitScript }}
        />
        <ThemeProvider>
          <Suspense
            fallback={
              <div className="h-12 shrink-0 border-b border-line bg-nav md:h-auto md:w-56 md:border-r md:border-b-0 short:h-auto short:w-14 short:border-r short:border-b-0" />
            }
          >
            <SideNav />
          </Suspense>
          <main className="relative min-h-0 min-w-0 flex-1 overflow-auto">{children}</main>
          <ChoicesStatus />
        </ThemeProvider>
      </body>
    </html>
  );
}
