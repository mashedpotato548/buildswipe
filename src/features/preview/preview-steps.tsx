import { Status, type Tone } from "@/components/ui/status";
import { Rows } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import type { PreviewView } from "@/server/services/previews";
import type { StepView } from "./phases";

const t = m.preview.test;

const stepTone: Record<StepView["state"], Tone> = {
  done: "positive",
  running: "caution",
  failed: "negative",
  waiting: "neutral",
  skipped: "neutral",
};

/** The phases of one preview, each with its log when the viewer was given logs. */
export function PreviewSteps({ preview }: { preview: Pick<PreviewView, "steps" | "logs"> }) {
  return (
    <Rows data-testid="preview-steps">
      {preview.steps.map((step) => {
        const log = preview.logs.find((entry) => entry.phase === step.phase);
        return (
          <li key={step.phase} className="flex flex-col gap-1 p-1.5" data-testid={`step-${step.phase}`} data-state={step.state}>
            <div className="flex items-center gap-1.5">
              <p className="min-w-0 flex-1">{t.steps[step.phase]}</p>
              <Status tone={stepTone[step.state]} className="shrink-0 text-small">
                {t.stepStates[step.state]}
              </Status>
            </div>
            {log ? (
              <details open={step.state === "failed" || step.state === "running"}>
                <summary className="text-small text-muted">{t.logs}</summary>
                <pre
                  className="mt-0.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-base border bg-bg p-1 font-mono text-small"
                  data-testid={`log-${step.phase}`}
                >
                  {log.text || t.noLogs}
                </pre>
              </details>
            ) : null}
          </li>
        );
      })}
    </Rows>
  );
}
