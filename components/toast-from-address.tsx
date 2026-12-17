"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { notify } from "@/components/ui/sonner";

/** Shows a message that came with a redirect, then tidies the address so that a reload does not repeat it. */
export function ToastFromAddress({ message }: { message: string }) {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    notify(message);
    router.replace(pathname);
  }, [message, pathname, router]);
  return null;
}
