"use client";

import { useState, type ReactElement } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

export interface ConfirmRequest {
  title: string;
  description?: string;
  /** Red "Yes" for destructive actions, brand "Yes" otherwise. */
  tone?: "danger" | "brand";
  /** Runs when the user answers Yes; call `done` when the action has finished (success or not). */
  run: (done: () => void) => void;
}

interface ConfirmAction {
  /** Opens a Yes / No dialog; nothing happens until the user answers Yes. */
  ask: (request: ConfirmRequest) => void;
  dialog: ReactElement;
}

/** Yes / No confirmation shared by every category action. Render `dialog` once per page. */
export function useConfirmAction(): ConfirmAction {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setRequest(null);
    setBusy(false);
  };

  const dialog = (
    <ConfirmDialog
      open={request !== null}
      title={request?.title ?? ""}
      description={request?.description}
      tone={request?.tone ?? "danger"}
      confirmLabel="Yes"
      cancelLabel="No"
      loading={busy}
      onClose={close}
      onConfirm={() => {
        setBusy(true);
        request?.run(close);
      }}
    />
  );

  return { ask: setRequest, dialog };
}
