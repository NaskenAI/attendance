import type { MetadataRoute } from "next";
import { pageColours } from "@/lib/theme";

/** Lets phones add the app to the home screen, where it opens without the browser around it. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Attendance",
    short_name: "Attendance",
    description: "Clock in and out, and see your attendance, reports and time.",
    start_url: "/",
    display: "standalone",
    background_color: pageColours.light,
    theme_color: pageColours.light,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
