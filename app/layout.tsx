import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { pageColours } from "@/lib/theme";
import { getTheme } from "@/lib/theme-cookie";
import "./globals.css";

// Next.js downloads the font when it builds, so browsers never ask Google for it.
const plex = IBM_Plex_Sans({ weight: ["400", "500"], subsets: ["latin"], variable: "--font-plex" });

export const metadata: Metadata = {
  title: { default: "Attendance", template: "%s | Attendance" },
  description: "Record who attends project meetings and see who is falling behind.",
  robots: { index: false, follow: false },
};

export async function generateViewport(): Promise<Viewport> {
  const theme = await getTheme();
  return {
    themeColor:
      theme === "system"
        ? [
            { media: "(prefers-color-scheme: light)", color: pageColours.light },
            { media: "(prefers-color-scheme: dark)", color: pageColours.dark },
          ]
        : pageColours[theme],
  };
}

/** The theme is in the first bytes of the page, so there is never a flash of the other one. */
export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" data-theme={await getTheme()} className={plex.variable}>
      <body className="min-h-dvh font-sans antialiased">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
