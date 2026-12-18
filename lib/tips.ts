/**
 * The one-sentence tips in the app, each starting with what to do, and the part of the guide that says more. Tips
 * must match the guide: a test checks that every "Learn more" points at a real heading in docs/guide/.
 */
export const pageTips = {
  "my-time": {
    text: "Press Clock in at the bottom of the left panel when you start, and choose what you're working on.",
    learnMore: "/knowledge/guide/employees#clock-in-and-out-and-choose-a-project",
  },
  work: {
    text: "Press New work item to ask someone for something; it's due in 2 working days unless you change it.",
    learnMore: "/knowledge/guide/employees#create-a-work-item-and-assign-it",
  },
  "catch-up": {
    text: "Press Mark as caught up when you've read this, and next time you'll see only what's new.",
    learnMore: "/knowledge/guide/employees#catch-up",
  },
  reviews: {
    text: "Connect GitHub so your reviews count, then press Request a review to ask teammates.",
    learnMore: "/knowledge/guide/employees#review-requests",
  },
  knowledge: {
    text: "Read the pages under Required reading first, and press I have read this at the bottom of each.",
    learnMore: "/knowledge/guide/employees#read-knowledge-and-confirm-required-pages",
  },
  "project-settings": {
    text: "Set the timezone and meeting days first, because attendance and reports depend on them.",
    learnMore: "/knowledge/guide/managers#project-settings",
  },
} as const;

export type PageTipId = keyof typeof pageTips;

/** Where "Learn more" goes from the Needs your attention panel. */
export const attentionLearnMore = "/knowledge/guide/getting-started#needs-your-attention";
