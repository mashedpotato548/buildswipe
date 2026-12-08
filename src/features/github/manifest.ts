/**
 * The description of our GitHub App, sent to GitHub once by the person who
 * deploys BuildSwipe ("GitHub App Manifest flow"). Every permission is
 * justified in docs/DECISIONS.md §4; a test fails if this list changes
 * without that table.
 */
export const APP_PERMISSIONS = {
  metadata: "read",
  contents: "write",
  pull_requests: "write",
  actions: "write",
  workflows: "write",
  checks: "read",
  statuses: "read",
} as const;

export const APP_EVENTS = ["workflow_run", "pull_request", "check_suite", "status"] as const;

export function buildAppManifest(origin: string) {
  const base = origin.replace(/\/+$/, "");
  return {
    name: "BuildSwipe",
    url: base,
    description: "Lets a BuildSwipe workspace run its coding and QA agents in the repositories you choose.",
    hook_attributes: { url: `${base}/api/webhooks/github`, active: true },
    redirect_url: `${base}/setup/github`,
    callback_urls: [`${base}/api/github/callback`],
    // Private while BuildSwipe is tested on the owner's own repositories.
    public: false,
    default_permissions: APP_PERMISSIONS,
    default_events: APP_EVENTS,
    // After installing, GitHub asks the person to authorize: that is how we
    // learn which repositories they administer without trusting a URL.
    request_oauth_on_install: true,
    setup_on_update: false,
  };
}

/** The environment lines for the values GitHub returns when the App is created. */
export function appEnvLines(app: {
  id: number;
  slug: string;
  clientId: string;
  clientSecret: string;
  webhookSecret: string;
  pem: string;
}): { name: string; value: string }[] {
  return [
    { name: "GITHUB_APP_ID", value: String(app.id) },
    { name: "GITHUB_APP_SLUG", value: app.slug },
    { name: "GITHUB_APP_CLIENT_ID", value: app.clientId },
    { name: "GITHUB_APP_CLIENT_SECRET", value: app.clientSecret },
    { name: "GITHUB_WEBHOOK_SECRET", value: app.webhookSecret },
    // One line, with \n for line breaks: safe to paste into any settings form.
    { name: "GITHUB_APP_PRIVATE_KEY", value: app.pem.trim().replace(/\r?\n/g, "\\n") },
  ];
}
