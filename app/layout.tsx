import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Attendance", template: "%s · Attendance" },
  description: "Record who attends project meetings and see who is falling behind.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN">
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
