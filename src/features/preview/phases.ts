/**
 * What a preview goes through, in order. The sandbox reports its progress
 * with one line, `<phase> <state>`, in a status file (see run-script.ts).
 */
export const PHASES = ["sandbox", "code", "services", "install", "setup", "build", "start", "health"] as const;
export type Phase = (typeof PHASES)[number];

export type PhaseState = "running" | "failed" | "done";
export type Report = { phase: Phase; state: PhaseState };

/** Parses the status line. Anything unexpected is `null`: the file is written inside a sandbox we do not trust. */
export function readReport(text: string | null | undefined): Report | null {
  const match = /^([a-z]+) (running|failed|done)\s*$/.exec((text ?? "").trim());
  if (!match) return null;
  const phase = PHASES.find((candidate) => candidate === match[1]);
  return phase ? { phase, state: match[2] as PhaseState } : null;
}

export type PreviewStatus = "starting" | "ready" | "failed" | "stopped";

export type StepView = { phase: Phase; state: "done" | "running" | "failed" | "waiting" | "skipped" };

/** The list shown on the preview screen: one line per phase, in order. */
export function stepsFor(
  status: PreviewStatus,
  current: Phase,
  skipped: ReadonlySet<Phase> = new Set(),
): StepView[] {
  const at = PHASES.indexOf(current);
  return PHASES.map((phase, index) => {
    if (skipped.has(phase)) return { phase, state: "skipped" };
    if (status === "ready") return { phase, state: "done" };
    if (index < at) return { phase, state: "done" };
    if (index > at) return { phase, state: "waiting" };
    return { phase, state: status === "failed" ? "failed" : status === "stopped" ? "waiting" : "running" };
  });
}

/** A preview that is still starting after this long has failed, whatever the sandbox says. */
export const START_TIMEOUT_MS = 25 * 60_000;
/** A ready preview pauses after this long without a visit (PROMPT_MVP §6.6). */
export const IDLE_MS = 15 * 60_000;
/** A paused preview is deleted after this long. */
export const RETENTION_MS = 7 * 24 * 3_600_000;

const MAX_LOG = 16_000;

/**
 * Prepares a log for storage and display: the test values the CTO typed are
 * masked, control characters removed, and only the end is kept.
 */
export function cleanLog(text: string, secrets: readonly string[]): string {
  let cleaned = text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
  // Longest first, so a value that contains another is masked whole.
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    if (secret.length >= 6) cleaned = cleaned.split(secret).join("•••");
  }
  // Nothing shaped like a Claude key is ever stored, wherever it came from.
  cleaned = cleaned.replace(/sk-ant-[A-Za-z0-9_-]{8,}/g, "•••");
  return cleaned.length > MAX_LOG ? `…\n${cleaned.slice(-MAX_LOG)}` : cleaned;
}

/** The phases that write a log file inside the sandbox. */
export const LOG_PHASES = PHASES.filter((phase) => phase !== "sandbox");

/**
 * One command reads the status line and the end of every log. Sections are
 * separated by a marker made for that call, so nothing an application prints
 * can pass for a section of its own.
 */
export function renderReadScript(stateDir: string, marker: string): string {
  if (!/^[a-f0-9]{16,64}$/.test(marker)) throw new Error("Unexpected marker.");
  const dir = `'${stateDir.replace(/'/g, `'\\''`)}'`;
  return [
    `cd ${dir} 2>/dev/null || exit 0`,
    `echo "${marker} status"; cat status 2>/dev/null`,
    `for phase in ${LOG_PHASES.join(" ")}; do if [ -f "logs/$phase.log" ]; then echo; echo "${marker} $phase"; tail -c 24000 "logs/$phase.log"; fi; done`,
  ].join("\n");
}

export function parseReadOutput(stdout: string, marker: string): { report: Report | null; logs: Partial<Record<Phase, string>> } {
  const logs: Partial<Record<Phase, string>> = {};
  let report: Report | null = null;
  for (const section of stdout.split(new RegExp(`^${marker} `, "m")).slice(1)) {
    const end = section.indexOf("\n");
    const name = end === -1 ? section : section.slice(0, end);
    const body = end === -1 ? "" : section.slice(end + 1);
    if (name === "status") report = readReport(body);
    else {
      const phase = LOG_PHASES.find((candidate) => candidate === name);
      if (phase) logs[phase] = body.replace(/\n$/, "");
    }
  }
  return { report, logs };
}
