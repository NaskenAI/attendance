"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-10">
      <h1 className="text-2xl font-bold">Something went wrong</h1>
      <p className="text-muted">Check your connection and try again.</p>
      <button type="button" onClick={reset} className="min-h-11 cursor-pointer rounded-lg border border-line bg-surface px-4">
        Try again
      </button>
    </main>
  );
}
