"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import type { Role } from "@/features/access/roles";
import { WORKSPACE_NAME_MAX } from "@/features/access/validate";
import { Rows, Section } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { errorSentence } from "./errors";

export type Received = { id: string; orgName: string; role: Role };

/** First screen after sign-in for someone with no workspace: join one, or create one. */
export function WelcomeScreen({ invitations }: { invitations: Received[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const invited = invitations.length > 0;

  const go = (slug: string) => {
    // New members start where notifications are turned on.
    router.push(`/w/${slug}/settings`);
    router.refresh();
  };

  const join = async (id: string) => {
    setBusy(true);
    const result = await api<{ slug: string }>("POST", `/api/invitations/${id}/accept`);
    if (result.ok) return go(result.slug);
    setBusy(false);
    setError(errorSentence(result.error));
  };

  return (
    <>
      <h1 className="text-display font-semibold">{m.welcome.title}</h1>

      {invited ? (
        <Section title={m.welcome.invitations}>
          <Rows data-testid="received-invitations">
            {invitations.map((invitation, index) => (
              <li key={invitation.id} className="flex items-center gap-1.5 p-1.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{invitation.orgName}</p>
                  <p className="text-small text-muted">{m.welcome.invitedAs(m.roles[invitation.role])}</p>
                </div>
                <Button
                  variant={index === 0 ? "primary" : "secondary"}
                  disabled={busy}
                  onClick={() => void join(invitation.id)}
                  data-testid="join"
                >
                  {m.welcome.join}
                </Button>
              </li>
            ))}
          </Rows>
        </Section>
      ) : null}

      <Section title={invited ? m.welcome.or : m.welcome.createTitle}>
        <form
          noValidate
          className="flex flex-col gap-1.5"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            const result = await api<{ slug: string }>("POST", "/api/orgs", { name });
            if (result.ok) return go(result.slug);
            setBusy(false);
            setError(errorSentence(result.error));
          }}
        >
          <Field label={m.welcome.nameLabel} hint={m.welcome.createBody} error={error}>
            <Input
              name="name"
              autoComplete="organization"
              maxLength={WORKSPACE_NAME_MAX}
              placeholder={m.welcome.namePlaceholder}
              value={name}
              data-testid="workspace-name-input"
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <Button
            type="submit"
            variant={invited ? "secondary" : "primary"}
            disabled={busy || name.trim().length < 2}
            data-testid="create-workspace"
          >
            {m.welcome.create}
          </Button>
        </form>
      </Section>
    </>
  );
}
