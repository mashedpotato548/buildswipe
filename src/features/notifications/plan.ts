/**
 * What to tell whom, and whether now is a good time (PROMPT_MVP §6.11).
 * Pure: the server feeds it facts and sends what it returns.
 */

export type NotificationEvent =
  | { kind: "card.new"; cardId: string; title: string; round?: number }
  | { kind: "request.ready"; requestId: string; title: string; round?: number }
  | { kind: "request.qaFailed"; requestId: string; title: string; round?: number }
  | { kind: "request.changes"; requestId: string; title: string; round?: number }
  | { kind: "request.merged"; requestId: string; title: string }
  | { kind: "request.rejected"; requestId: string; title: string }
  | { kind: "test"; nonce: string };

export type NotificationKind = NotificationEvent["kind"];

/** Several cards arriving within this window are announced as one notification. */
export const GROUP_WINDOW_MS = 60_000;

export type PushMessage = {
  title: string;
  body: string;
  /** Where a tap leads. Always a path inside the app. */
  url: string;
  /** Notifications with the same tag replace each other on the device. */
  tag: string;
};

export type Planned = PushMessage & {
  /** Unique per recipient and state change: the same change is never announced twice. */
  dedupeKey: string;
};

const REQUEST_TITLES = {
  "request.ready": "Ready to review",
  "request.qaFailed": "QA failed",
  "request.changes": "Changes requested",
  "request.merged": "Merged",
  "request.rejected": "Rejected",
} as const;

/**
 * @param recentSameKind how many notifications of this kind this person
 *   already received in the last minute (0 for the first).
 */
export function planNotification(
  event: NotificationEvent,
  context: { orgSlug: string | null; recentSameKind: number },
): Planned {
  const base = context.orgSlug ? `/w/${context.orgSlug}` : "";
  switch (event.kind) {
    case "card.new": {
      const grouped = context.recentSameKind > 0;
      return {
        title: grouped ? `${context.recentSameKind + 1} new cards` : `New card: ${event.title}`,
        body: grouped ? `Latest: ${event.title}` : "Open your deck to review it.",
        url: grouped ? `${base}/deck` : `${base}/deck?card=${encodeURIComponent(event.cardId)}`,
        // One tag for the deck: the grouped notification replaces the single ones.
        tag: `deck:${context.orgSlug ?? ""}`,
        // A request that comes back after a change is announced again, once per round.
        dedupeKey: `card.new:${event.cardId}${event.round ? `:${event.round}` : ""}`,
      };
    }
    case "request.ready":
    case "request.qaFailed":
    case "request.changes":
    case "request.merged":
    case "request.rejected":
      return {
        title: REQUEST_TITLES[event.kind],
        body: event.title,
        url: `${base}/requests/${encodeURIComponent(event.requestId)}`,
        tag: `request:${event.requestId}`,
        dedupeKey: `${event.kind}:${event.requestId}${"round" in event && event.round ? `:${event.round}` : ""}`,
      };
    case "test":
      return {
        title: "Notifications are on",
        body: "This is what a new card will look like.",
        url: "/settings",
        tag: "test",
        dedupeKey: `test:${event.nonce}`,
      };
  }
}

export type QuietHours = {
  /** Minutes after midnight, in `timeZone`. Both null = no quiet hours. */
  start: number | null;
  end: number | null;
  timeZone: string;
};

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Minutes after midnight at `now` in `timeZone` (UTC if the zone is unknown). */
export function localMinutes(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: isTimeZone(timeZone) ? timeZone : "UTC",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return read("hour") * 60 + read("minute");
}

/** The window may cross midnight (22:00 → 07:00). The end minute is not quiet. */
export function inQuietHours(quiet: QuietHours, now: Date): boolean {
  if (quiet.start === null || quiet.end === null || quiet.start === quiet.end) return false;
  const minute = localMinutes(now, quiet.timeZone);
  return quiet.start < quiet.end
    ? minute >= quiet.start && minute < quiet.end
    : minute >= quiet.start || minute < quiet.end;
}

export type Delivery = "push" | "off" | "quiet";

export function decideDelivery(prefs: { push: boolean } & QuietHours, now: Date, kind: NotificationKind): Delivery {
  if (!prefs.push) return "off";
  // A test the person just asked for is always delivered.
  if (kind !== "test" && inQuietHours(prefs, now)) return "quiet";
  return "push";
}

/** "22:30" ⇄ 1350. */
export function parseClock(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function formatClockMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * Push services we agree to call. The endpoint comes from the browser, so
 * without this list anyone signed in could make our server send requests to
 * an address of their choice.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return endpoint.length <= 1024 && PUSH_HOSTS.some((host) => host.test(url.hostname));
}
