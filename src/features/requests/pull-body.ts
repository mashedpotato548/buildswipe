import { z } from "zod";
import { cleanText, oneLine, type Spec } from "./spec";

/**
 * What the coding agent reports when it is done, and the fixed pull request
 * description we write from it (PROMPT_MVP §6.5). The agent's words are
 * untrusted text: they are cleaned, cut to size and placed under our own
 * headings; they never choose the title, the branch or the target.
 */
export const REPORT_LIMITS = { summary: 1_200, section: 3_000, dependency: 200, dependencies: 20 } as const;

const section = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((value) => cleanText(value, max));

export const reportSchema = z.object({
  summary: section(REPORT_LIMITS.summary),
  technicalDetails: section(REPORT_LIMITS.section),
  howToTest: section(REPORT_LIMITS.section),
  watchOutFor: section(REPORT_LIMITS.section),
  addedDependencies: z
    .array(
      z.object({
        name: z.string().transform((value) => oneLine(value, 100)),
        reason: z.string().transform((value) => oneLine(value, REPORT_LIMITS.dependency)),
      }),
    )
    .max(REPORT_LIMITS.dependencies)
    .transform((list) => list.filter((item) => item.name.length > 0)),
});
export type AgentReport = z.infer<typeof reportSchema>;

export function parseReport(value: unknown): AgentReport | null {
  const parsed = reportSchema.safeParse(value);
  if (!parsed.success || parsed.data.summary.length === 0) return null;
  return parsed.data;
}

/** The schema handed to Claude Code (`--json-schema`). One line, no quote characters: see workflows.ts. */
export const REPORT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "technicalDetails", "howToTest", "watchOutFor", "addedDependencies"],
  properties: {
    summary: { type: "string", description: "What changed, for a person who does not code. Two to four sentences, no file names." },
    technicalDetails: { type: "string", description: "For the reviewer: what you changed and where, as a short Markdown list." },
    howToTest: { type: "string", description: "Steps to check the change in a browser, and the test and lint commands you ran with their result." },
    watchOutFor: { type: "string", description: "Risks, shortcuts, anything you could not finish or verify. Write None if there is nothing." },
    addedDependencies: {
      type: "array",
      description: "Every dependency you added, with the reason. Empty when you added none.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "reason"],
        properties: { name: { type: "string" }, reason: { type: "string" } },
      },
    },
  },
} as const;

const orNone = (text: string) => (text.length > 0 ? text : "None.");

export function pullTitle(spec: Spec): string {
  return oneLine(spec.title, 120);
}

/** The commit message of the agent's work: one fixed line shape, built from the confirmed title. */
export function commitMessage(number: number, spec: Spec, round: number): string {
  const title = oneLine(spec.title, 60).replace(/["`$\\]/g, "");
  return round > 0 ? `Request #${number}: ${title} (change ${round})` : `Request #${number}: ${title}`;
}

export function pullBody(input: { number: number; spec: Spec; report: AgentReport | null; requester: string; appUrl: string | null }): string {
  const { spec, report } = input;
  const dependencies = report && report.addedDependencies.length > 0 ? report.addedDependencies.map((item) => `- \`${item.name.replace(/`/g, "")}\`: ${orNone(item.reason)}`).join("\n") : "None.";
  return [
    `Opened by BuildSwipe for request #${input.number}, asked by ${oneLine(input.requester, 80)}. Written by an AI coding agent: review it as you would review a colleague's work. BuildSwipe never merges on its own.`,
    "",
    "## Summary (non-technical)",
    "",
    orNone(report?.summary ?? ""),
    "",
    `**Goal.** ${spec.goal}`,
    "",
    "**Acceptance criteria**",
    "",
    ...spec.criteria.map((item) => `- [ ] ${item}`),
    ...(spec.outOfScope.length > 0 ? ["", "**Out of scope**", "", ...spec.outOfScope.map((item) => `- ${item}`)] : []),
    "",
    "## Technical details",
    "",
    orNone(report?.technicalDetails ?? ""),
    "",
    "**Added dependencies**",
    "",
    dependencies,
    "",
    "## How to test",
    "",
    orNone(report?.howToTest ?? ""),
    "",
    "## Watch out for",
    "",
    orNone(report?.watchOutFor ?? ""),
    "",
  ].join("\n");
}
