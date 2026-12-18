"use client";

import { markAllRead } from "@/app/attention/actions";
import { ButtonLink } from "@/components/button-link";

/** "Review on GitHub": the review happens there, so pressing it is what marks the request read here. */
export function ReviewOnGitHub({ href, title, requestId }: { href: string; title: string; requestId?: string }) {
  return (
    <ButtonLink
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={`Review ${title} on GitHub`}
      onClick={() => {
        if (requestId) void markAllRead("review_request", [requestId]);
      }}
    >
      Review on GitHub
    </ButtonLink>
  );
}
