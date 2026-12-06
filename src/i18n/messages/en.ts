/**
 * English messages. The whole product ships in English first (PROMPT_MVP §2).
 * French and Arabic (right-to-left) come later: add a sibling file with the
 * same shape and switch `locale` in `src/i18n/index.ts`.
 *
 * Rules: short sentences, no jargon, no emoji.
 */
export const en = {
  app: {
    name: "Atlas",
    description: "Review and merge AI-built features with a swipe.",
  },
  nav: {
    deck: "Deck",
    design: "Design",
  },
  deck: {
    title: "Deck",
    pending: (n: number) => (n === 1 ? "1 card waiting" : `${n} cards waiting`),
    empty: {
      title: "All caught up",
      body: "New cards appear here as soon as a request is ready for you.",
      snoozed: (n: number) =>
        n === 1 ? "1 card set aside for later." : `${n} cards set aside for later.`,
      showSnoozed: "Bring them back",
    },
    demo: {
      label: "Sample cards",
      reset: "Start over",
    },
    actions: {
      merge: "Merge",
      reject: "Reject",
      changes: "Request changes",
      changesShort: "Changes",
      later: "Later",
      undo: "Undo",
    },
    hints: {
      merge: "Merge",
      reject: "Reject",
      changes: "Request changes",
    },
    undo: {
      merge: "Merging",
      reject: "Rejecting",
      changes: "Requesting changes",
      later: "Set aside for 30 minutes",
    },
    done: {
      merge: "Merged",
      reject: "Rejected",
      changes: "Changes requested",
    },
    blocked: {
      title: "This card can't be merged yet",
      checksFailing: "GitHub checks are failing.",
      checksPending: "GitHub checks are still running.",
      conflict: "The branch conflicts with the default branch.",
      qaFailed: (n: number) =>
        n === 1 ? "1 QA test failed." : `${n} QA tests failed.`,
    },
    error: {
      title: "Your decision was not sent",
      network: "We couldn't reach the server. The card is back in your deck.",
      server: "Something went wrong on our side. The card is back in your deck.",
      dismiss: "Dismiss",
    },
    shortcuts: "Arrow keys to decide, L for later, Z to undo",
  },
  card: {
    whatChanges: "What changes",
    qa: "QA",
    qaScore: (passed: number, total: number) => `${passed}/${total}`,
    qaOpen: "Watch the QA recordings",
    qaNone: "No QA",
    risk: "Risk",
    riskLevel: { low: "Low", medium: "Medium", high: "High" },
    checks: "Checks",
    checksState: { passing: "Passing", failing: "Failing", pending: "Running" },
    conflict: "Conflict",
    files: (n: number) => (n === 1 ? "1 file" : `${n} files`),
    showFiles: "Show changed files",
    changedFiles: "Changed files",
    openPreview: "Open preview",
    viewOnGitHub: "View on GitHub",
    age: {
      now: "just now",
      minutes: (n: number) => `${n} min ago`,
      hours: (n: number) => `${n} h ago`,
      days: (n: number) => (n === 1 ? "1 day ago" : `${n} days ago`),
    },
  },
  reject: {
    title: "Why are you rejecting this?",
    body: "The requester will see your reason.",
    reasons: {
      notNeeded: "Not needed right now",
      wrongApproach: "Wrong approach",
      tooRisky: "Too risky",
      duplicate: "Already exists",
    },
    detailLabel: "Add a note",
    detailPlaceholder: "Optional if you picked a reason above",
    confirm: "Reject",
    required: "Pick a reason or write a note.",
  },
  changes: {
    title: "What should change?",
    body: "The agent will update the same pull request.",
    label: "Your feedback",
    placeholder: "Example: keep the button, but move it next to the search field.",
    confirm: "Request changes",
    required: "Write what should change.",
  },
  sheet: {
    cancel: "Cancel",
    close: "Close",
  },
  qa: {
    title: "QA recordings",
    result: { passed: "Passed", failed: "Failed", blocked: "Blocked" },
    criterion: (i: number, total: number) => `Test ${i} of ${total}`,
    play: "Play",
    pause: "Pause",
    previous: "Previous test",
    next: "Next test",
    fullscreen: "Full screen",
    exitFullscreen: "Exit full screen",
    close: "Close",
    steps: "Steps",
    videoError: "This recording could not be loaded.",
  },
  design: {
    title: "Design system",
    intro:
      "Every colour, size and component used in the product. Light on the left, dark on the right.",
    light: "Light",
    dark: "Dark",
    sections: {
      colour: "Colour",
      type: "Type",
      shape: "Shape",
      buttons: "Buttons",
      status: "Status",
      card: "Card",
      skeleton: "Loading",
      sheet: "Sheets",
      empty: "Empty deck",
    },
    contrast: (ratio: string) => `${ratio}:1`,
    openDeck: "Open the deck",
  },
} as const;

export type Messages = typeof en;
