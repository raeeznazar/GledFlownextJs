"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { ChevronDown, Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dropdown, type DropdownItem } from "@/components/ui/Dropdown";
import { Modal } from "@/components/ui/Modal";
import { ImportReportView } from "@/components/features/transactions/ImportReportView";
import { useCan } from "@/hooks/use-can";
import {
  useDownloadImportTemplate,
  useImportTransactions,
  useValidateImport,
} from "@/hooks/use-transactions";
import { importFileError } from "@/services/transactions-service";

// The Dropdown renders its own button, so its content is styled to match the outline Button.
const TEMPLATE_TRIGGER_CLASS =
  "inline-flex h-10 items-center gap-2 rounded-[var(--radius-md)] border border-border-strong " +
  "bg-card px-4 text-button text-ink shadow-sm hover:bg-surface-100";

const MODAL_DESCRIPTION =
  "Upload an Excel file of income or expense rows. Nothing is saved until every row is valid.";

interface ImportTransactionsModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Bulk import in two steps: the chosen workbook is checked first (nothing is saved), then the
 * user confirms. The whole file is imported or none of it. Mount it only while open so each
 * visit starts empty.
 */
export function ImportTransactionsModal({ open, onClose }: ImportTransactionsModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  // One key per chosen file: a double click or a retry of the confirm cannot import twice.
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const can = useCan();
  const validateMutation = useValidateImport();
  const importMutation = useImportTransactions();
  const templateMutation = useDownloadImportTemplate();

  const report = validateMutation.data;
  const problem = fileError ?? validateMutation.error?.message ?? null;
  const canImport = report !== undefined && report.errorCount === 0 && report.validRows > 0;
  const chooseLabel = validateMutation.isPending ? "Checking…" : "Choose file";
  const importLabel = `Import ${report?.validRows ?? 0} transactions`;

  // One template per kind, because the columns differ; offer only the kinds the user may add.
  const templateItems: DropdownItem[] = [
    ...(can("expense:create")
      ? [{ label: "Expense template", onSelect: () => templateMutation.mutate("expense") }]
      : []),
    ...(can("transaction:create")
      ? [{ label: "Income template", onSelect: () => templateMutation.mutate("income") }]
      : []),
  ];

  const handleOpenPicker = () => inputRef.current?.click();

  const startValidation = (chosen: File) => {
    const error = importFileError(chosen);
    setFileError(error);
    if (error) return;
    const key = crypto.randomUUID();
    setFile(chosen);
    setIdempotencyKey(key);
    validateMutation.mutate({ file: chosen, dryRun: true, idempotencyKey: key });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (chosen) startValidation(chosen);
  };

  // Without preventDefault on dragover the browser refuses the drop (and opens the file instead).
  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!validateMutation.isPending) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    // Moving over a child element also fires dragleave; only react when really leaving the zone.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (validateMutation.isPending) return;
    const dropped = event.dataTransfer.files;
    if (dropped.length > 1) {
      setFileError("Drop one Excel file at a time.");
      return;
    }
    const chosen = dropped[0];
    if (chosen) startValidation(chosen);
  };

  const handleChooseAnother = () => {
    setFile(null);
    setFileError(null);
    validateMutation.reset();
    handleOpenPicker();
  };

  const handleImport = () => {
    if (!file || !canImport) return;
    importMutation.mutate({ file, dryRun: false, idempotencyKey }, { onSuccess: onClose });
  };

  const footer = report ? (
    <>
      <Button variant="ghost" onClick={handleChooseAnother} disabled={importMutation.isPending}>
        Choose another file
      </Button>
      <Button onClick={handleImport} disabled={!canImport} loading={importMutation.isPending}>
        {importLabel}
      </Button>
    </>
  ) : (
    <Button variant="ghost" onClick={onClose}>
      Cancel
    </Button>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Import transactions"
      description={MODAL_DESCRIPTION}
      footer={footer}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx"
        className="sr-only"
        aria-label="Excel file to import"
        onChange={handleFileChange}
      />

      <div className="flex flex-col gap-4" aria-live="polite">
        {report ? null : (
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`flex flex-col items-center gap-3 rounded-[var(--radius-md)] border border-dashed px-6 py-8 text-center transition-colors ${
              isDragging ? "border-brand bg-surface-100" : "border-border-strong"
            }`}
          >
            <FileSpreadsheet className="size-8 text-ink-faint" aria-hidden />
            <p className="text-body-sm text-ink-muted">
              {isDragging
                ? "Drop the file to check it."
                : "Drag and drop an .xlsx file here, or download the expense or income template so the columns match. Unknown categories, subcategories and customers are created for you."}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Dropdown
                align="left"
                label="Download a template"
                items={templateItems}
                trigger={
                  <span className={TEMPLATE_TRIGGER_CLASS}>
                    <Download className="size-4" aria-hidden />
                    {templateMutation.isPending ? "Preparing…" : "Download template"}
                    <ChevronDown className="size-4" aria-hidden />
                  </span>
                }
              />
              <Button
                leftIcon={<Upload className="size-4" />}
                loading={validateMutation.isPending}
                onClick={handleOpenPicker}
              >
                {chooseLabel}
              </Button>
            </div>
          </div>
        )}

        {problem ? (
          <p role="alert" className="text-body-sm text-danger">
            {problem}
          </p>
        ) : null}

        {file && report ? <ImportReportView fileName={file.name} report={report} /> : null}
      </div>
    </Modal>
  );
}
