import type { PushMessage } from "./plan";

/**
 * The e-mail that complements a push notification (PROMPT_MVP §6.11), when
 * e-mail is configured. Pure. Plain text only: a title written by a person or
 * an AI is shown as text and can never become markup.
 */
export type EmailMessage = { subject: string; text: string };

const SUBJECT_MAX = 150;

/** One line, no control character: a subject cannot carry a second header. */
function oneLine(value: string, max: number): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function emailFor(message: Pick<PushMessage, "title" | "body" | "url">, appUrl: string): EmailMessage {
  // Only a path of ours is ever linked: anything else falls back to the home page.
  const path = message.url.startsWith("/") && !message.url.startsWith("//") ? message.url : "/";
  const link = `${appUrl.replace(/\/+$/, "")}${path}`;
  const title = oneLine(message.title, SUBJECT_MAX);
  return {
    subject: `BuildSwipe: ${title}`,
    text: [title, oneLine(message.body, 500), "", `Open it: ${link}`, "", "You get this e-mail because notifications are on in BuildSwipe. Turn them off in Settings."].join("\n"),
  };
}
