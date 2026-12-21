import type { Metadata } from "next";
import { Battambang } from "next/font/google";
import Script from "next/script";
import "./globals.css";

const battambang = Battambang({
  weight: ["400", "700"],
  subsets: ["khmer", "latin"],
  display: "swap",
  variable: "--font-battambang",
});

export const metadata: Metadata = {
  title: "KS Express | Telegram Auto-Booking Dashboard",
  description:
    "Parse Telegram booking messages and automate ticket booking on admin.kimsengexpress.com",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={battambang.variable}>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-100">
        {children}
        <Script src="/ks-desc-autocomplete.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
