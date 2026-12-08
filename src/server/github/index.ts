import "server-only";
import { githubApp } from "../env";
import { AppError } from "../errors";
import { createGitHub, type GitHub } from "./client";

/** The GitHub client of this deployment, or a "not configured" refusal. */
export function requireGitHub(): GitHub {
  const config = githubApp();
  if (!config) throw new AppError("notConfigured");
  return createGitHub(config);
}

/** The same, or `null`: for screens that still work, with less, before GitHub is set up. */
export function getGitHub(): GitHub | null {
  const config = githubApp();
  return config ? createGitHub(config) : null;
}
