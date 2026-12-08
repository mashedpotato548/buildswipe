import { z } from "zod";

/**
 * The request sheet (PROMPT_MVP §4 point 5 and §6.4): a title, a goal,
 * acceptance criteria a person can check in a browser, and what is out of
 * scope. Written by our AI from the Requester's words, or by hand; always
 * confirmed by the Requester before any agent starts.
 */
export const SPEC_LIMITS = {
  text: 4_000,
  title: 120,
  goal: 600,
  item: 300,
  criteria: 8,
  outOfScope: 6,
  questions: 3,
  answer: 600,
  feedback: 2_000,
} as const;

/** One line of text: no line breaks, no control characters, no runs of spaces. */
export function oneLine(text: string, max: number): string {
  return text
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

/** Free text over several lines: control characters removed, line breaks kept. */
export function cleanText(text: string, max: number): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max)
    .trim();
}

const line = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((value) => oneLine(value, max))
    .pipe(z.string().min(1));

export const specSchema = z.strictObject({
  title: line(SPEC_LIMITS.title),
  goal: z
    .string()
    .max(SPEC_LIMITS.goal * 4)
    .transform((value) => cleanText(value, SPEC_LIMITS.goal))
    .pipe(z.string().min(1)),
  criteria: z.array(line(SPEC_LIMITS.item)).min(1).max(SPEC_LIMITS.criteria),
  outOfScope: z.array(line(SPEC_LIMITS.item)).max(SPEC_LIMITS.outOfScope),
});
export type Spec = z.infer<typeof specSchema>;

export function parseSpec(value: unknown): Spec | null {
  const parsed = specSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * What we ask the model for. Plain shapes only: the API's structured output
 * does not enforce lengths or counts, so `readDraft` applies our limits.
 */
export const draftSchema = z.object({
  title: z.string(),
  goal: z.string(),
  criteria: z.array(z.string()),
  outOfScope: z.array(z.string()),
  questions: z.array(z.string()),
});
export type Draft = { spec: Spec; questions: string[] };

/** Fits the model's answer into our limits. `null` when it holds no usable sheet. */
export function readDraft(value: unknown): Draft | null {
  const parsed = draftSchema.safeParse(value);
  if (!parsed.success) return null;
  const items = (list: string[], max: number) =>
    list
      .map((item) => oneLine(item, SPEC_LIMITS.item))
      .filter((item) => item.length > 0)
      .slice(0, max);
  const spec = parseSpec({
    title: parsed.data.title,
    goal: parsed.data.goal,
    criteria: items(parsed.data.criteria, SPEC_LIMITS.criteria),
    outOfScope: items(parsed.data.outOfScope, SPEC_LIMITS.outOfScope),
  });
  if (!spec) return null;
  return { spec, questions: items(parsed.data.questions, SPEC_LIMITS.questions) };
}

/** A sheet to start from when no AI is available: the Requester's own words, to be completed by hand. */
export function blankSpec(text: string): Spec {
  const first = oneLine(text.split("\n")[0] ?? "", SPEC_LIMITS.title);
  return {
    title: first.length > 0 ? first : "New request",
    goal: cleanText(text, SPEC_LIMITS.goal) || "Describe the goal.",
    criteria: ["Describe what a person should see in the browser when this works."],
    outOfScope: [],
  };
}

export type Answer = { question: string; answer: string };

export const answersSchema = z
  .array(
    z.strictObject({
      question: line(SPEC_LIMITS.item),
      answer: z
        .string()
        .max(SPEC_LIMITS.answer * 4)
        .transform((value) => cleanText(value, SPEC_LIMITS.answer)),
    }),
  )
  .max(SPEC_LIMITS.questions);
