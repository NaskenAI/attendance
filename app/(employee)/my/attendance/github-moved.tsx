"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Old links and emails pointed at /my/attendance#github. A browser never sends the part after "#",
 * so only the page itself can see it and pass them on to their project's Reviews tab.
 */
export function GitHubMoved() {
  const router = useRouter();
  useEffect(() => {
    if (window.location.hash === "#github") router.replace("/my/project/reviews#github");
  }, [router]);
  return null;
}
