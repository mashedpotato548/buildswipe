"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { buildAppManifest } from "@/features/github/manifest";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { EnvLines } from "./key-generator";

const t = m.setup.github;
const STATE_KEY = "buildswipe.github-app-state";

/**
 * "Create the GitHub App": posts the App's description to GitHub, where the
 * deployer confirms. GitHub then returns them to /setup/github.
 */
export function CreateGitHubApp({ githubUrl }: { githubUrl: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState("");
  const [manifest, setManifest] = useState("");

  const submit = () => {
    const value = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    // Remembered in this browser only: the return page refuses a visit it did not start.
    sessionStorage.setItem(STATE_KEY, value);
    setState(value);
    setManifest(JSON.stringify(buildAppManifest(window.location.origin)));
  };
  useEffect(() => {
    if (state && manifest) form.current?.submit();
  }, [state, manifest]);

  return (
    <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2.5">
      <div>
        <h2 className="text-title font-semibold">{t.title}</h2>
        <p className="text-muted">{t.body}</p>
      </div>
      <p className="text-small text-muted">{t.permissions}</p>
      <form ref={form} method="post" action={`${githubUrl}/settings/apps/new?state=${state}`}>
        <input type="hidden" name="manifest" value={manifest} />
        <Button onClick={submit} data-testid="create-github-app">
          {t.create}
        </Button>
      </form>
    </div>
  );
}

type Result = { kind: "working" } | { kind: "failed" } | { kind: "done"; lines: { name: string; value: string }[] };

/** Where GitHub sends the deployer back: shows the new App's settings, once. */
export function GitHubAppResult() {
  const [result, setResult] = useState<Result>({ kind: "working" });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const query = new URLSearchParams(window.location.search);
    const code = query.get("code");
    const expected = sessionStorage.getItem(STATE_KEY);
    sessionStorage.removeItem(STATE_KEY);
    // Keep the one-time code out of the address bar and the history.
    window.history.replaceState(null, "", window.location.pathname);
    if (!code || !expected || query.get("state") !== expected) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-time read of the URL after mount
      setResult({ kind: "failed" });
      return;
    }
    void api<{ lines: { name: string; value: string }[] }>("POST", "/api/setup/github-app", { code }).then((answer) =>
      setResult(answer.ok ? { kind: "done", lines: answer.lines } : { kind: "failed" }),
    );
  }, []);

  return (
    <div className="flex flex-col gap-1.5 rounded-base border bg-surface p-2.5" data-testid="github-app-result" data-state={result.kind}>
      {result.kind === "working" ? <Status tone="neutral">{t.working}</Status> : null}
      {result.kind === "failed" ? <Status tone="negative">{t.failed}</Status> : null}
      {result.kind === "done" ? (
        <>
          <div>
            <h2 className="text-title font-semibold">{t.doneTitle}</h2>
            <p className="text-muted">{t.doneBody}</p>
          </div>
          <EnvLines lines={result.lines} />
        </>
      ) : null}
      <div>
        <Link href="/setup" className={buttonClass("quiet", "sm")}>
          {t.backToSetup}
        </Link>
      </div>
    </div>
  );
}
