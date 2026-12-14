import { Badge } from "@/components/ui/Badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
} from "@/components/ui/Table";
import type { ImportReport } from "@/services/transactions-service";

import { NewMasterDataSummary } from "./NewMasterDataSummary";

interface ImportReportViewProps {
  fileName: string;
  report: ImportReport;
}

/** The result of checking a workbook: counts, then every problem found with its row and column. */
export function ImportReportView({ fileName, report }: ImportReportViewProps) {
  const hiddenErrors = report.errorCount - report.errors.length;
  const hasErrors = report.errorCount > 0;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body-sm text-ink-muted">
        <span className="font-semibold text-ink">{fileName}</span>: {report.totalRows} rows checked
      </p>
      <div className="flex flex-wrap gap-2">
        <Badge tone="success">{report.validRows} ready</Badge>
        <Badge tone="info">{report.incomeRows} income</Badge>
        <Badge tone="warning">{report.expenseRows} expense</Badge>
        {hasErrors ? <Badge tone="danger">{report.errorCount} problems</Badge> : null}
      </div>

      <NewMasterDataSummary report={report} />

      {hasErrors ? (
        <>
          <p role="alert" className="text-body-sm text-danger">
            Fix these in your file and choose it again. Nothing has been saved.
          </p>
          <div className="max-h-64 overflow-auto rounded-[var(--radius-md)] border border-border">
            <Table>
              <TableHead>
                <TableRow>
                  <TableHeadCell className="w-[70px]">Row</TableHeadCell>
                  <TableHeadCell className="w-[140px]">Column</TableHeadCell>
                  <TableHeadCell>Problem</TableHeadCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {report.errors.map((error) => (
                  <TableRow key={`${error.row}:${error.column}:${error.code}:${error.message}`}>
                    <TableCell>{error.row}</TableCell>
                    <TableCell className="text-ink-muted">{error.column ?? "—"}</TableCell>
                    <TableCell>{error.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {hiddenErrors > 0 ? (
            <p className="text-caption text-ink-muted">…and {hiddenErrors} more problems.</p>
          ) : null}
        </>
      ) : (
        <p role="status" className="text-body-sm text-success">
          Every row is valid. Review the counts, then import.
        </p>
      )}
    </div>
  );
}
