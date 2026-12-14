import type { ImportReport } from "@/services/transactions-service";

interface NewMasterDataSummaryProps {
  report: ImportReport;
}

/** What the file introduces (categories, subcategories, customers); created with the import. */
export function NewMasterDataSummary({ report }: NewMasterDataSummaryProps) {
  const { newCategories, newSubcategories, newCustomers, dryRun } = report;
  const total = report.newCategoryCount + report.newSubcategoryCount + report.newCustomerCount;
  if (total === 0) {
    return null;
  }
  const listed = newCategories.length + newSubcategories.length + newCustomers.length;
  return (
    <div className="rounded-[var(--radius-md)] border border-border p-3 text-body-sm">
      <p className="font-semibold text-ink">
        {dryRun ? "Will be created" : "Created"}: {report.newCategoryCount} categories,{" "}
        {report.newSubcategoryCount} subcategories, {report.newCustomerCount} customers
      </p>
      <ul className="mt-1 list-disc pl-5 text-ink-muted">
        {newCategories.map((name) => (
          <li key={`c:${name}`}>{name}</li>
        ))}
        {newSubcategories.map((name) => (
          <li key={`s:${name}`}>{name}</li>
        ))}
        {newCustomers.map((name) => (
          <li key={`u:${name}`}>Customer: {name}</li>
        ))}
      </ul>
      {total > listed ? (
        <p className="mt-1 text-caption text-ink-muted">…and {total - listed} more.</p>
      ) : null}
    </div>
  );
}
