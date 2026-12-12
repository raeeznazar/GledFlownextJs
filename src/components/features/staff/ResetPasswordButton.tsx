"use client";

import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { useResetStaffPassword } from "@/hooks/use-staff";
import { generateTemporaryPassword } from "@/lib/temporary-password";

const COPIED_RESET_MS = 1500;

interface ResetPasswordButtonProps {
  userId: string;
  userName: string;
}

/**
 * Resets a user's password to a generated temporary one and shows it once. Passwords are
 * stored hashed, so the current one can never be shown; this is the way to get someone back in.
 */
export function ResetPasswordButton({ userId, userName }: ResetPasswordButtonProps) {
  const { ask, dialog } = useConfirmAction();
  const resetPassword = useResetStaffPassword();
  // Held only in this component's state while the dialog is open; never cached or persisted.
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  const handleReset = () =>
    ask({
      title: `Reset password for ${userName}?`,
      description:
        "They will be signed out everywhere and must choose a new password at next login. " +
        "The temporary password is shown once.",
      tone: "brand",
      run: (done) => {
        const password = generateTemporaryPassword();
        resetPassword.mutate(
          { id: userId, temporaryPassword: password },
          {
            onSuccess: () => setTemporaryPassword(password),
            onSettled: done,
          },
        );
      },
    });

  const handleCopy = async () => {
    if (!temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(temporaryPassword);
    } catch {
      // Clipboard access can be blocked; the password is still on screen to copy by hand.
      return;
    }
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), COPIED_RESET_MS);
  };

  const handleDone = () => {
    setTemporaryPassword(null);
    setIsCopied(false);
  };

  return (
    <>
      <Button
        variant="outline"
        leftIcon={<KeyRound className="size-4" />}
        disabled={resetPassword.isPending}
        onClick={handleReset}
      >
        Reset password
      </Button>
      {dialog}
      <Modal
        open={temporaryPassword !== null}
        onClose={handleDone}
        title="Temporary password"
        description={`Share this with ${userName} now. It will not be shown again.`}
        size="sm"
        footer={
          <Button className="flex-1" onClick={handleDone}>
            Done
          </Button>
        }
      >
        <div className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-border bg-surface-100 px-4 py-3">
          <code className="select-all font-mono text-body text-ink">{temporaryPassword}</code>
          <Button
            variant="outline"
            size="sm"
            leftIcon={isCopied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            onClick={handleCopy}
          >
            {isCopied ? "Copied" : "Copy"}
          </Button>
        </div>
      </Modal>
    </>
  );
}
