"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { Status } from "@/components/ui/status";
import { ROLES, type Role } from "@/features/access/roles";
import { PageFrame, Rows, Section } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorSentence } from "./errors";

export type TeamMember = {
  membershipId: string;
  name: string | null;
  email: string;
  role: Role;
  isViewer: boolean;
};

export type TeamInvitation = { id: string; email: string; role: Role; expires: string };

type Notice =
  | { kind: "invited"; email: string; emailed: boolean }
  | { kind: "error"; message: string }
  | null;

/** Who is in the workspace. Admins also invite, change roles and remove; the server decides, not this screen. */
export function TeamScreen({
  slug,
  canManage,
  members,
  invitations,
  joinUrl,
}: {
  slug: string;
  canManage: boolean;
  members: TeamMember[];
  invitations: TeamInvitation[];
  joinUrl: string;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const run = (call: () => Promise<{ ok: boolean; error?: string }>) =>
    startTransition(async () => {
      const result = await call();
      setNotice(result.ok ? null : { kind: "error", message: errorSentence(result.error ?? "") });
      router.refresh();
    });

  return (
    <PageFrame
      title={m.team.title}
      action={
        canManage ? (
          <Button variant="primary" onClick={() => setInviting(true)} data-testid="invite-open">
            <UserPlus aria-hidden size={20} />
            {m.team.invite}
          </Button>
        ) : null
      }
    >
      {notice ? <TeamNotice notice={notice} joinUrl={joinUrl} /> : null}

      <Section title={m.team.members}>
        <Rows data-testid="members">
          {members.map((member) => {
            const label = member.name ?? member.email;
            return (
              <li key={member.membershipId} data-testid="member" data-member-id={member.membershipId} className="flex items-center gap-1.5 p-1.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {label}
                    {member.isViewer ? <span className="font-normal text-muted"> · {m.team.you}</span> : null}
                  </p>
                  <p className="truncate text-small text-muted">{member.email}</p>
                </div>
                {canManage ? (
                  <>
                    <Select
                      aria-label={m.team.changeRole(label)}
                      data-testid="member-role"
                      fit
                      value={member.role}
                      disabled={busy}
                      onChange={(event) => {
                        const role = event.target.value as Role;
                        run(() => api("PATCH", `/api/w/${slug}/members/${member.membershipId}`, { role }));
                      }}
                    >
                      {ROLES.map((role) => (
                        <option key={role} value={role}>
                          {m.roles[role]}
                        </option>
                      ))}
                    </Select>
                    <Button size="sm" variant="quiet" disabled={busy} onClick={() => setRemoving(member)} data-testid="member-remove">
                      {m.team.remove}
                    </Button>
                  </>
                ) : (
                  <p className="shrink-0 text-muted" data-testid="member-role-label">
                    {m.roles[member.role]}
                  </p>
                )}
              </li>
            );
          })}
        </Rows>
      </Section>

      {canManage && invitations.length > 0 ? (
        <Section title={m.team.pending}>
          <Rows data-testid="invitations">
            {invitations.map((invitation) => (
              <li key={invitation.id} data-testid="invitation" data-invitation-id={invitation.id} className="flex items-center gap-1.5 p-1.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{invitation.email}</p>
                  <p className="truncate text-small text-muted">
                    {m.roles[invitation.role]} · {m.team.expires(invitation.expires)}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={busy}
                  data-testid="invitation-revoke"
                  onClick={() => run(() => api("DELETE", `/api/w/${slug}/invitations/${invitation.id}`))}
                >
                  {m.team.revoke}
                </Button>
              </li>
            ))}
          </Rows>
        </Section>
      ) : null}

      <InviteSheet
        key={inviting ? "open" : "closed"}
        open={inviting}
        slug={slug}
        onOpenChange={setInviting}
        onInvited={(email, emailed) => {
          setInviting(false);
          setNotice({ kind: "invited", email, emailed });
          router.refresh();
        }}
      />

      <Sheet
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={removing ? m.team.removeTitle(removing.name ?? removing.email) : ""}
        description={m.team.removeBody}
      >
        <div className="grid grid-cols-2 gap-1">
          <Button onClick={() => setRemoving(null)}>{m.sheet.cancel}</Button>
          <Button
            variant="primary"
            data-testid="confirm-remove"
            onClick={() => {
              const target = removing;
              setRemoving(null);
              if (target) run(() => api("DELETE", `/api/w/${slug}/members/${target.membershipId}`));
            }}
          >
            {m.team.removeConfirm}
          </Button>
        </div>
      </Sheet>
    </PageFrame>
  );
}

function TeamNotice({ notice, joinUrl }: { notice: NonNullable<Notice>; joinUrl: string }) {
  const [copied, setCopied] = useState(false);
  if (notice.kind === "error") {
    return (
      <p role="alert" data-testid="team-error">
        <Status tone="negative">{notice.message}</Status>
      </p>
    );
  }
  return (
    <div role="status" data-testid="team-invited" className="flex flex-wrap items-center gap-1.5">
      <Status tone="positive" className="min-w-0 flex-1 font-normal">
        {notice.emailed ? m.team.invited.emailed(notice.email) : m.team.invited.saved(notice.email)}
      </Status>
      <Button
        size="sm"
        data-testid="copy-join-link"
        onClick={() => {
          void navigator.clipboard?.writeText(joinUrl).then(() => setCopied(true));
        }}
      >
        {copied ? m.team.invited.copied : m.team.invited.copy}
      </Button>
    </div>
  );
}

function InviteSheet({
  open,
  slug,
  onOpenChange,
  onInvited,
}: {
  open: boolean;
  slug: string;
  onOpenChange: (open: boolean) => void;
  onInvited: (email: string, emailed: boolean) => void;
}) {
  const emailRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("requester");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={m.team.inviteTitle}
      description={m.team.inviteBody}
      initialFocus={emailRef}
    >
      <form
        noValidate
        className="flex flex-col gap-2"
        onSubmit={async (event) => {
          event.preventDefault();
          if (sending) return;
          setSending(true);
          const result = await api<{ emailed: boolean }>("POST", `/api/w/${slug}/invitations`, { email, role });
          setSending(false);
          if (result.ok) onInvited(email.trim().toLowerCase(), result.emailed);
          else setError(errorSentence(result.error));
        }}
      >
        <Field label={m.team.emailLabel} error={error}>
          <Input
            ref={emailRef}
            type="email"
            name="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={m.team.emailPlaceholder}
            value={email}
            data-testid="invite-email"
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
            }}
          />
        </Field>
        <fieldset className="flex flex-col gap-0.5">
          <legend className="pb-0.5 text-small font-semibold">{m.team.roleLabel}</legend>
          {ROLES.map((option) => (
            <label
              key={option}
              className={cn(
                "flex cursor-pointer items-start gap-1.5 rounded-base border p-1.5",
                role === option ? "border-text" : "",
              )}
            >
              <input
                type="radio"
                name="role"
                value={option}
                checked={role === option}
                onChange={() => setRole(option)}
                data-testid={`invite-role-${option}`}
                className="mt-0.5 accent-text"
              />
              <span className="min-w-0">
                <span className="block font-semibold">{m.roles[option]}</span>
                <span className="block text-small text-muted">{m.roles.about[option]}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="grid grid-cols-2 gap-1">
          <Button onClick={() => onOpenChange(false)}>{m.sheet.cancel}</Button>
          <Button type="submit" variant="primary" disabled={sending} data-testid="invite-send">
            {m.team.send}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
