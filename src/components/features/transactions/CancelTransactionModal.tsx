"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Label } from "@/components/ui/Label";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/shadcn-textarea";
import { useCancelTransaction } from "@/hooks/use-transactions";

/** Mirrors the API's reason bounds (`MIN_REASON_LENGTH` / `MAX_REASON_LENGTH`). */
const MIN_REASON_LENGTH = 3;
const MAX_REASON_LENGTH = 500;

interface CancelTransactionModalProps {
  transactionId: string;
  referenceNo: string;
  version: number;
  onClose: () => void;
}

/** Asks for the mandatory reason, then cancels. Mount it only while open so the reason resets. */
export function CancelTransactionModal({ transactionId, referenceNo, version, onClose }: CancelTransactionModalProps) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const cancel = useCancelTransaction();

  const handleSubmit = () => {
    const trimmed = reason.trim();
    if (trimmed.length < MIN_REASON_LENGTH) {
      setError(`Enter a reason (at least ${MIN_REASON_LENGTH} characters)`);
      return;
    }
    cancel.mutate({ id: transactionId, input: { reason: trimmed, version } }, { onSuccess: onClose });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Cancel transaction"
      description={`${referenceNo} will be marked as cancelled. It is kept for the record and cannot be undone.`}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Keep transaction
          </Button>
          <Button variant="danger" loading={cancel.isPending} onClick={handleSubmit}>
            Cancel transaction
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="cancel-transaction-reason">Reason</Label>
        <Textarea
          id="cancel-transaction-reason"
          value={reason}
          maxLength={MAX_REASON_LENGTH}
          aria-invalid={Boolean(error)}
          onChange={(event) => {
            setReason(event.target.value);
            setError("");
          }}
        />
        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </div>
    </Modal>
  );
}
