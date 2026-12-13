"use client";
// A submit button that says what it is doing while its form waits on the server. It is disabled while the form is
// pending, so a slow action does not look like nothing happened. It must sit inside the form it submits.
import type { ComponentProps, ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "./ui/button";

type ButtonVariant = ComponentProps<typeof Button>["variant"];

export function PendingSubmit({
  idle,
  pending,
  variant,
  native,
  className,
}: {
  idle: ReactNode;
  pending: string;
  variant?: ButtonVariant;
  /** Render a plain button with the given classes, for the forms that keep their own styling. */
  native?: boolean;
  className?: string;
}) {
  const { pending: busy } = useFormStatus();
  if (native) {
    return (
      <button type="submit" className={className} disabled={busy} aria-busy={busy || undefined}>
        {busy ? pending : idle}
      </button>
    );
  }
  return (
    <Button type="submit" variant={variant} disabled={busy} aria-busy={busy || undefined}>
      {busy ? pending : idle}
    </Button>
  );
}
