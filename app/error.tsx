"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-12">
      <h1 className="text-xl font-medium">This page did not load</h1>
      <p className="text-muted-foreground">Check your connection and try again.</p>
      <Button variant="outline" onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
