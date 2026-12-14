import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelTransaction,
  createTransaction,
  deleteTransaction,
  fetchTransaction,
  fetchTransactions,
  downloadImportTemplate,
  importTransactions,
  editExpense,
  type CancelTransactionInput,
  type EditExpenseInput,
  type ImportTemplateKind,
  type TransactionQuery,
} from "@/services/transactions-service";
import { useToast } from "@/components/ui/toast";

export function useTransactions(query: TransactionQuery) {
  return useQuery({
    queryKey: ["transactions", query],
    queryFn: () => fetchTransactions(query),
    placeholderData: (prev) => prev,
  });
}

export function useTransaction(id: string | undefined) {
  return useQuery({
    queryKey: ["transactions", id],
    queryFn: () => fetchTransaction(id as string),
    enabled: Boolean(id),
  });
}

export function useCreateTransaction() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: createTransaction,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      show({ tone: "success", title: "Transaction added" });
    },
    onError: (error: Error) => {
      show({ tone: "danger", title: "Could not add transaction", description: error.message });
    },
  });
}

export function useEditExpense() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: EditExpenseInput }) => editExpense(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      show({ tone: "success", title: "Expense updated" });
    },
    onError: (error: Error) => {
      show({ tone: "danger", title: "Could not update expense", description: error.message });
    },
  });
}

export function useCancelTransaction() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CancelTransactionInput }) => cancelTransaction(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      show({ tone: "success", title: "Transaction cancelled" });
    },
    onError: (error: Error) => {
      show({ tone: "danger", title: "Could not cancel transaction", description: error.message });
    },
  });
}

export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: deleteTransaction,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      show({ tone: "info", title: "Transaction deleted" });
    },
    onError: (error: Error) => {
      show({ tone: "danger", title: "Delete failed", description: error.message });
    },
  });
}

/** Checks a workbook without saving anything; the result is shown for review. */
export function useValidateImport() {
  return useMutation({ mutationFn: importTransactions });
}

export function useImportTransactions() {
  const queryClient = useQueryClient();
  const { show } = useToast();
  return useMutation({
    mutationFn: importTransactions,
    onSuccess: (report) => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      if (report.newCategoryCount + report.newSubcategoryCount > 0) {
        queryClient.invalidateQueries({ queryKey: ["categories"] });
      }
      if (report.newCustomerCount > 0) {
        queryClient.invalidateQueries({ queryKey: ["customers"] });
      }
      show({ tone: "success", title: `Imported ${report.importedRows} transactions` });
    },
    onError: (error: Error) => {
      show({ tone: "danger", title: "Import failed", description: error.message });
    },
  });
}

export function useDownloadImportTemplate() {
  const { show } = useToast();
  return useMutation({
    mutationFn: (kind: ImportTemplateKind) => downloadImportTemplate(kind),
    onError: (error: Error) => {
      show({ tone: "danger", title: "Could not download the template", description: error.message });
    },
  });
}
