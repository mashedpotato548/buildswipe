import type { DeckCard, QaCriterion, QaResult } from "@/features/deck/types";
import clips from "./qa-clips.generated.json";

/**
 * Sample cards for step 1 and for demo mode (PROMPT_MVP §6.13).
 *
 * The QA recordings are real browser recordings of a small sample app
 * ("Acme CRM", in public/demo/app). Regenerate them with
 * `node scripts/demo-qa/record.mjs`.
 */

type ClipId = keyof typeof clips;

function criterion(
  clip: ClipId,
  text: string,
  result: QaResult,
  reason?: string,
): QaCriterion {
  const c = clips[clip];
  return {
    id: clip,
    text,
    result,
    ...(reason ? { reason } : {}),
    videoUrl: c.video,
    posterUrl: c.poster,
    durationSec: c.durationSec,
    steps: c.steps,
  };
}

type Sample = Omit<DeckCard, "sentAt"> & { minutesAgo: number };

const samples: Sample[] = [
  {
    id: "demo-csv-export",
    title: "Export the customer list as CSV",
    requester: "Sara Bennani",
    repo: "acme/crm-web",
    minutesAgo: 12,
    changes: [
      "Adds an Export CSV button to the Customers page.",
      "The file follows the current search filter.",
      "No change to the database or to permissions.",
    ],
    qa: [
      criterion("csv-button", "An Export CSV button is visible on the Customers page.", "passed"),
      criterion("csv-download", "Clicking it downloads customers.csv with every customer.", "passed"),
      criterion(
        "csv-filtered",
        "With a search filter, the file only contains the matching customers.",
        "passed",
      ),
    ],
    risk: { level: "low", reasons: ["Small change", "Tests added"] },
    checks: "passing",
    hasConflict: false,
    additions: 86,
    deletions: 3,
    files: [
      { path: "src/app/customers/page.tsx", additions: 18, deletions: 3 },
      { path: "src/app/customers/export-button.tsx", additions: 31, deletions: 0 },
      { path: "src/lib/csv.ts", additions: 22, deletions: 0 },
      { path: "tests/customers-export.test.ts", additions: 15, deletions: 0 },
    ],
    previewUrl: "/demo/app/customers.html",
    githubUrl: "https://github.com",
  },
  {
    id: "demo-last-contacted",
    title: "Add a Last contacted column to leads",
    requester: "Youssef El Amrani",
    repo: "acme/crm-web",
    minutesAgo: 48,
    changes: [
      "Shows when each lead was last contacted.",
      "The column can be sorted, most recent first.",
      "Adds one column to the leads table in the database.",
    ],
    qa: [
      criterion("leads-column", "The Leads page shows a Last contacted date for every lead.", "passed"),
      criterion("leads-sort", "Clicking the column header sorts leads, most recent first.", "passed"),
    ],
    risk: { level: "medium", reasons: ["Database migration", "Protected path: db/migrations"] },
    checks: "passing",
    hasConflict: false,
    additions: 70,
    deletions: 6,
    files: [
      { path: "db/migrations/0042_leads_last_contacted.sql", additions: 6, deletions: 0 },
      { path: "src/app/leads/page.tsx", additions: 24, deletions: 5 },
      { path: "src/app/leads/columns.ts", additions: 12, deletions: 1 },
      { path: "tests/leads-table.test.ts", additions: 28, deletions: 0 },
    ],
    previewUrl: "/demo/app/leads.html",
    githubUrl: "https://github.com",
  },
  {
    id: "demo-quote-discount",
    title: "Add a discount field to quotes",
    requester: "Sara Bennani",
    repo: "acme/crm-web",
    minutesAgo: 125,
    changes: [
      "Adds a Discount (%) field to the quote form.",
      "The total updates as you type.",
      "Changes how quote totals are calculated.",
    ],
    qa: [
      criterion("quote-discount", "Typing 10 in Discount lowers the total by 10%.", "passed"),
      criterion(
        "quote-discount-invalid",
        "A discount above 100% shows an error.",
        "failed",
        "No error was shown. The total went negative: −6,200.00 MAD.",
      ),
    ],
    risk: {
      level: "high",
      reasons: ["1 QA test failed", "Payment code touched", "No tests added"],
    },
    checks: "passing",
    hasConflict: false,
    additions: 50,
    deletions: 9,
    files: [
      { path: "src/app/quotes/new/form.tsx", additions: 41, deletions: 7 },
      { path: "src/lib/billing/totals.ts", additions: 9, deletions: 2 },
    ],
    previewUrl: "/demo/app/quote.html",
    githubUrl: "https://github.com",
  },
  {
    id: "demo-orders-filters",
    title: "Remember filters on the Orders page",
    requester: "Karim Tazi",
    repo: "acme/shop-admin",
    minutesAgo: 190,
    changes: [
      "Keeps the status and city filters after a reload.",
      "Filters are saved on the device, not on the server.",
      "Nothing changes for people who never filter.",
    ],
    qa: [
      criterion("orders-filter", "Filters are still applied after reloading the page.", "passed"),
      criterion(
        "login-stuck",
        "Filters are still applied after signing out and back in.",
        "blocked",
        "Could not sign in: the login page never finished loading.",
      ),
    ],
    risk: { level: "medium", reasons: ["1 QA test blocked"] },
    checks: "pending",
    hasConflict: false,
    additions: 79,
    deletions: 12,
    files: [
      { path: "src/app/orders/filters.tsx", additions: 33, deletions: 12 },
      { path: "src/lib/use-saved-filters.ts", additions: 27, deletions: 0 },
      { path: "tests/orders-filters.test.ts", additions: 19, deletions: 0 },
    ],
    previewUrl: "/demo/app/orders.html",
    githubUrl: "https://github.com",
  },
  {
    id: "demo-invoice-fr",
    title: "Send the invoice email in French",
    requester: "Salma Idrissi",
    repo: "acme/shop-admin",
    minutesAgo: 26 * 60,
    changes: [
      "Adds a French version of the invoice email.",
      "Customers get the language set on their account.",
      "Adds one translation file, no logic change.",
    ],
    qa: [
      criterion(
        "invoice-email-fr",
        "Switching the language to Français shows the email in French.",
        "passed",
      ),
    ],
    risk: { level: "low", reasons: ["Small change", "Tests added"] },
    checks: "passing",
    hasConflict: false,
    additions: 96,
    deletions: 2,
    files: [
      { path: "emails/invoice.fr.tsx", additions: 64, deletions: 0 },
      { path: "emails/invoice.tsx", additions: 8, deletions: 2 },
      { path: "src/lib/i18n/locales.ts", additions: 3, deletions: 0 },
      { path: "tests/invoice-email.test.ts", additions: 21, deletions: 0 },
    ],
    previewUrl: "/demo/app/invoice-email.html",
    githubUrl: "https://github.com",
  },
];

/**
 * The sample cards as a workspace's deck shows them in demo mode: marked as
 * samples, and with ids tied to the moment they were loaded, so loading them
 * again brings back the ones already decided on a device.
 */
export function getDemoCards(loadedAt: number): DeckCard[] {
  return getSampleCards(loadedAt).map((card) => ({ ...card, id: `${card.id}@${loadedAt}`, demo: true }));
}

export function isDemoCardId(id: string): boolean {
  return id.startsWith("demo-");
}

/** Sample cards, with ages counted back from `now`. */
export function getSampleCards(now: number): DeckCard[] {
  return samples.map(({ minutesAgo, ...card }) => ({
    ...card,
    sentAt: new Date(now - minutesAgo * 60_000).toISOString(),
  }));
}
