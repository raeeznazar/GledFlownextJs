"use client";

import { useParams, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { TransactionDetails } from "@/components/features/transactions/TransactionDetails";

export default function TransactionDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const goBack = () => router.push("/transactions");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to transactions"
          className="flex size-9 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-100 hover:text-ink"
        >
          <ArrowLeft className="size-5" />
        </button>
        <h1 className="text-h1 text-ink">Transaction details</h1>
      </div>
      <TransactionDetails transactionId={params.id} onBack={goBack} />
    </div>
  );
}
