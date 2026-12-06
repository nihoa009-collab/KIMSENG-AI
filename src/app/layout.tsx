import type { Metadata } from "next";
import "./globals.css";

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
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-100">
        {children}
      </body>
    </html>
  );
}
