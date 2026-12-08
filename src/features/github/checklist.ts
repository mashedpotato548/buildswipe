import { WORKFLOW_VERSION } from "./workflows";

/**
 * The connection checklist of a repository (PROMPT_MVP §6.2), derived from
 * what GitHub told us. Pure: the server computes it, the screen draws it.
 */
export type RepoFactsView = {
  reachable: boolean;
  buildWorkflow: number | null;
  qaWorkflow: number | null;
  defaultBranchProtected: boolean | null;
};

export type ItemState =
  | "done"
  | "todo"
  | "waiting" // the Admin did their part; GitHub or a colleague must act
  | "later" // belongs to a later step of the product
  | "advice"; // recommended, never blocking

export type ChecklistItem = { key: "app" | "workflows" | "claude" | "preview" | "branch"; state: ItemState };

export type WorkflowState = "missing" | "outdated" | "current";

export function workflowState(facts: Pick<RepoFactsView, "buildWorkflow" | "qaWorkflow">): WorkflowState {
  const versions = [facts.buildWorkflow, facts.qaWorkflow];
  if (versions.some((version) => version === null)) return "missing";
  if (versions.some((version) => (version ?? 0) < WORKFLOW_VERSION)) return "outdated";
  return "current";
}

export function buildChecklist(input: {
  facts: RepoFactsView | null;
  setupPullOpen: boolean;
  claudeOk: number;
  /** The last "Test preview" with the current configuration started and answered. */
  previewHealthy: boolean;
}): ChecklistItem[] {
  const { facts } = input;
  const reachable = facts?.reachable === true;
  const workflows = reachable && facts ? workflowState(facts) : "missing";
  return [
    { key: "app", state: reachable ? "done" : "todo" },
    {
      key: "workflows",
      state: workflows === "current" ? "done" : reachable && input.setupPullOpen ? "waiting" : "todo",
    },
    { key: "claude", state: input.claudeOk > 0 ? "done" : "todo" },
    // Recommended, never blocking: requests work without a preview, with no filmed QA (PROMPT_MVP §6.3).
    { key: "preview", state: input.previewHealthy ? "done" : "advice" },
    { key: "branch", state: facts?.defaultBranchProtected ? "done" : "advice" },
  ];
}

/** Ready to take requests: everything that can block is done. */
export function isReady(items: ChecklistItem[]): boolean {
  return items.every((item) => item.state === "done" || item.state === "later" || item.state === "advice");
}
