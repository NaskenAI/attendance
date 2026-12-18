"use client";

import { Button } from "@/components/ui/button";

/** The browser's print dialog saves the page as a PDF, in any script, with nothing but the summary on it. */
export function PrintButton() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      Save as PDF
    </Button>
  );
}
