import { getGitHub } from "../github";
import type { DbOrTx } from "../db/types";
import { getSandboxProvider } from "../sandbox";
import { requirePermission, type Scope } from "../tenant";
import { previewSetupFor, type PreviewSetup } from "./preview-config";
import { getTestPreview, type PreviewView } from "./previews";
import { getRepo } from "./repos";
import { latestConfigJob, type JobView } from "./workflow-jobs";

/** Everything the "Preview" screen of a repository shows, in one read. Polled every 5 seconds while something runs. */
export type PreviewPageData = {
  repo: { id: string; fullName: string; defaultBranch: string };
  setup: PreviewSetup;
  job: JobView | null;
  preview: PreviewView | null;
  /** False until the deployment has its sandbox key: the form works, "Test preview" does not. */
  sandboxAvailable: boolean;
};

export async function loadPreviewPage(db: DbOrTx, scope: Scope, repoId: string, now = new Date()): Promise<PreviewPageData> {
  requirePermission(scope, "workspace.configure");
  const repo = await getRepo(db, scope, repoId);
  const github = getGitHub();
  const sandbox = getSandboxProvider();
  // The job first: when the agent has just answered, the configuration read next is the new one.
  const job = await latestConfigJob(db, github, repo, now);
  const preview = await getTestPreview(db, sandbox ? { github, sandbox } : null, scope, repo.id, now);
  return {
    repo: { id: repo.id, fullName: `${repo.owner}/${repo.name}`, defaultBranch: repo.defaultBranch },
    setup: await previewSetupFor(db, repo),
    job,
    preview,
    sandboxAvailable: sandbox !== null,
  };
}
