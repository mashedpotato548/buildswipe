"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { m } from "@/i18n";
import { cn } from "@/lib/cn";
import { REJECT_REASONS, type ChangedFile, type RejectReason } from "./types";

const NOTE_MAX = 2_000;

const fieldClass =
  "w-full resize-none rounded-base border bg-surface p-1.5 text-body text-text placeholder:text-muted";

/** The quick reasons, as a single-choice group. Shared with /design. */
export function ReasonChoices({
  value,
  onChange,
}: {
  value: RejectReason | undefined;
  onChange: (reason: RejectReason | undefined) => void;
}) {
  return (
    <div role="radiogroup" aria-label={m.reject.title} className="grid grid-cols-2 gap-1">
      {REJECT_REASONS.map((reason) => {
        const selected = value === reason;
        return (
          <button
            key={reason}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(selected ? undefined : reason)}
            className={cn(
              "flex h-6 items-center justify-center rounded-base border px-1 text-center text-small font-semibold transition-opacity active:opacity-60",
              selected ? "border-text bg-text text-bg" : "bg-surface text-text",
            )}
          >
            {m.reject.reasons[reason]}
          </button>
        );
      })}
    </div>
  );
}

/** Swipe left: a reason is required (quick choice and/or a note). */
export function RejectSheet({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: RejectReason | undefined, note: string) => void;
}) {
  const [reason, setReason] = useState<RejectReason | undefined>(undefined);
  const [note, setNote] = useState("");
  const [showError, setShowError] = useState(false);
  const noteId = useId();
  const errorId = useId();
  const valid = reason !== undefined || note.trim().length > 0;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={m.reject.title} description={m.reject.body}>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) {
            setShowError(true);
            return;
          }
          onConfirm(reason, note);
        }}
      >
        <ReasonChoices
          value={reason}
          onChange={(next) => {
            setReason(next);
            setShowError(false);
          }}
        />
        <div className="flex flex-col gap-0.5">
          <label htmlFor={noteId} className="text-small text-muted">
            {m.reject.detailLabel}
          </label>
          <textarea
            id={noteId}
            rows={2}
            maxLength={NOTE_MAX}
            value={note}
            placeholder={m.reject.detailPlaceholder}
            aria-describedby={showError ? errorId : undefined}
            onChange={(event) => {
              setNote(event.target.value);
              setShowError(false);
            }}
            className={fieldClass}
          />
        </div>
        {showError ? (
          <p id={errorId} role="alert" className="text-small text-negative">
            {m.reject.required}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-1">
          <Button onClick={() => onOpenChange(false)}>{m.sheet.cancel}</Button>
          <Button type="submit" variant="primary" data-testid="confirm-reject">
            {m.reject.confirm}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Swipe up: say what should change; the agent reworks the same pull request. */
export function ChangesSheet({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  const [showError, setShowError] = useState(false);
  const noteId = useId();
  const errorId = useId();
  const valid = note.trim().length > 0;
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={m.changes.title}
      description={m.changes.body}
      initialFocus={fieldRef}
    >
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) {
            setShowError(true);
            return;
          }
          onConfirm(note);
        }}
      >
        <div className="flex flex-col gap-0.5">
          <label htmlFor={noteId} className="text-small text-muted">
            {m.changes.label}
          </label>
          <textarea
            ref={fieldRef}
            id={noteId}
            rows={4}
            maxLength={NOTE_MAX}
            value={note}
            placeholder={m.changes.placeholder}
            aria-describedby={showError ? errorId : undefined}
            onChange={(event) => {
              setNote(event.target.value);
              setShowError(false);
            }}
            className={fieldClass}
          />
        </div>
        {showError ? (
          <p id={errorId} role="alert" className="text-small text-negative">
            {m.changes.required}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-1">
          <Button onClick={() => onOpenChange(false)}>{m.sheet.cancel}</Button>
          <Button type="submit" variant="primary" data-testid="confirm-changes">
            {m.changes.confirm}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

export function FileList({ files }: { files: ChangedFile[] }) {
  return (
    <ul className="flex flex-col">
      {files.map((file) => (
        <li key={file.path} className="flex items-baseline gap-1.5 border-b py-1 last:border-b-0">
          <span className="min-w-0 flex-1 break-all font-mono text-small">{file.path}</span>
          <span className="shrink-0 font-mono text-small text-muted">
            +{file.additions} −{file.deletions}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The unfolded part of a card: the list of changed files. */
export function FilesSheet({
  open,
  onOpenChange,
  files,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  files: ChangedFile[];
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={m.card.changedFiles}>
      <FileList files={files} />
    </Sheet>
  );
}
