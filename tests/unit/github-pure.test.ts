import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { buildChecklist, isReady, workflowState } from "@/features/github/checklist";
import { interpretTestRun } from "@/features/github/run-result";
import { isClaudeSecretName, normalizeSecretName, suggestSecretName } from "@/features/github/secret-name";
import {
  readWorkflowVersion,
  renderBuildWorkflow,
  renderQaWorkflow,
  SETUP_PULL,
  STEP,
  WORKFLOW_VERSION,
} from "@/features/github/workflows";
import { readFileSync } from "node:fs";
import { APP_EVENTS, APP_PERMISSIONS, appEnvLines, buildAppManifest } from "@/features/github/manifest";
import { looksLikeClaudeCredential } from "@/lib/security/claude-credentials";

describe("secret names", () => {
  it("accepts only names with our prefix, in GitHub's alphabet", () => {
    expect(isClaudeSecretName("CLAUDE_TOKEN_SARA")).toBe(true);
    expect(isClaudeSecretName("CLAUDE_TOKEN_SARA_2")).toBe(true);
    for (const bad of ["CLAUDE_TOKEN_", "AWS_SECRET_ACCESS_KEY", "GITHUB_TOKEN", "claude_token_sara", "CLAUDE_TOKEN_SA RA", "CLAUDE_TOKEN_É"]) {
      expect(isClaudeSecretName(bad), bad).toBe(false);
    }
  });

  it("normalizes like GitHub does and suggests a name from a person", () => {
    expect(normalizeSecretName("  claude_token_sara ")).toBe("CLAUDE_TOKEN_SARA");
    expect(suggestSecretName("Sara El Amrani")).toBe("CLAUDE_TOKEN_SARA");
    expect(suggestSecretName("youssef.b@example.com")).toBe("CLAUDE_TOKEN_YOUSSEF");
    expect(isClaudeSecretName(suggestSecretName("Élodie"))).toBe(true);
    expect(isClaudeSecretName(suggestSecretName("@@@"))).toBe(true);
  });

  it("can never be mistaken for the token itself", () => {
    const token = "sk-ant-oat01-" + "A".repeat(40);
    expect(looksLikeClaudeCredential(token)).toBe(true);
    expect(isClaudeSecretName(normalizeSecretName(token))).toBe(false);
  });
});

describe("workflow files", () => {
  const build = renderBuildWorkflow({ appSlug: "buildswipe-test", appUrl: "https://buildswipe.test" });
  const qa = renderQaWorkflow({ appSlug: "buildswipe-test", appUrl: "https://buildswipe.test" });

  it("are valid YAML and carry their version", () => {
    for (const [text, kind] of [[build, "build"], [qa, "qa"]] as const) {
      expect(() => parse(text)).not.toThrow();
      expect(readWorkflowVersion(text, kind)).toBe(WORKFLOW_VERSION);
    }
    expect(readWorkflowVersion(build, "qa")).toBeNull();
    expect(readWorkflowVersion("name: something else", "build")).toBeNull();
  });

  it("only ever start on our request, with read-only access to the code", () => {
    for (const text of [build, qa]) {
      const workflow = parse(text) as { on: Record<string, unknown>; permissions: Record<string, string> };
      expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"]);
      expect(Object.values(workflow.permissions).every((level) => level === "read")).toBe(true);
    }
  });

  it("reads the Claude credential from the repository's secrets, never from an input", () => {
    const workflow = parse(build) as {
      on: { workflow_dispatch: { inputs: Record<string, unknown> } };
      jobs: Record<string, { "timeout-minutes": number; steps: Array<{ name?: string; uses?: string; with?: Record<string, string> }> }>;
    };
    // The inputs carry a mode, a reference, a queue name, the NAME of a secret and the token of that one run. Nothing else.
    expect(Object.keys(workflow.on.workflow_dispatch.inputs).sort()).toEqual(["claude_secret", "credential_mode", "group", "mode", "ref", "run_token"]);
    const job = workflow.jobs["claude-test"]!;
    expect(job["timeout-minutes"]).toBeLessThanOrEqual(5);
    const claude = job.steps.find((step) => step.uses?.startsWith("anthropics/claude-code-action@"))!;
    expect(claude.uses).toBe("anthropics/claude-code-action@v1");
    expect(claude.with!.claude_code_oauth_token).toContain("secrets[inputs.claude_secret]");
    expect(claude.with!.anthropic_api_key).toContain("secrets.ANTHROPIC_API_KEY");
    // Our App is a bot: the action refuses it unless listed.
    expect(claude.with!.allowed_bots).toBe("buildswipe-test[bot]");
    // The names of the steps are how a failed test is explained.
    const names = job.steps.map((step) => step.name);
    expect(names).toEqual(expect.arrayContaining([STEP.secretName, STEP.secretPresent, STEP.claude]));
    expect(names.indexOf(STEP.secretName)).toBeLessThan(names.indexOf(STEP.claude));
  });

  it("refuses an app name that could break out of the file", () => {
    expect(() => renderBuildWorkflow({ appSlug: 'x"\n  evil: true', appUrl: "https://buildswipe.test" })).toThrow();
  });

  it("describes the pull request with the fixed sections", () => {
    for (const heading of ["## Summary", "## What these files do", "## How to test", "## Watch out for"]) {
      expect(SETUP_PULL.body).toContain(heading);
    }
  });
});

describe("reading a finished test run", () => {
  const steps = (failed?: string) => [
    {
      conclusion: failed ? "failure" : "success",
      steps: [STEP.secretName, STEP.secretPresent, "Run actions/checkout@v6", STEP.claude].map((name) => ({
        name,
        conclusion: name === failed ? "failure" : "success",
      })),
    },
  ];

  it("is green only on success, and names the step that stopped it otherwise", () => {
    expect(interpretTestRun("success", steps())).toEqual({ status: "ok" });
    expect(interpretTestRun("failure", steps(STEP.secretName))).toEqual({ status: "failed", failure: "badSecretName" });
    expect(interpretTestRun("failure", steps(STEP.secretPresent))).toEqual({ status: "failed", failure: "secretMissing" });
    expect(interpretTestRun("failure", steps(STEP.claude))).toEqual({ status: "failed", failure: "claudeRejected" });
    expect(interpretTestRun("failure", steps("Run actions/checkout@v6"))).toEqual({ status: "failed", failure: "other" });
    expect(interpretTestRun("cancelled", [])).toEqual({ status: "failed", failure: "cancelled" });
    expect(interpretTestRun("timed_out", [])).toEqual({ status: "failed", failure: "timedOut" });
    expect(interpretTestRun(null, [])).toEqual({ status: "failed", failure: "other" });
  });
});

describe("connection checklist", () => {
  const current = { reachable: true, buildWorkflow: WORKFLOW_VERSION, qaWorkflow: WORKFLOW_VERSION, defaultBranchProtected: true };
  const state = (items: ReturnType<typeof buildChecklist>) => Object.fromEntries(items.map((item) => [item.key, item.state]));

  it("starts all red and ends ready", () => {
    const empty = buildChecklist({ facts: null, setupPullOpen: false, claudeOk: 0, previewHealthy: false });
    expect(state(empty)).toEqual({ app: "todo", workflows: "todo", claude: "todo", preview: "advice", branch: "advice" });
    expect(isReady(empty)).toBe(false);

    const done = buildChecklist({ facts: current, setupPullOpen: false, claudeOk: 1, previewHealthy: true });
    expect(state(done)).toEqual({ app: "done", workflows: "done", claude: "done", preview: "done", branch: "done" });
    expect(isReady(done)).toBe(true);
  });

  it("waits for the merge once the pull request is open, and never blocks on advice", () => {
    const missing = { ...current, buildWorkflow: null, qaWorkflow: null, defaultBranchProtected: false };
    expect(state(buildChecklist({ facts: missing, setupPullOpen: true, claudeOk: 1, previewHealthy: false })).workflows).toBe("waiting");
    const unprotected = buildChecklist({ facts: { ...current, defaultBranchProtected: false }, setupPullOpen: false, claudeOk: 1, previewHealthy: false });
    expect(state(unprotected).branch).toBe("advice");
    // No preview yet: requests still work, without preview or filmed QA.
    expect(state(unprotected).preview).toBe("advice");
    expect(isReady(unprotected)).toBe(true);
  });

  it("asks for an update when a workflow file is older than this version", () => {
    expect(workflowState({ buildWorkflow: WORKFLOW_VERSION, qaWorkflow: WORKFLOW_VERSION })).toBe("current");
    expect(workflowState({ buildWorkflow: WORKFLOW_VERSION - 1, qaWorkflow: WORKFLOW_VERSION })).toBe("outdated");
    expect(workflowState({ buildWorkflow: WORKFLOW_VERSION, qaWorkflow: null })).toBe("missing");
  });
});

describe("the GitHub App we ask GitHub to create", () => {
  it("asks for exactly the permissions justified one by one in docs/DECISIONS.md §4", () => {
    const decisions = readFileSync("docs/DECISIONS.md", "utf8");
    const section = decisions.slice(decisions.indexOf("## 4. Permissions de la GitHub App"));
    const documented = Object.fromEntries(
      [...section.matchAll(/^\| `([a-z_]+)` \| (read|write) \| ([^|]+) \|/gm)].map(([, name, level, why]) => {
        expect(why!.trim().length, name).toBeGreaterThan(30);
        return [name, level];
      }),
    );
    expect(documented).toEqual(APP_PERMISSIONS);
    for (const event of APP_EVENTS) expect(section).toContain(`\`${event}\``);
    // Never asked for, whatever a later change is tempted to add.
    for (const never of ["secrets", "administration", "members", "organization_secrets"]) {
      expect(Object.keys(APP_PERMISSIONS)).not.toContain(never);
    }
  });

  it("points every address at this deployment and stays private", () => {
    const manifest = buildAppManifest("https://buildswipe.example/");
    expect(manifest.hook_attributes.url).toBe("https://buildswipe.example/api/webhooks/github");
    expect(manifest.redirect_url).toBe("https://buildswipe.example/setup/github");
    expect(manifest.callback_urls).toEqual(["https://buildswipe.example/api/github/callback"]);
    expect(manifest.public).toBe(false);
    expect(manifest.request_oauth_on_install).toBe(true);
    expect(manifest.default_permissions).toEqual(APP_PERMISSIONS);
  });

  it("turns GitHub's answer into six single-line settings", () => {
    const lines = appEnvLines({
      id: 42,
      slug: "buildswipe",
      clientId: "Iv23li",
      clientSecret: "s3",
      webhookSecret: "w4",
      pem: "-----BEGIN RSA PRIVATE KEY-----\r\nAAA\nBBB\n-----END RSA PRIVATE KEY-----\n",
    });
    expect(lines.map((line) => line.name)).toEqual([
      "GITHUB_APP_ID",
      "GITHUB_APP_SLUG",
      "GITHUB_APP_CLIENT_ID",
      "GITHUB_APP_CLIENT_SECRET",
      "GITHUB_WEBHOOK_SECRET",
      "GITHUB_APP_PRIVATE_KEY",
    ]);
    for (const line of lines) expect(line.value).not.toMatch(/[\r\n]/);
    expect(lines.at(-1)!.value).toBe("-----BEGIN RSA PRIVATE KEY-----\\nAAA\\nBBB\\n-----END RSA PRIVATE KEY-----");
  });
});
