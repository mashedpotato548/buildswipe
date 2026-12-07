/**
 * Makes Clerk's sign-in forms use our tokens (PROMPT_MVP §5.2): no brand
 * colour, one radius, our font, flat. The CSS variables follow light and
 * dark on their own.
 */
export const clerkAppearance = {
  theme: "simple",
  variables: {
    colorPrimary: "var(--text)",
    colorPrimaryForeground: "var(--bg)",
    colorBackground: "var(--surface)",
    colorForeground: "var(--text)",
    colorMuted: "var(--bg)",
    colorMutedForeground: "var(--muted)",
    colorNeutral: "var(--text)",
    colorBorder: "var(--line)",
    colorInput: "var(--surface)",
    colorInputForeground: "var(--text)",
    colorRing: "var(--text)",
    colorDanger: "var(--negative)",
    colorSuccess: "var(--positive)",
    colorWarning: "var(--caution)",
    borderRadius: "12px",
    fontFamily: "inherit",
    fontSize: "15px",
  },
  options: {
    elevation: "flush",
    animations: false,
    shimmer: false,
    socialButtonsPlacement: "bottom",
  },
} as const;
