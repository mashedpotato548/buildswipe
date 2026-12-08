import "server-only";
import { Resend } from "resend";
import type { EmailMessage } from "@/features/notifications/email";
import { emailConfig } from "./env";

/** Sends one e-mail. Never throws: an e-mail that fails must not undo what it announces. */
export type EmailSender = (to: string, message: EmailMessage, idempotencyKey: string) => Promise<"sent" | "failed">;

const TIMEOUT_MS = 8_000;

/**
 * E-mail through Resend's official kit. The idempotency key (the id of the
 * notification) means a retry never sends the same e-mail twice.
 */
export function createResendSender(config: { apiKey: string; from: string; baseUrl: string | null }): EmailSender {
  const resend = new Resend(config.apiKey, config.baseUrl ? { baseUrl: config.baseUrl } : undefined);
  return async (to, message, idempotencyKey) => {
    try {
      const { error } = await resend.emails.send(
        { from: config.from, to, subject: message.subject, text: message.text },
        { idempotencyKey, signal: AbortSignal.timeout(TIMEOUT_MS) },
      );
      return error ? "failed" : "sent";
    } catch {
      return "failed";
    }
  };
}

/** `null` when e-mail is not configured: the app then works with push and the in-app badge only. */
export function getEmailSender(): EmailSender | null {
  const config = emailConfig();
  return config ? createResendSender(config) : null;
}
