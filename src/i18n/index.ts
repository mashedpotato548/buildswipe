import { en } from "./messages/en";

/**
 * Single entry point for every user-facing string.
 *
 * English only for now. To add French or Arabic later: create
 * `messages/fr.ts` / `messages/ar.ts` with the same shape as `en`, then pick
 * the dictionary and `dir` from the user's setting here. Components already
 * use logical CSS (`ps-*`, `ms-*`, `start-*`, `text-start`) so right-to-left
 * needs no layout rewrite.
 */
export const locale = { lang: "en", dir: "ltr" } as const;

export const m = en;
