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
