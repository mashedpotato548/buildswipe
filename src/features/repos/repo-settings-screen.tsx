"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { DEFAULT_PROTECTED } from "@/features/requests/protected";
import { PageFrame, Section } from "@/features/shell/page-frame";
import { m } from "@/i18n";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { MAX_DIFF_LINES, MERGE_METHODS, MIN_DIFF_LINES, QA_NOTES_MAX, readPatterns, type MergeMethod } from "./settings";

const t = m.repoSettings;

export type RepoSettingsScreenView = {
  id: string;
  fullName: string;
  protectedPaths: string[];
  alwaysProtected: string[];
  detected: string[];
  maxDiffLines: number;
  mergeMethod: MergeMethod;
  qaEnabled: boolean;
  qaNotes: string;
  validatorIds: string[] | null;
  reviewers: { id: string; name: string | null; email: string; role: "admin" | "validator" | "requester" }[];
};

const choice = "flex cursor-pointer items-start gap-1.5 rounded-base border bg-surface p-1.5";

/**
 * The rules of one repository (PROMPT_MVP §6.10). The screen only helps to
 * fill them in: the server checks the Admin role and every value again.
 */
export function RepoSettingsScreen({ slug, initial }: { slug: string; initial: RepoSettingsScreenView }) {
  const [patterns, setPatterns] = useState(initial.protectedPaths.join("\n"));
  const [detected, setDetected] = useState(initial.detected);
  const [lines, setLines] = useState(String(initial.maxDiffLines));
  const [method, setMethod] = useState<MergeMethod>(initial.mergeMethod);
  const [everyone, setEveryone] = useState(initial.validatorIds === null);
  const [chosen, setChosen] = useState<string[]>(initial.validatorIds ?? []);
  const [qa, setQa] = useState(initial.qaEnabled);
  const [notes, setNotes] = useState(initial.qaNotes);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const touch = () => {
    setSaved(false);
    setError(null);
  };
  const add = (pattern: string) => {
    touch();
    setPatterns((current) => (current.trim().length > 0 ? `${current.trimEnd()}\n${pattern}` : pattern));
    setDetected((current) => current.filter((item) => item !== pattern));
  };
  const toggle = (id: string) => {
    touch();
    setChosen((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  const save = () => {
    const read = readPatterns(patterns.split("\n"));
    if (!read.ok) return setError(t.errors.pattern(read.bad));
    const maxDiffLines = Number(lines);
    if (!Number.isInteger(maxDiffLines) || maxDiffLines < MIN_DIFF_LINES || maxDiffLines > MAX_DIFF_LINES) return setError(t.size.range(MIN_DIFF_LINES, MAX_DIFF_LINES));
    if (!everyone && chosen.length === 0) return setError(t.validators.none);
    startTransition(async () => {
      const result = await api("PATCH", `/api/w/${slug}/repos/${initial.id}`, {
        protectedPaths: read.patterns,
        maxDiffLines,
        mergeMethod: method,
        qaEnabled: qa,
        qaNotes: notes,
        validatorIds: everyone ? null : chosen,
      });
      setSaved(result.ok);
      setError(result.ok ? null : result.error === "invalid" ? t.errors.invalid : t.errors.generic);
    });
  };

  return (
    <PageFrame title={t.title}>
      <Link href={`/w/${slug}/repos/${initial.id}`} className="-mt-2 inline-flex items-center gap-0.5 self-start text-small text-muted" data-testid="rules-back">
        <ChevronLeft aria-hidden size={16} />
        <span className="break-all font-mono">{initial.fullName}</span>
      </Link>

      <Section title={t.protected.title}>
        <p className="text-muted">{t.protected.body}</p>
        <Field label={t.protected.label}>
          <Textarea
            rows={8}
            className="font-mono text-small"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={patterns}
            data-testid="rules-patterns"
            onChange={(event) => {
              touch();
              setPatterns(event.target.value);
            }}
          />
        </Field>
        <p className="text-small text-muted">
          {t.protected.always} <span className="font-mono">{initial.alwaysProtected.join("  ")}</span>
        </p>
        {detected.length > 0 ? (
          <div className="flex flex-col gap-1 rounded-base border bg-surface p-1.5" data-testid="rules-detected">
            <div>
              <p className="font-semibold">{t.protected.detected}</p>
              <p className="text-small text-muted">{t.protected.detectedBody}</p>
            </div>
            <ul className="flex flex-col gap-0.5">
              {detected.map((pattern) => (
                <li key={pattern} className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 break-all font-mono text-small">{pattern}</span>
                  <Button size="sm" onClick={() => add(pattern)} data-testid="rules-add-detected">
                    {t.protected.add}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <button
          type="button"
          className="self-start text-small text-muted underline underline-offset-4"
          data-testid="rules-defaults"
          onClick={() => {
            touch();
            setPatterns(DEFAULT_PROTECTED.join("\n"));
            setDetected(initial.detected);
          }}
        >
          {t.protected.reset}
        </button>
      </Section>

      <Section title={t.size.title}>
        <p className="text-muted">{t.size.body}</p>
        <Field label={t.size.label} hint={t.size.range(MIN_DIFF_LINES, MAX_DIFF_LINES)}>
          <Input
            type="number"
            inputMode="numeric"
            min={MIN_DIFF_LINES}
            max={MAX_DIFF_LINES}
            step={50}
            value={lines}
            data-testid="rules-lines"
            onChange={(event) => {
              touch();
              setLines(event.target.value);
            }}
          />
        </Field>
      </Section>

      <Section title={t.merge.title}>
        <Field label={t.merge.body}>
          <Select
            value={method}
            data-testid="rules-method"
            onChange={(event) => {
              touch();
              setMethod(event.target.value as MergeMethod);
            }}
          >
            {MERGE_METHODS.map((option) => (
              <option key={option} value={option}>
                {t.merge.methods[option]}
              </option>
            ))}
          </Select>
        </Field>
      </Section>

      <Section title={t.validators.title}>
        <p className="text-muted">{t.validators.body}</p>
        <fieldset className="flex flex-col gap-0.5">
          <legend className="sr-only">{t.validators.title}</legend>
          <label className={cn(choice, everyone ? "border-text" : "")}>
            <input
              type="radio"
              name="validators"
              className="mt-0.5 accent-text"
              checked={everyone}
              data-testid="rules-everyone"
              onChange={() => {
                touch();
                setEveryone(true);
              }}
            />
            <span className="min-w-0">
              <span className="block font-semibold">{t.validators.everyone}</span>
              <span className="block text-small text-muted">{t.validators.everyoneBody}</span>
            </span>
          </label>
          <label className={cn(choice, everyone ? "" : "border-text")}>
            <input
              type="radio"
              name="validators"
              className="mt-0.5 accent-text"
              checked={!everyone}
              data-testid="rules-chosen"
              onChange={() => {
                touch();
                setEveryone(false);
              }}
            />
            <span className="block font-semibold">{t.validators.chosen}</span>
          </label>
        </fieldset>
        {everyone ? null : (
          <ul className="divide-y rounded-base border bg-surface" data-testid="rules-reviewers">
            {initial.reviewers.map((reviewer) => (
              <li key={reviewer.id}>
                <label className="flex cursor-pointer items-center gap-1.5 p-1.5">
                  <input
                    type="checkbox"
                    className="size-2.5 accent-text"
                    checked={chosen.includes(reviewer.id)}
                    data-testid="rules-reviewer"
                    data-email={reviewer.email}
                    onChange={() => toggle(reviewer.id)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{reviewer.name ?? reviewer.email}</span>
                    <span className="block text-small text-muted">{m.roles[reviewer.role]}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t.qa.title}>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            className="size-2.5 accent-text"
            checked={qa}
            data-testid="rules-qa"
            onChange={(event) => {
              touch();
              setQa(event.target.checked);
            }}
          />
          <span className="min-w-0 flex-1 font-semibold">{t.qa.toggle}</span>
        </label>
        {qa ? (
          <Field label={t.qa.notesLabel} hint={t.qa.notesBody}>
            <Textarea
              rows={3}
              maxLength={QA_NOTES_MAX}
              value={notes}
              data-testid="rules-qa-notes"
              onChange={(event) => {
                touch();
                setNotes(event.target.value);
              }}
            />
          </Field>
        ) : null}
      </Section>

      {error ? (
        <p role="alert" className="text-negative" data-testid="rules-error">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-1.5">
        <Button variant="primary" disabled={busy} onClick={save} data-testid="rules-save">
          {busy ? t.saving : t.save}
        </Button>
        {saved ? (
          <p role="status" className="text-small text-muted" data-testid="rules-saved">
            {t.saved}
          </p>
        ) : null}
      </div>
    </PageFrame>
  );
}
