/**
 * The one-sentence tips in the app, each starting with what to do, and the part of the guide that says more. Tips
 * must match the guide: a test checks that every "Learn more" points at a real heading in docs/guide/.
 */
export const pageTips = {
  "my-time": {
    text: "Press Clock in at the top of the page when you start; your time is private to you, and nobody else sees it unless you share it.",
    learnMore: "/knowledge/guide/employees#your-time-is-private",
  },
  work: {
    text: "Press New work item to ask someone for something; it's due in 2 working days unless you change it.",
    learnMore: "/knowledge/guide/employees#create-a-work-item-and-assign-it",
  },
  "project-work": {
    text: "Read Waiting on me first, and press New work item to ask a teammate for something; it's due in 2 working days unless you change it.",
    learnMore: "/knowledge/guide/employees#your-project",
  },
  home: {
    text: "Read what needs you first each day, and press Mark as caught up once you've read what changed.",
    learnMore: "/knowledge/guide/getting-started#home",
  },
  reviews: {
    text: "Connect GitHub so your reviews count, then ask teammates here or on GitHub: both show in their Reviews.",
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
