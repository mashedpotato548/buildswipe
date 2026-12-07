import { API_KEY_SECRET, CLAUDE_SECRET_PREFIX } from "./secret-name";

/**
 * The two workflow files BuildSwipe adds to a customer's repository. They are
 * generated here, proposed through a pull request, and only ever started by
 * our GitHub App. The Claude credential is read from the repository's own
 * secrets inside GitHub Actions: it never reaches BuildSwipe.
 *
 * Bump WORKFLOW_VERSION whenever a file changes: the connection checklist
 * then asks the Admin to merge an update.
 */
export const WORKFLOW_VERSION = 1;

export const BUILD_WORKFLOW_FILE = "buildswipe-build.yml";
export const QA_WORKFLOW_FILE = "buildswipe-qa.yml";
export const workflowPath = (file: string) => `.github/workflows/${file}`;

export const SETUP_BRANCH = `buildswipe/setup-v${WORKFLOW_VERSION}`;

/** Step names are read back from GitHub to explain a failed test: keep them in sync with run-result.ts. */
export const STEP = {
  secretName: "Check the secret name",
  secretPresent: "Check the secret exists",
  claude: "Ask Claude to answer",
} as const;

const marker = (kind: "build" | "qa", version: number) => `# buildswipe-workflow: ${kind} v${version}`;

/** The version written in a workflow file, or null when it is not one of ours. */
export function readWorkflowVersion(text: string, kind: "build" | "qa"): number | null {
  const match = new RegExp(`^# buildswipe-workflow: ${kind} v(\\d+)\\s*$`, "m").exec(text);
  return match ? Number(match[1]) : null;
}

const HEADER = `# Added by BuildSwipe. Please do not edit: the next setup pull request would overwrite your changes.
# Nothing here runs on its own. Each run is started by the BuildSwipe GitHub App.
# The Claude credential is read from this repository's Actions secrets and never leaves GitHub Actions.`;

/**
 * `appSlug` is the URL name of our GitHub App. The Claude action refuses runs
 * started by a bot unless that bot is listed in `allowed_bots`.
 */
export function renderBuildWorkflow(input: { appSlug: string }): string {
  if (!/^[a-z0-9-]+$/i.test(input.appSlug)) throw new Error("Unexpected GitHub App slug.");
  return `${HEADER}
${marker("build", WORKFLOW_VERSION)}

name: BuildSwipe build
run-name: BuildSwipe \${{ inputs.mode }} \${{ inputs.ref }}

on:
  workflow_dispatch:
    inputs:
      mode:
        description: What to run
        required: true
        type: choice
        options:
          - test
      ref:
        description: BuildSwipe reference of this run
        required: true
        type: string
      credential_mode:
        description: Where the Claude credential comes from
        required: true
        type: choice
        options:
          - subscription
          - api_key
      claude_secret:
        description: Name of the secret holding the member's Claude token (subscription mode)
        required: false
        type: string
        default: ""

permissions:
  contents: read

concurrency:
  group: buildswipe-\${{ inputs.mode }}-\${{ inputs.ref }}
  cancel-in-progress: false

jobs:
  claude-test:
    name: Claude connection test
    if: inputs.mode == 'test'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: ${STEP.secretName}
        env:
          CREDENTIAL_MODE: \${{ inputs.credential_mode }}
          CLAUDE_SECRET: \${{ inputs.claude_secret }}
        run: |
          if [ "$CREDENTIAL_MODE" = "subscription" ]; then
            case "$CLAUDE_SECRET" in
              ${CLAUDE_SECRET_PREFIX}*) ;;
              *) echo "::error::The secret name must start with ${CLAUDE_SECRET_PREFIX}"; exit 1 ;;
            esac
          fi

      - name: ${STEP.secretPresent}
        env:
          HAS_CREDENTIAL: \${{ (inputs.credential_mode == 'api_key' && secrets.${API_KEY_SECRET} != '') || (inputs.credential_mode == 'subscription' && secrets[inputs.claude_secret] != '') }}
        run: |
          if [ "$HAS_CREDENTIAL" != "true" ]; then
            echo "::error::This repository has no Actions secret with that name."
            exit 1
          fi

      - uses: actions/checkout@v6
        with:
          persist-credentials: false

      - name: ${STEP.claude}
        uses: anthropics/claude-code-action@v1
        with:
          prompt: Reply with the single word OK. Do not use any tool.
          claude_code_oauth_token: \${{ inputs.credential_mode == 'subscription' && secrets[inputs.claude_secret] || '' }}
          anthropic_api_key: \${{ inputs.credential_mode == 'api_key' && secrets.${API_KEY_SECRET} || '' }}
          github_token: \${{ github.token }}
          allowed_bots: "${input.appSlug}[bot]"
          claude_args: --max-turns 1
`;
}

/** Version 1 only reserves the file; filmed QA arrives with a later version. */
export function renderQaWorkflow(): string {
  return `${HEADER}
${marker("qa", WORKFLOW_VERSION)}

name: BuildSwipe QA
run-name: BuildSwipe QA \${{ inputs.ref }}

on:
  workflow_dispatch:
    inputs:
      ref:
        description: BuildSwipe reference of this run
        required: true
        type: string

permissions: {}

jobs:
  placeholder:
    name: Not available yet
    runs-on: ubuntu-latest
    timeout-minutes: 2
    steps:
      - run: echo "Filmed QA is added by a later BuildSwipe setup pull request."
`;
}

export const SETUP_PULL = {
  title: "Set up BuildSwipe workflows",
  commit: (file: string) => `Add ${workflowPath(file)}`,
  body: `This pull request was opened by BuildSwipe at the request of a workspace Admin.

## Summary

It adds two GitHub Actions workflow files that let BuildSwipe run its coding agent and its QA agent inside this repository:

- \`${workflowPath(BUILD_WORKFLOW_FILE)}\`
- \`${workflowPath(QA_WORKFLOW_FILE)}\`

## What these files do

- They run only when the BuildSwipe GitHub App starts them. Nothing runs on push, on a schedule or on pull requests.
- The Claude credential is read from this repository's Actions secrets. It is never sent to BuildSwipe.
- In this version the build workflow only contains a connection test ("Run a test" in BuildSwipe). It changes no file.

## How to test

Merge this pull request, then open "Connect Claude" in BuildSwipe and press "Run a test".

## Watch out for

Please do not edit these files by hand: a later setup pull request from BuildSwipe would overwrite the change.
`,
} as const;
