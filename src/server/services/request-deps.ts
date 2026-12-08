import "server-only";
import { getDiffSummarizer } from "../ai/diff-summarizer";
import { getSpecWriter } from "../ai/spec-writer";
import { getEmailSender } from "../email";
import { appSecret, appUrl } from "../env";
import { getGitHub } from "../github";
import { getPushTransport } from "../push-transport";
import { getSandboxProvider } from "../sandbox";
import { getStorage } from "../storage";
import type { RequestDeps } from "./requests";

/** The outside services a request needs, as this deployment has them. Each may be missing: requests then work with less. */
export function requestDeps(): RequestDeps {
  return {
    // Without APP_SECRET no run token can be signed, so no run can be started.
    github: appSecret() ? getGitHub() : null,
    sandbox: getSandboxProvider(),
    storage: getStorage(),
    ai: getSpecWriter(),
    summarizer: getDiffSummarizer(),
    push: getPushTransport(),
    email: getEmailSender(),
    appUrl: appUrl(),
  };
}
