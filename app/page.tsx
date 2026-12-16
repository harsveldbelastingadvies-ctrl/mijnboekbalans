"use client";
import { formatDutchDate, formatDutchTimestamp } from "./lib/dutch-date";
import { DutchDateInput } from "./components/dutch-date-input";
import { WorkspaceHistoryPanel } from "./components/workspace-history-panel";
import { SpreadsheetInvoiceImport } from "./components/spreadsheet-invoice-import";
import { SalesInvoicePanel } from "./components/sales-invoice-panel";
import type { SalesInvoiceDraft, IssuedSalesInvoice, InvoiceParty } from "./lib/issued-sales-invoices";
import { PurchaseVatFields } from "./components/purchase-vat-fields";
import { InvoiceEntrySummary } from "./components/invoice-entry-summary";
import type { BankReconciliationInput } from "./components/bank-payment-panel";
import { reconcileBankPayments, unlinkBankPayment, type BankStatement } from "./lib/bank-reconciliation";
import { spreadsheetDate, type SpreadsheetEntry } from "./lib/spreadsheet-invoices";
import { WorkspaceSync, WorkspaceSaveError, preserveBrowserCache, browserRecoveryCopies, browserCacheKey, recoveryPrefix, type SyncState } from "./lib/workspace-sync";

import {
  ChangeEvent,
  Children,
  FormEvent,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { buildTableReportPdf, appendReportFonts, reportTextWidth, reportPdfText, escapeReportPdfText, type PdfTableSection } from "./lib/table-pdf";
import { buildModernPayslipPdf } from "./lib/payslip-pdf";

import { getNextInvoiceNumber, hasDuplicateSalesInvoice, isValidInvoiceSequence } from "./lib/invoice-numbering";

import { EmployeePayrollPanel } from "./components/employee-payroll-panel";
import { markEmployeeSalaryPaid, employeeExpenseEntry, employeePayslipSections, type EmployeeSalary, type EmployeeDraft } from "./lib/employee-payroll";

import { PayrollTaxPanel, RcPanel, WkrPanel } from "./components/finance-panels";
import { companyCashAmount, operatingEntries, vatEntries, monthEnd, monthLabel, syncDeclarationEntries, type AccountingEntryFields, type PayrollDeclaration, type WkrSettings, type FinanceSection } from "./lib/payroll-accounting";

import { VatPeriodField } from "./components/vat-period-field";
import { filterVatPeriod, filterVatMonth, getVatDate, isDeferredVat, resolveVatDate, vatDateError, deferredVatError } from "./lib/vat-period";

import { InternationalVatReport } from "./components/international-vat-report";
import { resolveSalesInvoiceLines, salesInvoiceLinesError, salesInvoiceTotals } from "./lib/sales-invoice-lines";
import { InternationalVatFields } from "./components/international-vat-fields";
import { isTaxableSalesTurnover, buildInternationalVat, dutchVat, emptySalesVat, invoicedVat, isForeignVat, salesVatDetails, salesVatOptions, toSalesVatDraft, usesDutchSalesVat, type SalesVatDraft } from "./lib/international-vat";

import { ExpenseTaxTool } from "./components/expense-tax-tool";
import { deductibleExpenseVat, expenseCents, expenseTaxError, expenseTaxOptions, expenseTaxPreview, isRestaurant, prepareExpenseTaxLines, type ExpenseTaxRule } from "./lib/expense-tax";

import { RelationPicker } from "./components/relation-picker";
import { ContactFields } from "./components/contact-fields";
import { QuickContactDialog } from "./components/quick-contact-dialog";
import { contactKind, contactKindLabel, contactTypeLabel, createContact, emptyContact, toContactDraft, type Contact, type ContactDraft, type ContactRole } from "./lib/contacts";
import { ClientWorkspace, type ClientDetails } from "./components/client-workspace";
import { DocumentsPanel } from "./components/documents-panel";
import { FilingWorkspace } from "./components/filing-workspace";
import { uploadAdministrationDocument, downloadAdministrationDocument } from "./lib/documents";
import type { FilingDossier, FilingSnapshot } from "./lib/filing-workspace";

type EntryType = "income" | "expense";
type EntryStatus = "paid" | "open";
type LoanInterestType = "manual" | "nominal" | "effective";
type ZvwContributionType = "dga_contribution" | "employer_levy";
type TabKey =
  | "salesInvoices"
  | "clients"
  | "documents"
  | "filings"
  | "overview"
  | "entries"
  | "invoices"
  | "payroll"
  | "employeePayroll"
  | "payrollTax"
  | "wkr"
  | "rc"
  | "questions"
  | "checks"
  | "reports"
  | "contacts"
  | "settings";
type PeriodKey = "year" | "q1" | "q2" | "q3" | "q4";
type WorkspaceState = "checking" | "setup" | "locked" | "unlocked";

type Entry = AccountingEntryFields & {
  taxPeriod?: string;
  reviewNote?: string;
  transferKind?: TransferKind;
  transferOriginal?: Entry;
  issuedInvoiceId?: string;
  bankPayments?: Array<{ transactionId: string; date: string; amount: number; vatAmount: number }>;
  bankPaymentIds?: string[];
  invoiceVatAmount?: number;
  id: string;
  date: string;
  vatDate?: string;
  invoiceNumber?: string;
  description: string;
  relation: string;
  category: string;
  type: EntryType;
  amount: number;
  vatRate: number;
  status: EntryStatus;
  paidDate?: string;
  depreciationYears?: 5 | 10;
  financingPrincipal?: number;
  financingInterest?: number;
  loanInterestType?: LoanInterestType;
  loanAnnualRate?: number;
  loanBalanceBeforePayment?: number;
  nonDeductibleAmount?: number;
  nonDeductibleNote?: string;
  salaryRecordId?: string;
};

type SalaryRecord = EmployeeSalary;

type PayrollEmployee = {
  id: string;
  name: string;
  birthDate: string;
  postalCode: string;
  houseNumber: string;
  houseAddition: string;
  address: string;
};

type VatDeductionSettings = {
  enabled: boolean;
  taxableTurnover: number;
  exemptTurnover: number;
  manualPercent?: number;
};

type InvoiceVatLine = {
  salesVat?: SalesVatDraft;
  id: string;
  category: string;
  amount: string;
  vatRate: string;
};

type InvoiceDraft = {
  purchaseVat?: "nl_reverse" | "";
  administrationId?: string;
  documentId?: string;
  expenseTaxRule?: ExpenseTaxRule;
  inputVatBlocked?: boolean;
  nonDeductibleAmount?: string;
  nonDeductibleNote?: string;
  receiptGross?: string;
  salesVat?: SalesVatDraft;
  vatDate?: string;
  id: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  createdAt: string;
  source: "UBL/XML" | "AI-herkenning" | "slim gelezen" | "handmatig";
  confidence: number;
  note: string;
  invoiceNumber: string;
  date: string;
  description: string;
  relation: string;
  type: EntryType;
  category: string;
  amount: string;
  vatRate: string;
  vatLines: InvoiceVatLine[];
  status: EntryStatus;
  paidDate: string;
  selected: boolean;
};

type Administration = {
  issuedSalesInvoices?: IssuedSalesInvoice[];
  salesInvoiceDraft?: SalesInvoiceDraft;
  salesInvoiceIssuer?: InvoiceParty;
  salesInvoiceClosing?: string;
  bankStatements?: BankStatement[];
  email?: string;
  phone?: string;
  address?: string;
  vatTargets?: Record<string, number>;
  filingDossiers?: FilingDossier[];
  id: string;
  name: string;
  owner: string;
  kvk: string;
  vatNumber: string;
  wageTaxNumber?: string;
  fiscalYear: number;
  payrollDeclarations?: PayrollDeclaration[];
  wkrSettingsByYear?: Record<string, WkrSettings>;
  nextInvoiceNumber?: string;
  autoInvoiceNumbering?: boolean;
  iban: string;
  entries: Entry[];
  contacts: Contact[];
  payrollEmployees?: PayrollEmployee[];
  employeePayrollDrafts?: EmployeeDraft[];
  salaries?: SalaryRecord[];
  vatDeduction?: VatDeductionSettings;
};

type Summary = ReturnType<typeof calculateTotals>;

type WorkspaceProfile = {
  workspaceName: string;
  email: string;
  createdAt: string;
  updatedAt: string;
};

type WorkspaceResponse = {
  configured?: boolean;
  profile?: WorkspaceProfile;
  administrations?: Administration[];
  error?: string;
  code?: string;
  revision?: string;
};

type ProfitLossStatement = ReturnType<typeof buildProfitLossStatement>;
type VatOverview = ReturnType<typeof buildVatOverview>;
type MonthlySpendableOverview = ReturnType<typeof buildMonthlySpendableOverview>;

const storageKey = browserCacheKey;

const periodOptions: Array<{ key: PeriodKey; label: string; file: string }> = [
  { key: "year", label: "Hele boekjaar", file: "boekjaar" },
  { key: "q1", label: "Kwartaal 1", file: "kwartaal-1" },
  { key: "q2", label: "Kwartaal 2", file: "kwartaal-2" },
  { key: "q3", label: "Kwartaal 3", file: "kwartaal-3" },
  { key: "q4", label: "Kwartaal 4", file: "kwartaal-4" },
];

const money = new Intl.NumberFormat("nl-NL", {
  style: "currency",
  currency: "EUR",
});

const zvwContributionByYear: Record<
  number,
  Record<ZvwContributionType, { rate: number; maxAnnualIncome: number; label: string; shortLabel: string }>
> = {
  2026: {
    dga_contribution: {
      rate: 0.0485,
      maxAnnualIncome: 79409,
      label: "DGA niet verzekerd werknemersverzekeringen - bijdrage Zvw",
      shortLabel: "Bijdrage Zvw DGA",
    },
    employer_levy: {
      rate: 0.061,
      maxAnnualIncome: 79409,
      label: "DGA verzekerd / werknemer - werkgeversheffing Zvw",
      shortLabel: "Werkgeversheffing Zvw",
    },
  },
};

const zvwContributionOptions: Array<{ value: ZvwContributionType; label: string }> = [
  {
    value: "dga_contribution",
    label: "DGA niet verzekerd - bijdrage Zvw",
  },
  {
    value: "employer_levy",
    label: "DGA verzekerd / werknemer - werkgeversheffing Zvw",
  },
];

const laborTaxCreditByYear: Record<
  number,
  Array<{ max: number; base: number; rate: number; excessFrom: number }>
> = {
  2026: [
    { max: 11965, base: 0, rate: 0.08324, excessFrom: 0 },
    { max: 25845, base: 996, rate: 0.31009, excessFrom: 11965 },
    { max: 45592, base: 5300, rate: 0.0195, excessFrom: 25845 },
    { max: 132920, base: 5685, rate: -0.0651, excessFrom: 45592 },
  ],
  2025: [
    { max: 12169, base: 0, rate: 0.08053, excessFrom: 0 },
    { max: 26288, base: 980, rate: 0.3003, excessFrom: 12169 },
    { max: 43071, base: 5220, rate: 0.02258, excessFrom: 26288 },
    { max: 129078, base: 5599, rate: -0.0651, excessFrom: 43071 },
  ],
};

const today = new Date().toISOString().slice(0, 10);

const loanCategory = "Leningen";
const dgaSalaryCategory = "DGA-salaris";

const entryCategories: Record<EntryType, string[]> = {
  income: [
    "Omzet diensten",
    "Omzet producten",
    "Abonnementen",
    "Overige inkomsten",
  ],
  expense: [
    "Inkoop",
    "Uitbesteed werk",
    "Managementvergoeding",
    dgaSalaryCategory,
    "Personeelskosten WKR",
    "Werkgeverslasten loonheffingen",
    "Investeringen",
    loanCategory,
    "Software",
    "Kantoorkosten",
    "Auto- en transportkosten",
    "Brandstofkosten machines en materieel",
    "Huisvestingskosten",
    "Reiskosten",
    "Marketing",
    "Administratiekosten",
    "Bankkosten",
    "Representatiekosten",
    "Telefoonkosten",
    "Verzekeringen",
    "Overige kosten",
  ],
};

const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const starterData: Administration[] = [
  {
    id: "admin-1",
    name: "Rustige Boekhouding BV",
    owner: "Sanne de Vries",
    kvk: "87342110",
    vatNumber: "NL812345678B01",
    fiscalYear: 2026,
    iban: "NL91 ABNA 0417 1643 00",
    payrollEmployees: [
      {
        id: "employee-1",
        name: "Sanne de Vries",
        birthDate: "1982-04-12",
        postalCode: "1011 AA",
        houseNumber: "12",
        houseAddition: "",
        address: "Havenstraat 12, 1011 AA Amsterdam",
      },
    ],
    salaries: [
      {
        id: "salary-1",
        employeeId: "employee-1",
        employeeName: "Sanne de Vries",
        period: "2026-07",
        grossSalary: 4200,
        wageTax: 1460,
        netSalary: 2740,
        employerHealthContribution: 203.7,
        zvwContributionType: "dga_contribution",
        status: "open",
        paymentDate: "2026-07-25",
      },
    ],
    contacts: [
      {
        id: "contact-1",
        name: "Studio Noorderlicht",
        email: "facturen@noorderlicht.nl",
        address: "Havenstraat 12, 1011 AA Amsterdam",
        kvk: "74201864",
        type: "customer",
      },
      {
        id: "contact-2",
        name: "Office Depot",
        email: "administratie@officedepot.nl",
        address: "Kantoorweg 8, 3542 AD Utrecht",
        kvk: "30124578",
        type: "supplier",
      },
    ],
    entries: [
      {
        id: "entry-1",
        date: "2026-07-01",
        description: "Consultancy juni",
        relation: "Studio Noorderlicht",
        category: "Omzet diensten",
        type: "income",
        amount: 2450,
        vatRate: 21,
        status: "paid",
      },
      {
        id: "entry-2",
        date: "2026-07-02",
        description: "Boekhoudpakket",
        relation: "Softwareleverancier",
        category: "Software",
        type: "expense",
        amount: 89,
        vatRate: 21,
        status: "open",
      },
      {
        id: "entry-3",
        date: "2026-07-04",
        description: "Kantoorartikelen",
        relation: "Office Depot",
        category: "Kantoorkosten",
        type: "expense",
        amount: 132.5,
        vatRate: 21,
        status: "paid",
      },
    ],
  },
];

const emptyEntry = {
  purchaseVat: "" as "nl_reverse" | "",
  expenseTaxRule: "standard" as ExpenseTaxRule,
  inputVatBlocked: false,
  salesVat: { ...emptySalesVat },
  vatDate: "",
  date: today,
  invoiceNumber: "",
  description: "",
  relation: "",
  type: "income" as EntryType,
  category: entryCategories.income[0],
  amount: "",
  amountInclVat: "",
  vatRate: "21",
  vatLines: [createInvoiceVatLine(entryCategories.expense[0], "", "21")],
  status: "paid" as EntryStatus,
  paidDate: "",
  depreciationYears: "none",
  financingPrincipal: "",
  financingInterest: "",
  loanInterestType: "manual" as LoanInterestType,
  loanAnnualRate: "",
  loanBalanceBeforePayment: "",
  nonDeductibleAmount: "",
  nonDeductibleNote: "",
  paymentMethod: "company",
  rcDga: "",
  wkrType: "none",
  wkrValue: "",
};

const emptySalary = {
  employeeId: "",
  employeeName: "",
  period: today.slice(0, 7),
  grossSalary: "",
  wageTax: "",
  netSalary: "",
  employerHealthContribution: "",
  zvwContributionType: "dga_contribution" as ZvwContributionType,
  status: "open" as EntryStatus,
  paymentDate: today,
};

const emptyPayrollEmployee = {
  name: "",
  birthDate: "",
  postalCode: "",
  houseNumber: "",
  houseAddition: "",
  address: "",
};

function normalizeSearchText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseDecimal(value: string) {
  const normalized = value
    .replace(/\s/g, "")
    .replace(/\.(?=\d{3}(?:[,.]|$))/g, "")
    .replace(",", ".");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

function formatDecimalInput(value: number) {
  return value.toFixed(2).replace(".", ",");
}

function roundCents(value: number) {
  return Math.round(value * 100) / 100;
}

function calculateExclusiveAmountInput(amountInclVat: string, vatRate: string) {
  const inclusiveAmount = parseAmountInput(amountInclVat);
  const rate = Number(vatRate);
  if (inclusiveAmount === null || !Number.isFinite(rate)) return "";
  return formatDecimalInput(roundCents(inclusiveAmount / (1 + rate / 100)));
}

function calculateInclusiveAmountInput(amountExVat: string, vatRate: string) {
  const exclusiveAmount = parseAmountInput(amountExVat);
  const rate = Number(vatRate);
  if (exclusiveAmount === null || !Number.isFinite(rate)) return "";
  return formatDecimalInput(roundCents(exclusiveAmount * (1 + rate / 100)));
}

function normalizeZvwContributionType(value: unknown): ZvwContributionType {
  return value === "employer_levy" ? "employer_levy" : "dga_contribution";
}

function getZvwContributionSettings(fiscalYear: number, type: ZvwContributionType) {
  const yearSettings = zvwContributionByYear[fiscalYear] ?? zvwContributionByYear[2026];
  return yearSettings[type];
}

function calculateZvwContribution(
  grossMonthlySalary: number,
  fiscalYear: number,
  type: ZvwContributionType,
) {
  const settings = getZvwContributionSettings(fiscalYear, type);
  if (!Number.isFinite(grossMonthlySalary) || grossMonthlySalary <= 0) return 0;
  const monthlyMaximum = settings.maxAnnualIncome / 12;
  return roundCents(Math.min(grossMonthlySalary, monthlyMaximum) * settings.rate);
}

function getZvwRateLabel(fiscalYear: number, type: ZvwContributionType) {
  const settings = getZvwContributionSettings(fiscalYear, type);
  return `${(settings.rate * 100).toLocaleString("nl-NL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function getZvwShortLabel(type: ZvwContributionType) {
  return getZvwContributionSettings(2026, type).shortLabel;
}

function isValidBookingAmount(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value !== 0;
}

function parseAmountInput(value: string) {
  return parseDecimal(value.toString());
}

function parseOptionalAmountInput(value: string) {
  const amount = parseAmountInput(value);
  return amount !== null && Number.isFinite(amount) && amount !== 0
    ? amount
    : undefined;
}

function calculateFinancingTotalInput(principalInput: string, interestInput: string) {
  const principal = parseAmountInput(principalInput) ?? 0;
  const interest = parseAmountInput(interestInput) ?? 0;
  const total = principal + interest;
  return total !== 0 ? formatDecimalInput(roundCents(total)) : "";
}

function calculateLoanInterest(
  paymentAmount: number,
  balanceBeforePayment: number,
  annualRatePercent: number,
  interestType: LoanInterestType,
) {
  if (
    interestType === "manual" ||
    !Number.isFinite(paymentAmount) ||
    !Number.isFinite(balanceBeforePayment) ||
    !Number.isFinite(annualRatePercent) ||
    paymentAmount <= 0 ||
    balanceBeforePayment <= 0 ||
    annualRatePercent <= 0
  ) {
    return null;
  }

  const annualRate = annualRatePercent / 100;
  const monthlyRate =
    interestType === "effective"
      ? Math.pow(1 + annualRate, 1 / 12) - 1
      : annualRate / 12;
  const interest = roundCents(balanceBeforePayment * monthlyRate);
  return Math.min(paymentAmount, Math.max(0, interest));
}

function getEntryVatAmount(entry: Entry) {
  return invoicedVat(entry);
}

function getEntryTotalInclVat(entry: Entry) {
  return entry.amount + getEntryVatAmount(entry);
}

function getEntryProfitLossAmount(entry: Entry) {
  if (entry.balanceOnly) return 0;
  if (entry.type !== "expense") return entry.amount;
  if (entry.category !== loanCategory) return entry.amount;
  if (typeof entry.financingInterest === "number") return entry.financingInterest;
  if (typeof entry.financingPrincipal === "number") {
    return roundCents(entry.amount - entry.financingPrincipal);
  }
  return entry.amount;
}

function sourceLooksLikeCreditInvoice(source: string) {
  return /\b(credit(?:factuur|nota)?|creditnota|creditfactuur|credit\s+invoice|refund)\b/i.test(source);
}

function findDateCandidate(source: string) {
  const iso = source.match(/\b(20\d{2})[-_/ .](0?[1-9]|1[0-2])[-_/ .](0?[1-9]|[12]\d|3[01])\b/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }

  const dutch = source.match(/\b(0?[1-9]|[12]\d|3[01])[-_/ .](0?[1-9]|1[0-2])[-_/ .](20\d{2})\b/);
  if (dutch) {
    return `${dutch[3]}-${dutch[2].padStart(2, "0")}-${dutch[1].padStart(2, "0")}`;
  }

  return today;
}

function findInvoiceNumber(source: string) {
  const match =
    source.match(/(?:factuur(?:nummer)?|invoice|inv|nr\.?)\s*[:#-]?\s*([a-z0-9-]{3,})/i) ??
    source.match(/\bfactuur\s+([0-9]{4}[-/][0-9]{3,})\b/i);
  return match?.[1]?.toUpperCase() ?? "";
}

function findVatRate(source: string) {
  const normalized = source.toLowerCase();
  if (normalized.includes("btw verlegd") || normalized.includes("vrijgesteld")) return "0";
  const rate = source.match(/\b(21|9|0)\s*%/);
  return rate?.[1] ?? "21";
}

function findAmountCandidate(source: string, vatRate: string) {
  const lines = source.split(/\n| {2,}/).map((line) => line.trim()).filter(Boolean);
  const exactExVatLine = lines.find((line) =>
    /(subtotaal|bedrag\s+excl|excl\.?\s*btw|grondslag|netto|subtotal)/i.test(line) &&
    !/(btw|vat)\s*€?\s*\d+[,.]\d{2}/i.test(line) &&
    /\d+[,.]\d{2}/.test(line),
  );
  const totalLine = lines.find((line) =>
    /(totaal|te betalen|factuurbedrag|amount due|total)/i.test(line) &&
    /\d+[,.]\d{2}/.test(line),
  );
  const labeledLine = exactExVatLine || totalLine;
  const candidateSource = labeledLine || source;
  const matches = Array.from(candidateSource.matchAll(/(?:eur|€)?\s*(-?\d{1,3}(?:[.\s]\d{3})*[,.]\d{2}|-?\d+[,.]\d{2})/gi));
  const amounts = matches
    .map((match) => parseDecimal(match[1]))
    .filter((amount): amount is number => isValidBookingAmount(amount));
  if (!amounts.length) return "";

  const largestAmount = amounts.reduce((largest, amount) =>
    Math.abs(amount) > Math.abs(largest) ? amount : largest,
  );
  const rate = Number(vatRate);
  const hasInclusiveHint = /(incl\.?\s*btw|te betalen|totaal|amount due|total)/i.test(candidateSource);
  const hasExclusiveHint = /(excl\.?\s*btw|subtotaal|grondslag)/i.test(candidateSource);
  const exclusiveAmountRaw =
    hasInclusiveHint && !hasExclusiveHint && rate > 0
      ? largestAmount / (1 + rate / 100)
      : largestAmount;
  const exclusiveAmount =
    sourceLooksLikeCreditInvoice(source) && exclusiveAmountRaw > 0
      ? -exclusiveAmountRaw
      : exclusiveAmountRaw;

  return formatDecimalInput(exclusiveAmount);
}

function getValidInvoiceVatLines(draft: InvoiceDraft) {
  return draft.vatLines
    .map((line) => ({
      ...line,
      parsedAmount: parseAmountInput(line.amount),
      parsedVatRate: Number(line.vatRate),
    }))
    .filter(
      (line): line is InvoiceVatLine & { parsedAmount: number; parsedVatRate: number } =>
        isValidBookingAmount(line.parsedAmount) && Number.isFinite(line.parsedVatRate),
    );
}

function salesDraftLines(draft: Pick<InvoiceDraft, "vatLines" | "amount" | "vatRate" | "salesVat">) {
  return draft.vatLines.length > 1 ? draft.vatLines.map((line) => ({ amount: parseAmountInput(line.amount) ?? NaN, vatRate: Number(line.vatRate), salesVat: line.salesVat })) : [{ amount: parseAmountInput(draft.amount) ?? NaN, vatRate: Number(draft.vatRate), salesVat: draft.salesVat }];
}

function invoiceExpenseTax(draft: InvoiceDraft, deductionPercent: number) {
  const split = draft.vatLines.length > 1;
  const base = split ? calculateInvoiceVatLineTotal(draft.vatLines) : parseAmountInput(draft.amount) ?? 0;
  const gross = draft.purchaseVat === "nl_reverse" ? formatDecimalInput(base) : draft.receiptGross ?? calculateInclusiveAmountInput(draft.amount, draft.vatRate);
  const vat = draft.purchaseVat === "nl_reverse" && !split ? expenseCents(base * Number(draft.vatRate) / 100) : split ? draft.vatLines.reduce((sum, line) => sum + expenseCents((parseAmountInput(line.amount) ?? 0) * Number(line.vatRate) / 100), 0) : expenseCents((parseAmountInput(gross) ?? base * (1 + Number(draft.vatRate) / 100)) - base);
  const rule = draft.expenseTaxRule ?? "standard";
  const manual = draft.nonDeductibleAmount?.trim() ? parseAmountInput(draft.nonDeductibleAmount) ?? NaN : 0;
  const preview = expenseTaxPreview(base, vat, rule, draft.inputVatBlocked, manual, deductionPercent, draft.purchaseVat === "nl_reverse");
  return { base, vat, gross, rule, error: draft.purchaseVat === "nl_reverse" && (draft.vatLines.length > 1 ? draft.vatLines.some(l => !["9", "21"].includes(l.vatRate)) : !["9", "21"].includes(draft.vatRate)) ? "Kies 21% of 9% als rekentarief voor verlegde btw." : draft.purchaseVat === "nl_reverse" && resolveVatDate("expense", draft.date, draft.vatDate, Number(draft.date.slice(0,4)), "year") !== draft.date ? "Kies de factuurdatum als btw-datum voor naar je cliënt verlegde btw." : expenseTaxError(rule, base, draft.nonDeductibleNote ?? "", manual, preview.cost) };
}

function calculateInvoiceVatLineTotal(lines: InvoiceVatLine[]) {
  return lines.reduce((total, line) => {
    const amount = parseAmountInput(line.amount);
    return isValidBookingAmount(amount) ? total + amount : total;
  }, 0);
}

function calculateInvoiceVatLineInclusiveTotal(lines: InvoiceVatLine[]) {
  return lines.reduce((total, line) => {
    const amount = parseAmountInput(line.amount);
    const rate = Number(line.vatRate);
    return isValidBookingAmount(amount) && Number.isFinite(rate)
      ? total + amount * (1 + rate / 100)
      : total;
  }, 0);
}

function getEntryAmountClass(entry: Entry) {
  const signedAmount = entry.type === "income" ? entry.amount : -entry.amount;
  return signedAmount >= 0 ? "amount-positive" : "amount-negative";
}

function formatSignedEntryAmount(entry: Entry) {
  const signedAmount = entry.type === "income" ? entry.amount : -entry.amount;
  const prefix = signedAmount >= 0 ? "+" : "-";
  return `${prefix} ${money.format(Math.abs(signedAmount))}`;
}

function formatEntryProcessing(entry: Entry) {
  const parts: string[] = [];
  if (entry.type === "expense" && entry.purchaseVat === "nl_reverse") parts.push(`Btw verlegd naar cliënt (2a): ${money.format(dutchVat(entry))}`);
  if (entry.type === "income" && entry.salesVat) {
    parts.push(`${entry.salesVat.country} · ${salesVatOptions.find(([key]) => key === entry.salesVat?.treatment)?.[1] ?? entry.salesVat.treatment}`);
    if (entry.salesVat.customerVatId) parts.push(entry.salesVat.customerVatId);
    if (entry.salesVat.serviceDate) parts.push(`Dienst geleverd ${formatDutchDate(entry.salesVat.serviceDate)}`);
    if (isForeignVat(entry.salesVat.treatment)) parts.push(`Buitenlandse btw ${money.format(entry.salesVat.foreignVatAmount)}`);
    if (entry.salesVat.evidence) parts.push(entry.salesVat.evidence);
  }
  if (getVatDate(entry) !== entry.date) parts.push(`Btw-datum ${formatDutchDate(getVatDate(entry))}`);
  if (entry.balanceOnly) parts.push("Balanspost; geen omzet, kosten of btw");
  if (entry.rcDga) parts.push(`Rekening-courant ${entry.rcDga}`);
  if (entry.wkrType) parts.push(entry.wkrType === "free" ? "WKR vrije ruimte" : entry.wkrType === "exempt" ? "WKR gericht vrijgesteld" : "WKR nihilwaardering");
  if (entry.payrollDeclarationId) parts.push("Via aangifte loonheffingen");
  if (entry.category === loanCategory) {
    parts.push(`Balans ${money.format(entry.financingPrincipal ?? 0)}`);
    parts.push(`Rente W&V ${money.format(getEntryProfitLossAmount(entry))}`);
    if (entry.loanInterestType && entry.loanInterestType !== "manual" && entry.loanAnnualRate) {
      parts.push(`${entry.loanInterestType === "effective" ? "effectief" : "nominaal"} ${entry.loanAnnualRate}%`);
    }
  }
  if (entry.expenseTaxRule && entry.expenseTaxRule !== "standard") parts.push(expenseTaxOptions.find(([key]) => key === entry.expenseTaxRule)?.[1] || "Fiscale kostencorrectie");
  if (entry.inputVatBlocked || isRestaurant(entry.expenseTaxRule)) parts.push("Btw volledig niet aftrekbaar");
  if (entry.nonDeductibleAmount) {
    parts.push(`Fiscaal bijtellen ${money.format(entry.nonDeductibleAmount)}`);
  }
  if (entry.depreciationYears) {
    parts.push(`${entry.depreciationYears} jaar afschrijving`);
  }
  if (entry.salaryRecordId) {
    parts.push("Salarisboeking");
  }
  return parts.length ? parts.join(" · ") : "-";
}

function createInvoiceVatLine(
  category: string,
  amount = "",
  vatRate = "21",
): InvoiceVatLine {
  return {
    id: uid(),
    category,
    amount,
    vatRate,
  };
}

function inferInvoiceType(source: string, fileName: string): EntryType {
  const normalized = normalizeSearchText(`${fileName} ${source}`);
  if (/\b(verkoop|sales|debiteur|outgoing|omzet|inkomsten)\b/.test(normalized)) return "income";
  if (/\b(inkoop|purchase|supplier|leverancier|bon|receipt|kosten|uitgaven)\b/.test(normalized)) return "expense";
  return "expense";
}

function inferRelation(source: string, contacts: Contact[]) {
  const normalized = normalizeSearchText(source);
  const match = contacts.find((contact) => normalized.includes(normalizeSearchText(contact.name)));
  return match?.name ?? "";
}

function normalizeBusinessId(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function textOf(element: Element | null | undefined) {
  return element?.textContent?.trim() ?? "";
}

function childByLocalName(element: Element | null | undefined, localName: string) {
  if (!element) return null;
  return Array.from(element.children).find((child) => child.localName === localName) ?? null;
}

function childText(element: Element | null | undefined, localName: string) {
  return textOf(childByLocalName(element, localName));
}

function descendantsByLocalName(element: Element | Document | null | undefined, localName: string) {
  if (!element) return [];
  return Array.from(element.getElementsByTagName("*")).filter((child) => child.localName === localName);
}

function firstDescendant(element: Element | Document | null | undefined, localName: string) {
  return descendantsByLocalName(element, localName)[0] ?? null;
}

function firstDescendantText(element: Element | Document | null | undefined, localName: string) {
  return textOf(firstDescendant(element, localName));
}

function descendantTextPath(element: Element | Document | null | undefined, path: string[]) {
  let current: Element | null = element instanceof Document ? element.documentElement : element ?? null;
  for (const part of path) {
    current = firstDescendant(current, part);
    if (!current) return "";
  }
  return textOf(current);
}

function parseXmlDecimal(value: string) {
  return parseDecimal(value.replace(".", ","));
}

function parseUblVatRate(value: string, allowForeign = false): string {
  const rate = Number(value);
  if (allowForeign && Number.isFinite(rate) && rate >= 0 && rate <= 100) return String(rate);
  if (Math.abs(rate - 9) < 0.01) return "9";
  if (Math.abs(rate) < 0.01) return "0";
  return "21";
}

function partyName(partyWrapper: Element | null) {
  const party = firstDescendant(partyWrapper, "Party") ?? partyWrapper;
  return (
    descendantTextPath(party, ["PartyName", "Name"]) ||
    descendantTextPath(party, ["PartyLegalEntity", "RegistrationName"]) ||
    firstDescendantText(party, "Name")
  );
}

function partyIdentifiers(partyWrapper: Element | null) {
  const party = firstDescendant(partyWrapper, "Party") ?? partyWrapper;
  return descendantsByLocalName(party, "CompanyID")
    .map((element) => textOf(element))
    .filter(Boolean);
}

function partyMatchesAdministration(
  partyWrapper: Element | null,
  partyNameValue: string,
  administration: Administration,
) {
  const adminIds = [administration.kvk, administration.vatNumber]
    .map(normalizeBusinessId)
    .filter((value) => value.length >= 6);
  const partyIds = partyIdentifiers(partyWrapper)
    .map(normalizeBusinessId)
    .filter((value) => value.length >= 6);
  const idMatch = partyIds.some((partyId) =>
    adminIds.some((adminId) => partyId.includes(adminId) || adminId.includes(partyId)),
  );
  const nameMatch = [administration.name, administration.owner]
    .map(normalizeSearchText)
    .filter((value) => value.length >= 5)
    .some((adminName) => {
      const normalizedParty = normalizeSearchText(partyNameValue);
      return normalizedParty.includes(adminName) || adminName.includes(normalizedParty);
    });
  return idMatch || nameMatch;
}

function contactMatchesParty(contact: Contact, name: string, identifiers: string[]) {
  const contactId = normalizeBusinessId(contact.kvk);
  const partyIds = identifiers.map(normalizeBusinessId).filter((value) => value.length >= 6);
  const idMatch = contactId.length >= 6 && partyIds.some((partyId) => partyId.includes(contactId) || contactId.includes(partyId));
  const nameMatch =
    normalizeSearchText(contact.name).length >= 4 &&
    normalizeSearchText(name).includes(normalizeSearchText(contact.name));
  return idMatch || nameMatch;
}

function inferUblInvoiceType(
  supplierWrapper: Element | null,
  supplierName: string,
  customerWrapper: Element | null,
  customerName: string,
  administration: Administration,
): EntryType {
  const supplierIsOwn = partyMatchesAdministration(supplierWrapper, supplierName, administration);
  const customerIsOwn = partyMatchesAdministration(customerWrapper, customerName, administration);
  if (supplierIsOwn && !customerIsOwn) return "income";
  if (customerIsOwn && !supplierIsOwn) return "expense";

  const supplierIds = partyIdentifiers(supplierWrapper);
  const customerIds = partyIdentifiers(customerWrapper);
  const knownCustomer = administration.contacts.some(
    (contact) => contact.type === "customer" && contactMatchesParty(contact, customerName, customerIds),
  );
  const knownSupplier = administration.contacts.some(
    (contact) => contact.type === "supplier" && contactMatchesParty(contact, supplierName, supplierIds),
  );
  if (knownCustomer && !knownSupplier) return "income";
  if (knownSupplier && !knownCustomer) return "expense";

  return "income";
}

function buildUblInvoiceDraft(file: File, sourceText: string, administration: Administration): InvoiceDraft | null {
  const parser = new DOMParser();
  const doc = parser.parseFromString(sourceText, "application/xml");
  if (doc.querySelector("parsererror")) return null;

  const root = doc.documentElement;
  if (!["Invoice", "CreditNote"].includes(root.localName)) return null;

  const isCreditInvoice = root.localName === "CreditNote" || sourceLooksLikeCreditInvoice(sourceText);
  const supplierWrapper = firstDescendant(doc, "AccountingSupplierParty");
  const customerWrapper = firstDescendant(doc, "AccountingCustomerParty");
  const supplier = partyName(supplierWrapper);
  const customer = partyName(customerWrapper);
  const type = inferUblInvoiceType(supplierWrapper, supplier, customerWrapper, customer, administration);
  const relation = type === "income" ? customer : supplier;
  const category = entryCategories[type][0];
  const monetaryTotal =
    firstDescendant(doc, "LegalMonetaryTotal") ?? firstDescendant(doc, "RequestedMonetaryTotal");
  const taxableAmount = parseXmlDecimal(firstDescendantText(monetaryTotal, "TaxExclusiveAmount"));
  const taxInclusiveAmount = parseXmlDecimal(firstDescendantText(monetaryTotal, "TaxInclusiveAmount"));
  const payableAmount = parseXmlDecimal(firstDescendantText(monetaryTotal, "PayableAmount"));
  const taxSubtotals = descendantsByLocalName(doc, "TaxSubtotal");
  const sign = isCreditInvoice ? -1 : 1;
  const vatLines = taxSubtotals
    .map((subtotal) => {
      const amount = parseXmlDecimal(childText(subtotal, "TaxableAmount"));
      const rate = parseUblVatRate(firstDescendantText(subtotal, "Percent"), type === "income");
      return amount !== null && amount !== 0
        ? createInvoiceVatLine(category, formatDecimalInput(Math.abs(amount) * sign), rate)
        : null;
    })
    .filter((line): line is InvoiceVatLine => Boolean(line));
  const lineTotal = calculateInvoiceVatLineTotal(vatLines);
  const amount =
    lineTotal !== 0
      ? lineTotal
      : taxableAmount !== null && taxableAmount !== 0
        ? Math.abs(taxableAmount) * sign
        : payableAmount !== null && payableAmount !== 0 && taxInclusiveAmount === null
          ? Math.abs(payableAmount) * sign
          : 0;
  const invoiceNumber = childText(root, "ID");
  const description =
    firstDescendantText(doc, "Note") ||
    firstDescendantText(firstDescendant(doc, root.localName === "CreditNote" ? "CreditNoteLine" : "InvoiceLine"), "Name") ||
    (invoiceNumber ? `Factuur ${invoiceNumber}` : file.name.replace(/\.[^.]+$/, ""));
  const confidenceParts = [
    invoiceNumber ? 18 : 0,
    childText(root, "IssueDate") ? 16 : 0,
    relation ? 18 : 0,
    amount !== 0 ? 22 : 0,
    vatLines.length ? 18 : 0,
  ];

  return {
    id: uid(),
    fileName: file.name,
    fileType: file.type || "UBL/XML",
    fileSize: file.size,
    createdAt: new Date().toISOString(),
    source: "UBL/XML",
    confidence: Math.min(99, 40 + confidenceParts.reduce((total, value) => total + value, 0)),
    note:
      "UBL/XML rechtstreeks gelezen. Controleer de conceptboeking; AI is hiervoor niet gebruikt.",
    salesVat: type === "income" ? { ...emptySalesVat,
      country: firstDescendantText(firstDescendant(firstDescendant(doc, "AccountingCustomerParty"), "Country"), "IdentificationCode").toUpperCase() || "NL",
      customerVatId: firstDescendantText(firstDescendant(firstDescendant(doc, "AccountingCustomerParty"), "PartyTaxScheme"), "CompanyID") } : undefined,
    invoiceNumber,
    date: childText(root, "IssueDate") || today,
    description,
    relation,
    type,
    category,
    amount: amount !== 0 ? formatDecimalInput(amount) : "",
    vatRate: vatLines[0]?.vatRate ?? findVatRate(sourceText),
    vatLines:
      vatLines.length > 0
        ? vatLines
        : [createInvoiceVatLine(category, amount !== 0 ? formatDecimalInput(amount) : "", findVatRate(sourceText))],
    status: type === "income" ? "open" : "paid",
    paidDate: type === "income" ? "" : childText(root, "IssueDate") || today,
    selected: true,
  };
}

function buildLocalInvoiceDraft(file: File, sourceText: string, administration: Administration) {
  const looksLikeXml =
    /\.(xml|ubl)$/i.test(file.name) || /<(?:\w+:)?(?:Invoice|CreditNote)\b/i.test(sourceText);
  if (looksLikeXml) {
    const ublDraft = buildUblInvoiceDraft(file, sourceText, administration);
    if (ublDraft) return ublDraft;
  }
  return buildInvoiceDraft(file, sourceText, administration.contacts);
}

function buildInvoiceDraft(file: File, sourceText: string, contacts: Contact[]): InvoiceDraft {
  const source = `${file.name}\n${sourceText}`;
  const type = inferInvoiceType(sourceText, file.name);
  const vatRate = findVatRate(source);
  const relation = inferRelation(source, contacts);
  const amount = findAmountCandidate(source, vatRate);
  const invoiceNumber = findInvoiceNumber(source);
  const confidenceParts = [
    amount ? 24 : 0,
    relation ? 22 : 0,
    invoiceNumber ? 14 : 0,
    sourceText.trim().length > 80 ? 18 : 0,
    findDateCandidate(source) !== today ? 12 : 0,
    vatRate ? 10 : 0,
  ];
  const confidence = Math.min(92, 22 + confidenceParts.reduce((total, value) => total + value, 0));

  return {
    id: uid(),
    fileName: file.name,
    fileType: file.type || "Onbekend bestandstype",
    fileSize: file.size,
    createdAt: new Date().toISOString(),
    source: sourceText.trim() ? "slim gelezen" : "handmatig",
    confidence,
    note: sourceText.trim()
      ? "Controleer de voorgestelde velden voordat je boekt."
      : "Dit bestand bevatte geen direct leesbare tekst. Vul de ontbrekende velden aan.",
    invoiceNumber,
    date: findDateCandidate(source),
    description: invoiceNumber ? `Factuur ${invoiceNumber}` : file.name.replace(/\.[^.]+$/, ""),
    relation,
    type,
    category: entryCategories[type][0],
    amount,
    vatRate,
    vatLines: [
      createInvoiceVatLine(entryCategories[type][0], amount, vatRate),
    ],
    status: type === "income" ? "open" : "paid",
    paidDate: type === "income" ? "" : findDateCandidate(source),
    selected: true,
  };
}

type InvoiceAiVatLine = {
  category: string;
  amountExVat: number;
  vatRate: number;
};

type InvoiceAiResult = {
  customerCountry?: string;
  customerVatNumber?: string;
  invoiceNumber: string;
  date: string;
  description: string;
  relation: string;
  type: EntryType;
  category: string;
  amountExVat: number;
  amountVat?: number;
  amountInclVat?: number;
  vatRate: number;
  vatLines: InvoiceAiVatLine[];
  status: EntryStatus;
  confidence: number;
  note: string;
};

function buildAiInvoiceDraft(
  file: File,
  result: InvoiceAiResult,
  index = 0,
  total = 1,
): InvoiceDraft {
  const aiVatLines = result.vatLines
    .filter((line) => line.amountExVat !== 0)
    .map((line) =>
      createInvoiceVatLine(
        line.category || result.category || entryCategories[result.type][0],
        formatDecimalInput(line.amountExVat),
        String(line.vatRate),
      ),
    );
  const totalAmount =
    aiVatLines.length > 0
      ? calculateInvoiceVatLineTotal(aiVatLines)
      : result.amountExVat;

  return {
    salesVat: result.type === "income" ? { ...emptySalesVat, country: result.customerCountry || "NL", customerVatId: result.customerVatNumber || "", foreignVatAmount: result.amountVat !== undefined ? formatDecimalInput(result.amountVat) : "" } : undefined,
    id: uid(),
    fileName: total > 1 ? `${file.name} · factuur ${index + 1}/${total}` : file.name,
    fileType: file.type || "Onbekend bestandstype",
    fileSize: file.size,
    createdAt: new Date().toISOString(),
    source: "AI-herkenning",
    confidence: Math.min(98, Math.max(0, Math.round(result.confidence))),
    note: result.note || "AI-voorstel gemaakt. Controleer de velden voordat je boekt.",
    invoiceNumber: result.invoiceNumber || "",
    date: result.date || today,
    description: result.description || (result.invoiceNumber ? `Factuur ${result.invoiceNumber}` : "Factuur"),
    relation: result.relation || "",
    type: result.type,
    category: result.category || entryCategories[result.type][0],
    amount: totalAmount !== 0 ? formatDecimalInput(totalAmount) : "",
    vatRate: String(aiVatLines[0]?.vatRate ?? result.vatRate),
    vatLines:
      aiVatLines.length > 0
        ? aiVatLines
        : [
            createInvoiceVatLine(
              result.category || entryCategories[result.type][0],
              result.amountExVat !== 0 ? formatDecimalInput(result.amountExVat) : "",
              String(result.vatRate),
            ),
          ],
    status: result.status,
    paidDate: result.status === "paid" ? result.date || today : "",
    selected: true,
  };
}

const emptyVatDeduction: VatDeductionSettings = {
  enabled: false,
  taxableTurnover: 0,
  exemptTurnover: 0,
};

function clampPercent(value: number) {
  if (!Number.isFinite(value)) return 100;
  return Math.min(100, Math.max(0, value));
}

function getVatDeductionSettings(admin: Administration) {
  return admin.vatDeduction ?? emptyVatDeduction;
}

function calculateVatDeductionPercent(settings: VatDeductionSettings) {
  if (!settings.enabled) return 100;
  if (typeof settings.manualPercent === "number") {
    return clampPercent(settings.manualPercent);
  }

  const taxable = Math.max(0, settings.taxableTurnover);
  const exempt = Math.max(0, settings.exemptTurnover);
  const total = taxable + exempt;
  if (!total) return 100;
  return clampPercent((taxable / total) * 100);
}

function calculateTotals(entries: Entry[], vatDeductionPercent = 100, vatPeriodEntries: Entry[] = entries) {
  const vatSummary = vatEntries(vatPeriodEntries).reduce((acc, entry) => {
    const vat = dutchVat(entry);
    if (entry.type === "income") acc.vatToPay += vat;
    else { if (entry.purchaseVat === "nl_reverse") acc.vatToPay += vat; acc.inputVatTotal += vat; acc.vatToClaim += deductibleExpenseVat({ ...entry, salesVat: undefined }, Number(vatDeductionPercent)); }
    return acc;
  }, { vatToPay: 0, inputVatTotal: 0, vatToClaim: 0 });
  return operatingEntries(entries).reduce(
    (acc, entry) => {
      if (entry.balanceOnly) return acc;
      const total = getEntryTotalInclVat(entry);
      const profitLossAmount = getEntryProfitLossAmount(entry);
      const deductibleInputVat =
        entry.type === "expense" ? deductibleExpenseVat({ ...entry, salesVat: undefined }, Number(vatDeductionPercent)) : 0;
      const nonDeductibleVat =
        entry.type === "expense" ? dutchVat(entry) - deductibleInputVat : 0;
      const annualDepreciation =
        entry.type === "expense" && entry.depreciationYears
          ? entry.amount / entry.depreciationYears
          : 0;

      if (entry.type === "income") {
        acc.revenue += entry.amount;
        acc.incomeCount += 1;
      } else {
        acc.costs += profitLossAmount + nonDeductibleVat;
        acc.expenseAmountExVat += entry.amount;
        acc.nonDeductibleVat += nonDeductibleVat;
        acc.nonDeductibleCosts += entry.nonDeductibleAmount ?? 0;
        acc.expenseCount += 1;
        acc.annualDepreciation += annualDepreciation;
        if (entry.depreciationYears) acc.depreciationCount += 1;
        if (entry.category === loanCategory) {
          acc.loanPrincipalTotal += entry.financingPrincipal ?? 0;
          acc.loanInterestTotal += profitLossAmount;
        }
      }

      if (entry.status === "open") {
        acc.open += entry.salaryRecordId ? entry.cashAmount ?? total : total;
        acc.openCount += 1;
      }

      return acc;
    },
    {
      revenue: 0,
      costs: 0,
      expenseAmountExVat: 0,
      ...vatSummary,
      nonDeductibleVat: 0,
      nonDeductibleCosts: 0,
      open: 0,
      incomeCount: 0,
      expenseCount: 0,
      openCount: 0,
      annualDepreciation: 0,
      depreciationCount: 0,
      loanPrincipalTotal: 0,
      loanInterestTotal: 0,
    },
  );
}

function getEntryQuarter(date: string) {
  const month = Number(date.slice(5, 7));
  if (!Number.isFinite(month) || month < 1 || month > 12) return null;
  return Math.ceil(month / 3) as 1 | 2 | 3 | 4;
}

function getPeriodLabel(period: PeriodKey) {
  return periodOptions.find((option) => option.key === period)?.label ?? "Hele boekjaar";
}

function getPeriodFilePart(period: PeriodKey) {
  return periodOptions.find((option) => option.key === period)?.file ?? "boekjaar";
}

function filterEntriesByPeriod(entries: Entry[], fiscalYear: number, period: PeriodKey) {
  return entries.filter((entry) => {
    const year = Number(entry.date.slice(0, 4));
    if (year !== fiscalYear) return false;
    if (period === "year") return true;
    return `q${getEntryQuarter(entry.date)}` === period;
  });
}

function getQuarterSummaries(entries: Entry[], fiscalYear: number, vatDeductionPercent = 100) {
  return ([1, 2, 3, 4] as const).map((quarter) => {
    const period = `q${quarter}` as PeriodKey;
    const periodEntries = filterEntriesByPeriod(entries, fiscalYear, period);
    return {
      quarter,
      entries: periodEntries,
      summary: calculateTotals(periodEntries, vatDeductionPercent, filterVatPeriod(entries, fiscalYear, period)),
    };
  });
}

function groupEntriesByCategory(
  entries: Entry[],
  type: EntryType,
  includeEntry: (entry: Entry) => boolean = () => true,
) {
  const totals = new Map<string, number>();
  entries
    .filter((entry) => entry.type === type && !entry.balanceOnly && includeEntry(entry))
    .forEach((entry) => {
      const amount = type === "expense" ? getEntryProfitLossAmount(entry) : entry.amount;
      totals.set(entry.category, (totals.get(entry.category) ?? 0) + amount);
    });

  return Array.from(totals, ([label, amount]) => ({ label, amount }))
    .sort((a, b) => b.amount - a.amount);
}

function buildProfitLossStatement(entries: Entry[], vatDeductionPercent = 100) {
  const summary = calculateTotals(entries, vatDeductionPercent);
  const revenueLines = groupEntriesByCategory(entries, "income");
  const expenseLines = groupEntriesByCategory(
    entries,
    "expense",
    (entry) => !entry.depreciationYears,
  );
  const nonDeductibleVatLine =
    summary.nonDeductibleVat > 0
      ? [{ label: "Niet-aftrekbare btw", amount: summary.nonDeductibleVat }]
      : [];
  const expenseTotal =
    expenseLines.reduce((total, line) => total + line.amount, 0) +
    summary.nonDeductibleVat;
  const profitBeforeDepreciation = summary.revenue - expenseTotal;
  const profitAfterDepreciation = profitBeforeDepreciation - summary.annualDepreciation;
  const fiscalProfit = profitAfterDepreciation + summary.nonDeductibleCosts;

  return {
    revenueLines,
    expenseLines: [...expenseLines, ...nonDeductibleVatLine],
    revenueTotal: summary.revenue,
    expenseTotal,
    nonDeductibleVat: summary.nonDeductibleVat,
    nonDeductibleCosts: summary.nonDeductibleCosts,
    depreciation: summary.annualDepreciation,
    loanPrincipalTotal: summary.loanPrincipalTotal,
    loanInterestTotal: summary.loanInterestTotal,
    profitBeforeDepreciation,
    profitAfterDepreciation,
    fiscalProfit,
  };
}

function buildVatOverview(entries: Entry[], vatDeductionPercent = 100) {

  const sortByRate = (a: { vatRate: number }, b: { vatRate: number }) => b.vatRate - a.vatRate;
  const groupByVatRate = (
    type: EntryType,
    mapAmounts: (entry: Entry) => { basis: number; vat: number; deductibleVat?: number },
  ) => {
    const grouped = new Map<number, { vatRate: number; basis: number; vat: number; deductibleVat: number }>();
    vatEntries(entries)
      .filter((entry) => entry.type === type && (type !== "income" || usesDutchSalesVat(entry)))
      .forEach((entry) => {
        const amounts = mapAmounts(entry);
        const current = grouped.get(entry.vatRate) ?? {
          vatRate: entry.vatRate,
          basis: 0,
          vat: 0,
          deductibleVat: 0,
        };
        current.basis += amounts.basis;
        current.vat += amounts.vat;
        current.deductibleVat += amounts.deductibleVat ?? amounts.vat;
        grouped.set(entry.vatRate, current);
      });

    return Array.from(grouped.values()).sort(sortByRate);
  };

  const salesLines = groupByVatRate("income", (entry) => ({
    basis: entry.amount,
    vat: dutchVat(entry),
  }));
  const inputVatLines = groupByVatRate("expense", (entry) => {
    const vat = dutchVat(entry);
    return {
      basis: entry.amount,
      vat,
      deductibleVat: deductibleExpenseVat({ ...entry, salesVat: undefined }, Number(vatDeductionPercent)),
    };
  });
  const salesBasisTotal = salesLines.reduce((total, line) => total + line.basis, 0);
  const salesVatTotal = salesLines.reduce((total, line) => total + line.vat, 0);
  const inputBasisTotal = inputVatLines.reduce((total, line) => total + line.basis, 0);
  const inputVatTotal = inputVatLines.reduce((total, line) => total + line.vat, 0);
  const deductibleInputVatTotal = inputVatLines.reduce((total, line) => total + line.deductibleVat, 0);
  const nonDeductibleInputVatTotal = inputVatTotal - deductibleInputVatTotal;
  const reverseVatTotal = vatEntries(entries).filter(e => e.type === "expense" && e.purchaseVat === "nl_reverse").reduce((sum, e) => sum + dutchVat(e), 0);
  const vatDueTotal = salesVatTotal + reverseVatTotal;
  const vatBalance = vatDueTotal - deductibleInputVatTotal;

  return {
    salesLines,
    inputVatLines,
    salesBasisTotal,
    salesVatTotal,
    reverseVatTotal,
    vatDueTotal,
    inputBasisTotal,
    inputVatTotal,
    deductibleInputVatTotal,
    nonDeductibleInputVatTotal,
    vatBalance,
    vatDeductionPercent: clampPercent(vatDeductionPercent),
    deferredEntries: vatEntries(entries).filter((entry) => entry.type === "expense" && isDeferredVat(entry)),
    international: buildInternationalVat(entries),
  };
}

function getMonthKeyFromDate(date: string) {
  return /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : "";
}

function getMonthLabel(monthKey: string) {
  const [year, month] = monthKey.split("-");
  if (!year || !month) return monthKey;
  return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("nl-NL", {
    month: "long",
    year: "numeric",
  });
}

function buildMonthlySpendableOverview(entries: Entry[], fiscalYear: number, vatDeductionPercent = 100) {
  const months = Array.from({ length: 12 }, (_, index) => {
    const monthKey = `${fiscalYear}-${String(index + 1).padStart(2, "0")}`;
    return {
      monthKey,
      monthLabel: getMonthLabel(monthKey),
      paidIncomeInclVat: 0,
      paidExpensesInclVat: 0,
      vatReserve: 0,
      openIncomeInclVat: 0,
      openExpenseInclVat: 0,
      spendableBeforeTax: 0,
      spendableAfterVatReserve: 0,
    };
  });
  const byMonth = new Map(months.map((month) => [month.monthKey, month]));

  entries.forEach((entry) => {
    const invoiceMonth = getMonthKeyFromDate(entry.date);
    const paymentMonth = getMonthKeyFromDate(entry.paidDate || entry.date);
    const totalInclVat = companyCashAmount(entry);
    const vat = getEntryVatAmount(entry);

    if (entry.type === "expense" && entry.purchaseVat === "nl_reverse") {
      const taxMonth = byMonth.get(getMonthKeyFromDate(getVatDate(entry)));
      if (taxMonth) taxMonth.vatReserve += dutchVat(entry) - deductibleExpenseVat({ ...entry, salesVat: undefined }, Number(vatDeductionPercent));
    }
    if (entry.status === "open") {
      const openMonth = byMonth.get(invoiceMonth);
      if (!openMonth) return;
      if (entry.type === "income") openMonth.openIncomeInclVat += totalInclVat;
      if (entry.type === "expense") openMonth.openExpenseInclVat += totalInclVat;
      return;
    }

    if (entry.type === "income" && entry.bankPayments?.length) {
      for (const payment of entry.bankPayments) {
        const month = byMonth.get(getMonthKeyFromDate(payment.date));
        if (month) { month.paidIncomeInclVat += payment.amount; month.vatReserve += payment.vatAmount; }
      }
      return;
    }
    const paidMonth = byMonth.get(paymentMonth);
    if (!paidMonth) return;
    if (entry.type === "income") {
      paidMonth.paidIncomeInclVat += totalInclVat;
      paidMonth.vatReserve += vat;
    } else {
      paidMonth.paidExpensesInclVat += totalInclVat;
      if (entry.purchaseVat !== "nl_reverse") paidMonth.vatReserve -= deductibleExpenseVat({ ...entry, salesVat: undefined }, Number(vatDeductionPercent));
    }
  });

  return months.map((month) => {
    const spendableBeforeTax = month.paidIncomeInclVat - month.paidExpensesInclVat;
    const spendableAfterVatReserve = spendableBeforeTax - Math.max(0, month.vatReserve);
    return {
      ...month,
      spendableBeforeTax,
      spendableAfterVatReserve,
    };
  });
}

function buildMonthlyFinancialOverview(entries: Entry[], fiscalYear: number, vatDeductionPercent = 100) {
  const spendableMonths = buildMonthlySpendableOverview(entries, fiscalYear, vatDeductionPercent);
  return spendableMonths.map((month) => {
    const monthEntries = entries.filter(
      (entry) => Number(entry.date.slice(0, 4)) === fiscalYear && getMonthKeyFromDate(entry.date) === month.monthKey,
    );
    const summary = calculateTotals(monthEntries, vatDeductionPercent, filterVatMonth(entries, month.monthKey));
    const vatBalance = summary.vatToPay - summary.vatToClaim;
    return {
      ...month,
      revenue: summary.revenue,
      costs: summary.costs,
      profit: summary.revenue - summary.costs,
      vatBalance,
      open: summary.open,
    };
  });
}

function getAdminSalaries(admin: Administration) {
  return admin.salaries ?? [];
}

function getPayrollEmployees(admin: Administration) {
  return admin.payrollEmployees ?? [];
}

function getSalaryEmployee(admin: Administration, salary: SalaryRecord) {
  const employees = getPayrollEmployees(admin);
  return (
    employees.find((employee) => employee.id === salary.employeeId) ??
    employees.find((employee) => employee.name === salary.employeeName) ??
    null
  );
}

function getSalaryEmployeeName(admin: Administration, salary: SalaryRecord) {
  return salary.employeePayroll?.input.name || getSalaryEmployee(admin, salary)?.name || salary.employeeName;
}

function getSalaryEmployeeBirthDate(admin: Administration, salary: SalaryRecord) {
  return salary.employeePayroll?.input.birthDate || getSalaryEmployee(admin, salary)?.birthDate || salary.employeeBirthDate || "";
}

function getSalaryEmployeeAddress(admin: Administration, salary: SalaryRecord) {
  return salary.employeePayroll?.input.address || getSalaryEmployee(admin, salary)?.address || salary.employeeAddress || "";
}

function getSalaryYear(period: string) {
  return Number(period.slice(0, 4));
}

function getSalaryMonthLabel(period: string) {
  const [year, month] = period.split("-");
  if (!year || !month) return period;
  const date = new Date(Number(year), Number(month) - 1, 1);
  return date.toLocaleDateString("nl-NL", { month: "long", year: "numeric" });
}

function filterSalariesByYear(salaries: SalaryRecord[], fiscalYear: number) {
  return salaries.filter((salary) => getSalaryYear(salary.period) === fiscalYear);
}

function getSalaryZvwContribution(salary: SalaryRecord, fallbackFiscalYear: number) {
  if (salary.employeePayroll) return salary.employeePayroll.result.zvw;
  return calculateZvwContribution(
    salary.grossSalary,
    getSalaryYear(salary.period) || fallbackFiscalYear,
    normalizeZvwContributionType(salary.zvwContributionType),
  );
}

function getSalaryZvwLabel(salary: SalaryRecord, fallbackFiscalYear: number) {
  const type = normalizeZvwContributionType(salary.zvwContributionType);
  return `${getZvwShortLabel(type)} (${getZvwRateLabel(getSalaryYear(salary.period) || fallbackFiscalYear, type)})`;
}

function getSalaryEmployerCost(salary: SalaryRecord, fallbackFiscalYear: number) {
  if (salary.employeePayroll) return salary.employeePayroll.result.employerCost;
  const type = normalizeZvwContributionType(salary.zvwContributionType);
  const employerZvw =
    type === "employer_levy" ? getSalaryZvwContribution(salary, fallbackFiscalYear) : 0;
  return roundCents(salary.grossSalary + employerZvw);
}

function buildSalaryExpenseEntry(
  admin: Administration,
  salary: SalaryRecord,
  existingId?: string,
): Entry {
  if (salary.employeePayroll) return employeeExpenseEntry(salary, existingId);
  const salaryYear = getSalaryYear(salary.period) || admin.fiscalYear;
  const employeeName = getSalaryEmployeeName(admin, salary);
  const type = normalizeZvwContributionType(salary.zvwContributionType);
  const employerZvw =
    type === "employer_levy" ? getSalaryZvwContribution(salary, salaryYear) : 0;
  const description =
    employerZvw > 0
      ? `DGA-salaris ${getSalaryMonthLabel(salary.period)} incl. werkgeversheffing Zvw`
      : `DGA-salaris ${getSalaryMonthLabel(salary.period)}`;

  return {
    id: existingId ?? uid(),
    date: monthEnd(salary.period),
    cashAmount: salary.netSalary,
    invoiceNumber: `LOON-${salary.period}-${safeFileName(employeeName).slice(0, 12)}`,
    description,
    relation: employeeName,
    category: dgaSalaryCategory,
    type: "expense",
    amount: getSalaryEmployerCost(salary, salaryYear),
    vatRate: 0,
    status: salary.status,
    paidDate: salary.status === "paid" ? salary.paymentDate || `${salary.period}-01` : undefined,
    salaryRecordId: salary.id,
  };
}

function getSalariesZvwLabel(salaries: SalaryRecord[], fiscalYear: number) {
  const types = new Set(salaries.map((salary) => normalizeZvwContributionType(salary.zvwContributionType)));
  if (types.size === 1 && salaries[0]) return getSalaryZvwLabel(salaries[0], fiscalYear);
  return "Zvw totaal";
}

function calculateLaborTaxCredit(annualGrossSalary: number, fiscalYear: number) {
  const year = laborTaxCreditByYear[fiscalYear] ? fiscalYear : 2026;
  const brackets = laborTaxCreditByYear[year];
  if (!Number.isFinite(annualGrossSalary) || annualGrossSalary <= 0) return 0;

  const bracket = brackets.find((item) => annualGrossSalary <= item.max);
  if (!bracket) return 0;

  return Math.max(0, Math.round(bracket.base + (annualGrossSalary - bracket.excessFrom) * bracket.rate));
}

function calculateMonthlyLaborTaxCredit(grossMonthlySalary: number, fiscalYear: number) {
  if (!Number.isFinite(grossMonthlySalary) || grossMonthlySalary <= 0) return 0;
  return roundCents(calculateLaborTaxCredit(grossMonthlySalary * 12, fiscalYear) / 12);
}

function getSalaryLaborTaxCredit(salary: SalaryRecord, fallbackFiscalYear: number) {
  if (salary.employeePayroll) return salary.employeePayroll.result.laborCredit;
  return calculateMonthlyLaborTaxCredit(
    salary.grossSalary,
    getSalaryYear(salary.period) || fallbackFiscalYear,
  );
}

function getCumulativeSalaryTotals(
  admin: Administration,
  salary: SalaryRecord,
  salaries: SalaryRecord[],
) {
  const salaryYear = getSalaryYear(salary.period) || admin.fiscalYear;
  const employeeName = getSalaryEmployeeName(admin, salary);
  const cumulativeSalaries = salaries.filter((item) => {
    const sameEmployee = salary.employeeId
      ? item.employeeId === salary.employeeId
      : getSalaryEmployeeName(admin, item) === employeeName;
    return sameEmployee && getSalaryYear(item.period) === salaryYear && item.period <= salary.period;
  });

  return calculateSalaryTotals(cumulativeSalaries, admin.fiscalYear);
}

function calculateSalaryTotals(salaries: SalaryRecord[], fiscalYear: number) {
  return salaries.reduce(
    (acc, salary) => {
      acc.grossSalary += salary.grossSalary;
      acc.fiscalWage += salary.employeePayroll?.result.fiscalWage ?? salary.grossSalary;
      acc.wageTax += salary.wageTax;
      acc.netSalary += salary.netSalary;
      acc.employerHealthContribution += getSalaryZvwContribution(salary, fiscalYear);
      acc.laborTaxCredit += getSalaryLaborTaxCredit(salary, fiscalYear);
      if (salary.status === "open") acc.openCount += 1;
      return acc;
    },
    {
      grossSalary: 0,
      fiscalWage: 0,
      wageTax: 0,
      netSalary: 0,
      employerHealthContribution: 0,
      laborTaxCredit: 0,
      openCount: 0,
    },
  );
}

function safeFileName(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function isAdministration(value: unknown): value is Administration {
  if (!value || typeof value !== "object") return false;
  const admin = value as Partial<Administration>;
  return (
    typeof admin.id === "string" &&
    typeof admin.name === "string" &&
    typeof admin.fiscalYear === "number" &&
    Array.isArray(admin.entries) &&
    Array.isArray(admin.contacts)
  );
}

async function workspaceRequest(body: Record<string, unknown>) {
  const response = await fetch("/api/workspace", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = (await response.json()) as WorkspaceResponse;
  if (!response.ok) throw new WorkspaceSaveError(data.error ?? "Opslagactie mislukt.", data.code);
  return data;
}

function downloadTextFile(filename: string, contents: string, type = "application/json;charset=utf-8") {
  const blob = new Blob([contents], { type });
  downloadBlob(filename, blob);
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function pdfSafe(value: string | number) { return reportPdfText(value); }
function escapePdfText(value: string | number) { return escapeReportPdfText(value); }

const pdfBrandColors = {
  ink: [0.06, 0.09, 0.13],
  muted: [0.41, 0.44, 0.45],
  line: [0.85, 0.87, 0.86],
  teal: [0, 0.15, 0.47],
  tealSoft: [0.91, 0.94, 0.92],
  blue: [0, 0.28, 0.12],
  coral: [0.72, 0.32, 0.24],
  yellow: [0.54, 0.66, 0.6],
  white: [1, 1, 1],
};

function buildPdfReport(
  admin: Administration,
  entries: Entry[],
  summary: Summary,
  periodLabel: string,
  quarterSummaries: Array<{ quarter: 1 | 2 | 3 | 4; entries: Entry[]; summary: Summary }>,
) {
  const encoder = new TextEncoder();
  const pages: string[] = [];
  let commands: string[] = [];
  let y = 790;
  let pageNumber = 0;

  const colors = pdfBrandColors;

  const rgb = (color: number[]) => color.join(" ");
  const truncate = (value: string, max: number) =>
    pdfSafe(value).length > max ? `${pdfSafe(value).slice(0, max - 1)}...` : pdfSafe(value);

  const rect = (
    x: number,
    bottom: number,
    width: number,
    height: number,
    fill: number[],
    stroke?: number[],
  ) => {
    commands.push(`${rgb(fill)} rg ${x} ${bottom} ${width} ${height} re f`);
    if (stroke) commands.push(`${rgb(stroke)} RG 0.7 w ${x} ${bottom} ${width} ${height} re S`);
  };

  const text = (
    value: string | number,
    x: number,
    baseline: number,
    size = 10,
    color = colors.ink,
    font = "F1",
  ) => {
    commands.push(`${rgb(color)} rg BT /${font} ${size} Tf ${x} ${baseline} Td (${escapePdfText(value)}) Tj ET`);
  };

  const rightText = (value: string, right: number, baseline: number, width: number, size = 8.5, font = "F1") => {
    const fitted = Math.min(size, width / Math.max(1, reportTextWidth(value, 1, font === "F2")));
    text(value, right - reportTextWidth(value, fitted, font === "F2"), baseline, fitted, colors.ink, font);
  };

  const finishPage = () => {
    if (!commands.length) return;
    text(`BoekBalans · ${new Date().toLocaleDateString("nl-NL")} · pagina ${pageNumber}`, 42, 26, 8, colors.muted);
    pages.push(commands.join("\n"));
    commands = [];
  };

  const newPage = () => {
    finishPage();
    pageNumber += 1;
    y = 790;
    if (pageNumber > 1) {
      text(admin.name, 42, 806, 10, colors.teal, "F2");
      text(`${periodLabel} · boekjaar ${admin.fiscalYear}`, 42, 791, 9, colors.muted);
      y = 760;
    }
  };

  const ensureSpace = (height: number) => {
    if (y - height < 58) newPage();
  };

  const addSectionTitle = (title: string) => {
    ensureSpace(36);
    text(title, 42, y, 14, colors.ink, "F2");
    y -= 18;
    commands.push(`${rgb(colors.line)} RG 0.7 w 42 ${y} m 553 ${y} l S`);
    y -= 16;
  };

  const addCard = (x: number, bottom: number, width: number, label: string, value: string, accent: number[]) => {
    rect(x, bottom, width, 58, colors.white, colors.line);
    rect(x, bottom + 54, width, 4, accent);
    text(label.toUpperCase(), x + 10, bottom + 38, 7.5, colors.muted, "F2");
    rightText(value, x + width - 10, bottom + 17, width - 20, 13, "F2");
  };

  const addEntryHeader = () => {
    rect(42, y - 14, 511, 22, colors.tealSoft, colors.line);
    text("Relatie", 50, y - 6, 8, colors.teal, "F2");
    text("Datum", 150, y - 6, 8, colors.teal, "F2");
    text("Factuur", 205, y - 6, 8, colors.teal, "F2");
    text("Omschrijving", 260, y - 6, 8, colors.teal, "F2");
    rightText("Bedrag", 490, y - 6, 70, 8, "F2");
    text("Status", 500, y - 6, 8, colors.teal, "F2");
    y -= 28;
  };

  const profit = summary.revenue - summary.costs;
  const vatBalance = summary.vatToPay - summary.vatToClaim;

  newPage();
  rect(42, 724, 511, 86, colors.teal);
  text("BoekBalans", 62, 785, 11, colors.white, "F2");
  text(admin.name, 62, 758, 24, colors.white, "F2");
  text(`${periodLabel} · boekjaar ${admin.fiscalYear}`, 62, 739, 11, colors.white);
  text("Financieel rapport", 428, 785, 11, colors.white, "F2");

  rect(42, 650, 511, 56, colors.tealSoft, colors.line);
  text(`Ondernemer: ${admin.owner || "-"}`, 58, 686, 9, colors.ink, "F2");
  text(`KvK: ${admin.kvk || "-"}    Btw-nummer: ${admin.vatNumber || "-"}`, 58, 670, 9, colors.ink);
  text(`IBAN: ${admin.iban || "-"}`, 58, 654, 9, colors.ink);

  addCard(42, 568, 119, "Omzet", money.format(summary.revenue), colors.teal);
  addCard(174, 568, 119, "Kosten", money.format(summary.costs), colors.coral);
  addCard(306, 568, 119, "Resultaat", money.format(profit), profit >= 0 ? colors.blue : colors.coral);
  addCard(438, 568, 115, "Open posten", money.format(summary.open), colors.yellow);
  addCard(42, 494, 119, "Verschuldigde btw", money.format(summary.vatToPay), colors.teal);
  addCard(174, 494, 119, "Aftrekbare btw", money.format(summary.vatToClaim), colors.blue);
  addCard(306, 494, 119, vatBalance >= 0 ? "Btw te betalen" : "Btw terug", money.format(Math.abs(vatBalance)), vatBalance >= 0 ? colors.coral : colors.blue);
  addCard(438, 494, 115, "Niet aftrekbaar", money.format(summary.nonDeductibleVat), colors.yellow);

  y = 452;
  addSectionTitle("Boekingen");
  if (!entries.length) {
    text("Geen boekingen in deze periode.", 42, y, 10, colors.muted);
    y -= 18;
  } else {
    addEntryHeader();
    entries.forEach((entry) => {
      const kind = entry.transferKind ? (entry.type === "income" ? "Balans bij" : "Balans af") : entry.type === "income" ? "Inkomsten" : "Uitgaven";
      ensureSpace(28);
      if (y > 750 || y < 74) addEntryHeader();
      text(truncate(entry.relation, 18), 50, y, 8.5);
      text(entry.date, 150, y, 8.5);
      text(truncate(entry.invoiceNumber || "-", 11), 205, y, 8.5);
      text(truncate(entry.description, 24), 260, y, 8.5, colors.ink, "F2");
      rightText(money.format(entry.amount), 490, y, 70);
      text(
        entry.status === "paid" ? `Betaald${entry.paidDate ? ` ${entry.paidDate}` : ""}` : "Open",
        500,
        y,
        8.5,
        entry.status === "paid" ? colors.teal : colors.coral,
        "F2",
      );
      text(truncate(`${kind} · ${entry.category}`, 40), 260, y - 12, 7.5, colors.muted);
      commands.push(`${rgb(colors.line)} RG 0.45 w 42 ${y - 18} m 553 ${y - 18} l S`);
      y -= 28;
    });
  }

  y -= 10;
  addSectionTitle("Kwartaaloverzicht");
  rect(42, y - 14, 511, 22, colors.tealSoft, colors.line);
  text("Kwartaal", 50, y - 6, 8, colors.teal, "F2");
  text("Boekingen", 120, y - 6, 8, colors.teal, "F2");
  rightText("Omzet", 272, y - 6, 72, 8, "F2");
  rightText("Kosten", 357, y - 6, 72, 8, "F2");
  rightText("Resultaat", 452, y - 6, 82, 8, "F2");
  rightText("Btw saldo", 545, y - 6, 80, 8, "F2");
  y -= 30;
  quarterSummaries.forEach(({ quarter, entries: quarterEntries, summary: quarterSummary }) => {
    const quarterProfit = quarterSummary.revenue - quarterSummary.costs;
    const quarterVat = quarterSummary.vatToPay - quarterSummary.vatToClaim;
    ensureSpace(20);
    text(`Kwartaal ${quarter}`, 50, y, 8.5, colors.ink, "F2");
    text(quarterEntries.length, 120, y, 8.5);
    rightText(money.format(quarterSummary.revenue), 272, y, 72);
    rightText(money.format(quarterSummary.costs), 357, y, 72);
    rightText(money.format(quarterProfit), 452, y, 82);
    rightText(money.format(quarterVat), 545, y, 80);
    commands.push(`${rgb(colors.line)} RG 0.45 w 42 ${y - 8} m 553 ${y - 8} l S`);
    y -= 20;
  });
  finishPage();

  const objects: string[] = [
    "",
    "",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  appendReportFonts(objects);
  const pageIds: number[] = [];

  pages.forEach((stream) => {
    const contentId = objects.length;
    objects.push(`<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}\nendstream`);
    const pageId = objects.length;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  });

  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 1; index < objects.length; index += 1) {
    offsets[index] = encoder.encode(pdf).length;
    pdf += `${index} 0 obj\n${objects[index]}\nendobj\n`;
  }

  const xrefStart = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length}\n`;
  pdf += "0000000000 65535 f \n";
  for (let index = 1; index < objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return new Blob([pdf], { type: "application/pdf" });
}

function buildTablePdf(admin: Administration, title: string, periodLabel: string, sections: PdfTableSection[], options: { landscape?: boolean } = {}) {
  if (/loonstrook|werkgeversoverzicht/i.test(title)) return buildModernPayslipPdf(admin, title, periodLabel, sections);
  return buildTableReportPdf(admin, title, periodLabel, sections, options);
}

function buildReportPdf(admin: Administration, summary: Summary, periodLabel: string) {
  const profit = summary.revenue - summary.costs;
  const vatBalance = summary.vatToPay - summary.vatToClaim;
  return buildTablePdf(admin, "Financieel overzicht", periodLabel, [
    {
      title: "Kengetallen",
      headers: ["Onderdeel", "Bedrag"],
      widths: [340, 171],
      rows: [
        ["Omzet excl. btw", money.format(summary.revenue)],
        ["Kosten incl. niet-aftrekbare btw", money.format(summary.costs)],
        ["Resultaat", money.format(profit)],
        ["Verschuldigde btw", money.format(summary.vatToPay)],
        ["Betaalde btw op kosten", money.format(summary.inputVatTotal)],
        ["Aftrekbare voorbelasting", money.format(summary.vatToClaim)],
        ["Niet-aftrekbare btw als kosten", money.format(summary.nonDeductibleVat)],
        [vatBalance >= 0 ? "Btw te betalen" : "Btw terug te vragen", money.format(Math.abs(vatBalance))],
        ["Afschrijvingen per jaar", money.format(summary.annualDepreciation)],
        ["Open posten incl. btw", money.format(summary.open)],
      ],
    },
  ]);
}

function buildMonthlyReportPdf(admin: Administration, entries: Entry[], vatDeductionPercent = 100) {
  const months = buildMonthlyFinancialOverview(entries, admin.fiscalYear, vatDeductionPercent);
  const activeMonths = months.filter(
    (month) =>
      month.revenue !== 0 ||
      month.costs !== 0 ||
      month.open !== 0 ||
      month.paidIncomeInclVat !== 0 ||
      month.paidExpensesInclVat !== 0,
  );
  const rows = (activeMonths.length ? activeMonths : months).map((month) => [
    month.monthLabel,
    money.format(month.revenue),
    money.format(month.costs),
    money.format(month.profit),
    money.format(month.vatBalance),
    money.format(month.open),
    money.format(month.spendableAfterVatReserve),
  ]);

  return buildTablePdf(admin, "Maandelijks financieel overzicht", String(admin.fiscalYear), [
    {
      title: "Maanden",
      headers: ["Maand", "Omzet", "Kosten", "Resultaat", "Btw saldo", "Open", "Beschikbaar"],
      widths: [88, 70, 70, 72, 70, 70, 71],
      rows,
      emptyText: "Geen maandgegevens in dit boekjaar.",
    },
  ]);
}

function buildProfitLossPdf(admin: Administration, statement: ProfitLossStatement, periodLabel: string) {
  return buildTablePdf(admin, "Winst- en verliesrekening", periodLabel, [
    {
      title: "Opbrengsten",
      headers: ["Rubriek", "Omschrijving", "Bedrag"],
      widths: [125, 260, 126],
      rows: [
        ...statement.revenueLines.map((line) => ["Opbrengsten", line.label, money.format(line.amount)]),
        ["Totaal", "Totaal opbrengsten", money.format(statement.revenueTotal)],
      ],
      emptyText: "Nog geen opbrengsten in deze periode.",
    },
    {
      title: "Kosten en afschrijvingen",
      headers: ["Rubriek", "Omschrijving", "Bedrag"],
      widths: [125, 260, 126],
      rows: [
        ...statement.expenseLines.map((line) => ["Kosten", line.label, money.format(line.amount)]),
        ["Afschrijvingen", "Afschrijvingen per jaar", money.format(statement.depreciation)],
        ["Totaal", "Totaal kosten", money.format(statement.expenseTotal + statement.depreciation)],
      ],
      emptyText: "Nog geen kosten in deze periode.",
    },
    {
      title: "Resultaat",
      headers: ["Onderdeel", "Bedrag"],
      widths: [340, 171],
      rows: [
        ["Resultaat voor afschrijving", money.format(statement.profitBeforeDepreciation)],
        ["Resultaat na afschrijving", money.format(statement.profitAfterDepreciation)],
        ["Fiscaal bij te tellen kosten", money.format(statement.nonDeductibleCosts)],
        ["Fiscaal resultaat", money.format(statement.fiscalProfit)],
        ["Aflossing/hoofdsom naar balans", money.format(statement.loanPrincipalTotal)],
        ["Rente leningen in W&V", money.format(statement.loanInterestTotal)],
      ],
    },
  ]);
}

function buildVatOverviewPdf(admin: Administration, overview: VatOverview, periodLabel: string) {
  const international = overview.international;
  const labels: Record<string, string> = { "1a": "Leveringen en diensten: hoog tarief", "1b": "Leveringen en diensten: laag tarief", "1e": "0%-omzet en binnenlandse verkoopverlegging", "2a": "Naar cliënt verlegde btw (binnenland)", "3a": "Uitvoer goederen buiten EU", "3b": "EU-goederen en -diensten", "3c": "Installatie- en afstandsverkopen" };
  const sections: PdfTableSection[] = [
    {
      title: "Saldo btw", headers: ["Onderdeel", "Bedrag"], widths: [340, 171],
      rows: [
        ["Verschuldigde omzetbelasting", money.format(overview.vatDueTotal)],
        ["Aftrekbare voorbelasting", money.format(overview.deductibleInputVatTotal)],
        [overview.vatBalance >= 0 ? "Btw te betalen" : "Btw terug te vragen", money.format(Math.abs(overview.vatBalance))],
      ],
    },
    {
      title: "Nederlandse btw-aangifte: ondersteunde rubrieken",
      headers: ["Rubriek", "Omschrijving", "Grondslag", "Btw"], widths: [48, 243, 110, 110],
      rows: [
        ...international.rubrics.map(row => [row.code, labels[row.code] || row.code, money.format(row.basis), money.format(row.vat)]),
        ["5b", "Aftrekbare voorbelasting", "", money.format(overview.deductibleInputVatTotal)],
      ],
    },
    {
      title: "Voorbelasting per tarief (incl. binnenlandse verlegging)", headers: ["Tarief", "Grondslag kosten", "Btw op inkopen", "Aftrekbare btw"], widths: [61, 150, 150, 150],
      rows: [
        ...overview.inputVatLines.map(line => [`${line.vatRate}%`, money.format(line.basis), money.format(line.vat), money.format(line.deductibleVat)]),
        ["Totaal", money.format(overview.inputBasisTotal), money.format(overview.inputVatTotal), money.format(overview.deductibleInputVatTotal)],
      ],
    },
    {
      title: "Toelichting voorbelasting", headers: ["Onderdeel", "Waarde"], widths: [340, 171],
      rows: [
        ["Niet-aftrekbare btw (in kosten verwerkt)", money.format(overview.nonDeductibleInputVatTotal)],
        ["Aftrekpercentage voorbelasting", `${overview.vatDeductionPercent.toFixed(2).replace(".", ",")}%`],
      ],
    },
  ];
  if (overview.deferredEntries.length) sections.push({
    title: "Inkoopfacturen uit eerdere kwartalen", headers: ["Factuur", "Factuurdatum", "Btw-datum", "Voorbelasting"], widths: [181, 100, 100, 130],
    rows: overview.deferredEntries.map(entry => [entry.invoiceNumber || entry.description, formatDutchDate(entry.date), formatDutchDate(getVatDate(entry)), money.format(deductibleExpenseVat({ ...entry, salesVat: undefined }, Number(overview.vatDeductionPercent)))]),
  });
  if (international.icpRows.length || international.icpDifference !== 0) {
    sections.push({
      title: "ICP-specificatie", headers: ["Land", "Btw-id", "Goederen", "Diensten"], widths: [50, 181, 140, 140],
      rows: international.icpRows.map(row => [row.country, row.vatId, money.format(row.goods), money.format(row.services)]),
    }, {
      title: "ICP-aansluiting", headers: ["Onderdeel", "Bedrag"], widths: [340, 171],
      rows: [["Totaal ICP", money.format(international.icpTotal)], ["Verschil met rubriek 3b", money.format(international.icpDifference)], ["Toerekening", "Goederen op factuurdatum; diensten op leverdatum."]],
    });
  }
  if (international.foreignRows.length) sections.push({
    title: "Buitenlandse btw en OSS (buiten NL-btw-saldo)", headers: ["Land", "Route", "Omzet", "Buitenlandse btw"], widths: [50, 181, 140, 140],
    rows: international.foreignRows.map(row => [row.country, salesVatOptions.find(([key]) => key === row.route)?.[1] || row.route, money.format(row.basis), money.format(row.vat)]),
  });
  if (international.excluded.length) sections.push({
    title: "Omzet buiten Nederlandse btw-aangifte (incl. OSS)", headers: ["Factuur", "Land", "Behandeling", "Omzet"], widths: [130, 50, 211, 120],
    rows: international.excluded.map(entry => [entry.invoiceNumber || entry.relation || "Factuur", entry.salesVat?.country || "", salesVatOptions.find(([key]) => key === entry.salesVat?.treatment)?.[1] || "", money.format(entry.amount)]),
  });
  return buildTablePdf(admin, "Btw-overzicht", periodLabel, sections);
}

function buildEntriesPdf(admin: Administration, entries: Entry[], periodLabel: string) {
  return buildTablePdf(admin, "Boekingen", periodLabel, [{
    title: `${entries.length} boekingen`,
    headers: ["Datum", "Factuur", "Relatie", "Omschrijving en verwerking", "Soort / categorie", "Status", "Excl. btw", "Factuur-btw"],
    widths: [64, 75, 110, 170, 95, 70, 88, 86],
    alignments: ["left", "left", "left", "left", "left", "left", "right", "right"],
    rows: entries.map(entry => [
      formatDutchDate(entry.date), entry.invoiceNumber || "-", entry.relation,
      [entry.description, `Btw-tarief: ${entry.vatRate}%`, formatEntryProcessing(entry)].filter(Boolean).join("\n"),
      `${entry.transferKind ? (entry.type === "income" ? "Balans bij" : "Balans af") : entry.type === "income" ? "Inkomsten" : "Uitgaven"}\n${entry.category}`,
      entry.status === "paid" ? `Betaald${entry.paidDate ? `\n${formatDutchDate(entry.paidDate)}` : ""}` : "Open",
      money.format(entry.amount), money.format(invoicedVat(entry)),
    ]),
    emptyText: "Geen boekingen in deze periode.",
  }], { landscape: true });
}

function buildContactsPdf(admin: Administration) {
  return buildTablePdf(admin, "Relaties", "Alle relaties", [
    {
      title: "Klanten en leveranciers",
      headers: ["Naam", "E-mail", "Adres", "KvK", "Relatie"],
      widths: [126, 110, 145, 70, 60],
      rows: admin.contacts.map((contact) => [
        contact.name,
        contact.email || "-",
        contact.address || "-",
        contactKind(contact) === "private" ? "n.v.t." : contact.kvk || "-",
        `${contactKindLabel(contact)} · ${contactTypeLabel(contact.type)}`,
      ]),
      emptyText: "Nog geen relaties vastgelegd.",
    },
  ]);
}

function buildPayslipPdf(admin: Administration, salary: SalaryRecord, fiscalYearSalaries: SalaryRecord[]) {
  if (salary.employeePayroll) return buildTablePdf(admin, "Loonstrook medewerker", salary.period, employeePayslipSections(salary, fiscalYearSalaries));
  const employeeName = getSalaryEmployeeName(admin, salary);
  const employeeBirthDate = getSalaryEmployeeBirthDate(admin, salary);
  const employeeAddress = getSalaryEmployeeAddress(admin, salary);
  const zvwLabel = getSalaryZvwLabel(salary, admin.fiscalYear);
  const laborTaxCredit = getSalaryLaborTaxCredit(salary, admin.fiscalYear);
  const cumulativeTotals = getCumulativeSalaryTotals(
    admin,
    salary,
    fiscalYearSalaries,
  );

  return buildTablePdf(admin, "Loonstrook", getSalaryMonthLabel(salary.period), [
    {
      title: "Werknemer en periode",
      headers: ["Onderdeel", "Gegeven"],
      widths: [190, 321],
      rows: [
        ["Werknemer", employeeName],
        ["Geboortedatum", employeeBirthDate || "-"],
        ["Adres werknemer", employeeAddress || "-"],
        ["Periode", getSalaryMonthLabel(salary.period)],
        ["Betaaldatum", salary.paymentDate || "-"],
        ["Status", salary.status === "paid" ? "Betaald" : "Open"],
      ],
    },
    {
      title: "Werkgever",
      headers: ["Onderdeel", "Gegeven"],
      widths: [190, 321],
      rows: [
        ["Werkgever", admin.name],
        ["Loonheffingennummer", admin.wageTaxNumber || "-"],
        ["KvK", admin.kvk || "-"],
        ["Vestiging / ondernemer", admin.owner || "-"],
      ],
    },
    {
      title: "Berekening",
      headers: ["Onderdeel", "Bedrag"],
      widths: [340, 171],
      rows: [
        ["Brutoloon", money.format(salary.grossSalary)],
        ["Loonheffing", money.format(salary.wageTax)],
        ["Arbeidskorting toegepast", money.format(laborTaxCredit)],
        ["Netto uit te betalen", money.format(salary.netSalary)],
        [zvwLabel, money.format(getSalaryZvwContribution(salary, admin.fiscalYear))],
      ],
    },
    {
      title: "Cumulatieven t/m deze periode",
      headers: ["Onderdeel", "Bedrag"],
      widths: [340, 171],
      rows: [
        ["Brutoloon cumulatief", money.format(cumulativeTotals.grossSalary)],
        ["Loonheffing cumulatief", money.format(cumulativeTotals.wageTax)],
        ["Arbeidskorting cumulatief", money.format(cumulativeTotals.laborTaxCredit)],
        ["Netto uitbetaald cumulatief", money.format(cumulativeTotals.netSalary)],
        [`${zvwLabel} cumulatief`, money.format(cumulativeTotals.employerHealthContribution)],
      ],
    },
  ]);
}

function buildAnnualIncomeStatementPdf(
  admin: Administration,
  employeeName: string,
  salaries: SalaryRecord[],
) {
  const totals = calculateSalaryTotals(salaries, admin.fiscalYear);
  const zvwLabel = getSalariesZvwLabel(salaries, admin.fiscalYear);
  const firstSalary = salaries[0];
  const employee = firstSalary ? getSalaryEmployee(admin, firstSalary) : null;
  return buildTablePdf(admin, "Jaaropgave", String(admin.fiscalYear), [
    {
      title: "Werknemer",
      headers: ["Onderdeel", "Gegeven"],
      widths: [190, 321],
      rows: [
        ["Werknemer", employee?.name || employeeName],
        ["Geboortedatum", employee?.birthDate || firstSalary?.employeeBirthDate || "-"],
        ["Adres werknemer", employee?.address || firstSalary?.employeeAddress || "-"],
        ["Werkgever", admin.name],
        ["Loonheffingennummer", admin.wageTaxNumber || "-"],
        ["Boekjaar", admin.fiscalYear],
        ["Aantal loontijdvakken", salaries.length],
      ],
    },
    {
      title: "Jaarbedragen",
      headers: ["Onderdeel", "Bedrag"],
      widths: [340, 171],
      rows: [
        ["Fiscaal loon", money.format(totals.fiscalWage)],
        ["Ingehouden loonheffing", money.format(totals.wageTax)],
        ["Verrekende arbeidskorting", money.format(totals.laborTaxCredit)],
        ["Netto uitbetaald", money.format(totals.netSalary)],
        [zvwLabel, money.format(totals.employerHealthContribution)],
      ],
    },
  ]);
}

function buildPayrollOverviewPdf(admin: Administration, salaries: SalaryRecord[]) {
  return buildTablePdf(admin, "Salarisoverzicht", String(admin.fiscalYear), [
    {
      title: "Salarisregels",
      headers: ["Periode", "Werknemer", "Bruto", "Loonheffing", "Netto", "Zvw", "Status"],
      widths: [70, 120, 68, 78, 68, 62, 45],
      rows: salaries.map((salary) => [
        getSalaryMonthLabel(salary.period),
        getSalaryEmployeeName(admin, salary),
        money.format(salary.grossSalary),
        money.format(salary.wageTax),
        money.format(salary.netSalary),
        money.format(getSalaryZvwContribution(salary, admin.fiscalYear)),
        salary.status === "paid" ? "Betaald" : "Open",
      ]),
      emptyText: "Nog geen salarisregels voor dit boekjaar.",
    },
  ]);
}

export default function Home() {
  const [administrations, setAdministrations] = useState<Administration[]>(starterData);
  const [activeId, setActiveId] = useState(starterData[0].id);
  const [issuingInvoice, setIssuingInvoice] = useState(false);
  const [issuePending, setIssuePending] = useState(false);
  const [invoiceSession, setInvoiceSession] = useState(0);
  const invoiceIssueAttempt = useRef<{ id: string; revision: string; draft: SalesInvoiceDraft } | null>(null);
  const issueInFlight = useRef(false);
  const [tab, setTab] = useState<TabKey>("clients");
  const [hydrated, setHydrated] = useState(false);
  const [entryForm, setEntryForm] = useState(emptyEntry);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [invoiceDrafts, setInvoiceDrafts] = useState<InvoiceDraft[]>([]);
  const [invoiceImportStatus, setInvoiceImportStatus] = useState("");
  const [contactForm, setContactForm] = useState(emptyContact);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [quickContact, setQuickContact] = useState<{ administrationId: string; target: "entry" | "draft"; draftId?: string; initialName: string; role: ContactRole } | null>(null);
  const [salaryForm, setSalaryForm] = useState(emptySalary);
  const [editingSalaryId, setEditingSalaryId] = useState<string | null>(null);
  const [payrollEmployeeForm, setPayrollEmployeeForm] = useState(emptyPayrollEmployee);
  const [editingPayrollEmployeeId, setEditingPayrollEmployeeId] = useState<string | null>(null);
  const [addressLookupStatus, setAddressLookupStatus] = useState("");
  const [kvkQuery, setKvkQuery] = useState("");
  const [kvkStatus, setKvkStatus] = useState("");
  const [entryVatError, setEntryVatError] = useState("");
  const [period, setPeriod] = useState<PeriodKey>("year");
  const [vatPdfMonth, setVatPdfMonth] = useState("period");
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState>("checking");
  const [workspaceProfile, setWorkspaceProfile] = useState<WorkspaceProfile | null>(null);
  const [workspacePin, setWorkspacePin] = useState("");
  const [workspaceError, setWorkspaceError] = useState("");
  const [saveStatus, setSaveStatus] = useState("Serveropslag nog niet actief");
  const [syncState, setSyncState] = useState<SyncState>("saved");
  const [cacheError, setCacheError] = useState("");
  const [recoveryCount, setRecoveryCount] = useState(0);
  const sync = useRef<WorkspaceSync<Administration[], WorkspaceProfile> | null>(null);
  const pendingCacheKey = useRef("");
  const [setupForm, setSetupForm] = useState({
    workspaceName: "BoekBalans",
    email: "",
    pin: "",
  });

  useEffect(() => {
    let cancelled = false;
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length && parsed.every(isAdministration)) {
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setAdministrations(parsed);
          setActiveId(parsed[0].id);
        }
      }
    } catch {
      // Do not remove a cache that may still contain recoverable bookkeeping.
      setCacheError("De lokale kopie kon niet worden gelezen. Download een backup zodra je invoer hebt gewijzigd.");
    }
    setHydrated(true);

    async function loadWorkspace() {
      try {
        const response = await fetch("/api/workspace", { cache: "no-store" });
        if (!response.ok) throw new Error("Serveropslag niet bereikbaar.");
        const data = (await response.json()) as WorkspaceResponse;
        if (cancelled) return;

        if (data.configured && data.profile) {
          setWorkspaceProfile(data.profile);
          setWorkspaceState("locked");
          setSaveStatus("Werkruimte vergrendeld");
        } else if (data.configured === false) {
          setWorkspaceState("setup");
          setSaveStatus("Werkruimte nog niet ingesteld");
        } else throw new Error("Serveropslag gaf geen geldige werkruimte terug.");
      } catch {
        if (!cancelled) {
          setWorkspaceState("locked");
          setWorkspaceError("De serveropslag is niet bereikbaar. Probeer later opnieuw te ontgrendelen.");
        }
      }
    }

    void loadWorkspace();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated || workspaceState !== "unlocked" || !sync.current) return;
    sync.current.update(administrations);
    const timeout = window.setTimeout(() => { void sync.current?.flush(); }, 450);
    return () => window.clearTimeout(timeout);
  }, [administrations, hydrated, workspaceState]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (sync.current?.dirty || invoiceIssueAttempt.current) { event.preventDefault(); event.returnValue = ""; }
    };
    const retry = () => { void sync.current?.flush(); };
    const hide = () => { if (document.visibilityState === "hidden") void sync.current?.flush(); };
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  const active = administrations.find((admin) => admin.id === activeId) ?? administrations[0];
  const nextSalesInvoiceNumber = getNextInvoiceNumber(active);
  const useAutomaticInvoiceNumber = entryForm.type === "income" && !editingEntryId && active.autoInvoiceNumbering !== false;
  const salesInvoiceNumber = useAutomaticInvoiceNumber ? nextSalesInvoiceNumber : entryForm.invoiceNumber.trim();
  const originalInvoiceNumber = active.entries.find((entry) => entry.id === editingEntryId)?.invoiceNumber?.trim();
  const duplicateSalesInvoiceNumber = entryForm.type === "income" && salesInvoiceNumber !== originalInvoiceNumber &&
    hasDuplicateSalesInvoice(active.entries, salesInvoiceNumber, editingEntryId ?? undefined);
  const vatDeductionSettings = getVatDeductionSettings(active);
  const vatDeductionPercent = calculateVatDeductionPercent(vatDeductionSettings);
  const activeSalaries = getAdminSalaries(active);
  const activePayrollEmployees = getPayrollEmployees(active);
  const fiscalYearSalaries = useMemo(
    () => filterSalariesByYear(activeSalaries, active.fiscalYear),
    [activeSalaries, active.fiscalYear],
  );
  const salaryTotals = useMemo(
    () => calculateSalaryTotals(fiscalYearSalaries, active.fiscalYear),
    [fiscalYearSalaries, active.fiscalYear],
  );
  const salaryEmployeeGroups = useMemo(
    () =>
      Array.from(
        fiscalYearSalaries.reduce((groups, salary) => {
          const employee = getSalaryEmployee(active, salary);
          const key = employee?.id ?? `legacy-${salary.employeeName}`;
          const label = employee?.name ?? salary.employeeName;
          const group = groups.get(key) ?? { key, label, salaries: [] as SalaryRecord[] };
          group.salaries.push(salary);
          groups.set(key, group);
          return groups;
        }, new Map<string, { key: string; label: string; salaries: SalaryRecord[] }>()),
      ).map(([, group]) => group),
    [active, fiscalYearSalaries],
  );
  const salaryFormGrossSalary = parseDecimal(salaryForm.grossSalary);
  const salaryFormFiscalYear = getSalaryYear(salaryForm.period) || active.fiscalYear;
  const salaryFormZvwContributionType = normalizeZvwContributionType(salaryForm.zvwContributionType);
  const salaryFormZvwContribution =
    salaryFormGrossSalary !== null
      ? calculateZvwContribution(
          salaryFormGrossSalary,
          salaryFormFiscalYear,
          salaryFormZvwContributionType,
        )
      : 0;
  const salaryFormZvwContributionValue =
    salaryForm.grossSalary.trim() && salaryFormGrossSalary !== null
      ? formatDecimalInput(salaryFormZvwContribution)
      : "";
  const salaryFormZvwRateLabel = getZvwRateLabel(
    salaryFormFiscalYear,
    salaryFormZvwContributionType,
  );
  const salaryFormZvwShortLabel = getZvwShortLabel(salaryFormZvwContributionType);
  const filteredEntries = useMemo(
    () => filterEntriesByPeriod(active.entries, active.fiscalYear, period),
    [active.entries, active.fiscalYear, period],
  );
  const quarterSummaries = useMemo(
    () => getQuarterSummaries(active.entries, active.fiscalYear, vatDeductionPercent),
    [active.entries, active.fiscalYear, vatDeductionPercent],
  );
  const periodLabel = getPeriodLabel(period);
  const summary = useMemo(
    () => calculateTotals(filteredEntries, vatDeductionPercent, filterVatPeriod(active.entries, active.fiscalYear, period)),
    [filteredEntries, vatDeductionPercent, active.entries, active.fiscalYear, period],
  );
  const profitLossStatement = useMemo(
    () => buildProfitLossStatement(filteredEntries, vatDeductionPercent),
    [filteredEntries, vatDeductionPercent],
  );
  const vatOverview = useMemo(
    () => buildVatOverview(filterVatPeriod(active.entries, active.fiscalYear, period), vatDeductionPercent),
    [active.entries, active.fiscalYear, period, vatDeductionPercent],
  );
  const monthlySpendableOverview = useMemo(
    () => buildMonthlySpendableOverview(active.entries, active.fiscalYear, vatDeductionPercent),
    [active.entries, active.fiscalYear, vatDeductionPercent],
  );
  const profit = summary.revenue - summary.costs;
  const vatBalance = summary.vatToPay - summary.vatToClaim;
  const administrationFileBase = `${safeFileName(active.name) || "boekbalans"}-${active.fiscalYear}`;
  const periodFileBase = `${administrationFileBase}-${getPeriodFilePart(period)}`;
  const latestEntries = filteredEntries.slice(0, 4);
  const entryVatLinesTotal = calculateInvoiceVatLineTotal(entryForm.vatLines);
  const editedSalesEntry = active.entries.find((entry) => entry.id === editingEntryId);
  const retainedInvoiceVatAmount = entryForm.type === "income" && editedSalesEntry?.type === "income" && editedSalesEntry.amount === parseAmountInput(entryForm.amount) && editedSalesEntry.vatRate === Number(entryForm.vatRate) && entryForm.salesVat.treatment === "nl" && Number.isFinite(editedSalesEntry.invoiceVatAmount) ? Number(editedSalesEntry.invoiceVatAmount) : undefined;
  const calculatedSalesTotals = salesInvoiceTotals(salesDraftLines(entryForm), entryForm.salesVat);
  const entrySalesTotals = retainedInvoiceVatAmount === undefined ? calculatedSalesTotals : { ...calculatedSalesTotals, vat: retainedInvoiceVatAmount, gross: roundCents(calculatedSalesTotals.base + retainedInvoiceVatAmount) };
  const entryVatLinesInclTotal = entryForm.type === "income" ? entrySalesTotals.gross : entryForm.purchaseVat === "nl_reverse" ? entryVatLinesTotal : calculateInvoiceVatLineInclusiveTotal(entryForm.vatLines);
  const entryUsesSplitVatLines =
    entryForm.vatLines.length > 1 && !editingEntryId;
  const enteredAmount =
    entryUsesSplitVatLines
      ? entryVatLinesTotal
      : parseAmountInput(entryForm.amount);
  const investmentVatLinesTotal = entryForm.vatLines
    .filter((line) => line.category === "Investeringen")
    .reduce((total, line) => {
      const amount = parseAmountInput(line.amount);
      return isValidBookingAmount(amount) ? total + amount : total;
    }, 0);
  const relationSuggestions = active.contacts.filter((contact) =>
    entryForm.type === "income"
      ? contact.type === "customer" || contact.type === "entrepreneur"
      : contact.type === "supplier" || contact.type === "entrepreneur",
  );
  const showDepreciation =
    entryForm.type === "expense" &&
    (entryForm.category === "Investeringen" || investmentVatLinesTotal > 0);
  const showFinancingTool =
    entryForm.type === "expense" && entryForm.category === loanCategory && !entryUsesSplitVatLines;
  const financingPrincipal = parseAmountInput(entryForm.financingPrincipal) ?? 0;
  const financingInterest = parseAmountInput(entryForm.financingInterest) ?? 0;
  const financingSplitTotal = financingPrincipal + financingInterest;
  const calculatedLoanInterest = calculateLoanInterest(
    parseAmountInput(entryForm.amount) ?? 0,
    parseAmountInput(entryForm.loanBalanceBeforePayment) ?? 0,
    parseAmountInput(entryForm.loanAnnualRate) ?? 0,
    entryForm.loanInterestType,
  );
  const entryTaxBase = enteredAmount ?? 0;
  const entryTaxVat = entryForm.type === "expense" && entryForm.purchaseVat === "nl_reverse" && !entryUsesSplitVatLines ? expenseCents(entryTaxBase * Number(entryForm.vatRate) / 100) : entryUsesSplitVatLines
    ? entryForm.vatLines.reduce((sum, line) => sum + expenseCents((parseAmountInput(line.amount) ?? 0) * Number(line.vatRate) / 100), 0)
    : expenseCents((parseAmountInput(entryForm.amountInclVat) ?? entryTaxBase * (1 + Number(entryForm.vatRate) / 100)) - entryTaxBase);
  const showNonDeductibleTool = entryForm.type === "expense";
  const canDepreciate =
    showDepreciation &&
    (entryUsesSplitVatLines
      ? investmentVatLinesTotal >= 450
      : isValidBookingAmount(enteredAmount) && enteredAmount >= 450);
  const missingSettings = [
    ["Ondernemer", active.owner],
    ["KvK", active.kvk],
    ["Btw-nummer", active.vatNumber],
    ["Loonheffingennummer", active.wageTaxNumber],
    ["IBAN", active.iban],
  ].filter(([, value]) => !String(value).trim());
  const openEntries = filteredEntries.filter((entry) => entry.status === "open");
  const taxableIncomeFromEntries = operatingEntries(filteredEntries)
    .filter(isTaxableSalesTurnover)
    .reduce((total, entry) => total + entry.amount, 0);
  const exemptIncomeFromEntries = operatingEntries(filteredEntries)
    .filter((entry) => entry.type === "income" && entry.salesVat?.treatment === "exempt")
    .reduce((total, entry) => total + entry.amount, 0);
  const openSalaries = fiscalYearSalaries.filter((salary) => salary.status === "open");
  const depreciationCandidates = filteredEntries.filter(
    (entry) =>
      entry.type === "expense" &&
      entry.category === "Investeringen" &&
      entry.amount >= 450 &&
      !entry.depreciationYears,
  );
  const zeroVatEntries = operatingEntries(filteredEntries).filter((entry) => entry.vatRate === 0 && !entry.salesVat);
  const unknownRelationEntries = filteredEntries.filter(
    (entry) => !entry.relation.trim() || entry.relation === "Onbekende relatie",
  );
  const questions = filteredEntries.filter(e => e.transferKind === "suspense" || e.reviewNote?.trim());
  const checkCount =
    missingSettings.length +
    openEntries.length +
    depreciationCandidates.length +
    unknownRelationEntries.length +
    zeroVatEntries.length +
    salaryTotals.openCount;
  const activeInvoiceDrafts = invoiceDrafts.filter((draft) => draft.administrationId === active.id);
  const selectedInvoiceDrafts = activeInvoiceDrafts.filter((draft) => draft.selected);
  const bookableInvoiceDrafts = selectedInvoiceDrafts.filter((draft) => {
    const amount = parseAmountInput(draft.amount);
    const validVatLines = getValidInvoiceVatLines(draft);
    if (draft.type === "expense" && invoiceExpenseTax(draft, Number(vatDeductionPercent)).error) return false;
    if (draft.type === "income" && salesInvoiceLinesError(salesDraftLines(draft), draft.salesVat)) return false;
    if (vatDateError(draft.type, draft.date, resolveVatDate(draft.type, draft.date, draft.vatDate, active.fiscalYear, period))) return false;
    if (draft.vatLines.length > 1) {
      return draft.description.trim() && validVatLines.length === draft.vatLines.length;
    }
    return draft.description.trim() && isValidBookingAmount(amount);
  });

  const updateActive = (next: Administration) => {
    for (const declaration of next.payrollDeclarations ?? []) {
      next = { ...next, entries: syncDeclarationEntries(next, declaration, Boolean(declaration.processed)) };
    }
    setAdministrations((items) =>
      items.map((admin) => {
        if (admin.id !== next.id) return admin;
        // Retain the next unused number when entries are deleted or corrected.
        const numbered = { ...next, nextInvoiceNumber: next.nextInvoiceNumber ?? getNextInvoiceNumber(admin) };
        return { ...numbered, nextInvoiceNumber: getNextInvoiceNumber(numbered) };
      }),
    );
  };

  const openAdministration = (id: string, destination: TabKey = "overview") => {
    if (id !== active.id) { setQuickContact(null); setEntryForm(emptyEntry); setEditingEntryId(null); setContactForm(emptyContact); setEditingContactId(null); setSalaryForm(emptySalary); setEditingSalaryId(null); setEntryVatError(""); }
    setActiveId(id); setTab(destination);
  };
  const createClient = (details: ClientDetails) => {
    const next: Administration = { id: uid(), ...details, entries: [], contacts: [], payrollEmployees: [], salaries: [] };
    setAdministrations((items) => [next, ...items]); setEntryForm(emptyEntry); setEditingEntryId(null); setActiveId(next.id); setTab("overview");
  };

  const addEntryVatLine = () => {
    const first = entryForm.vatLines.length === 1 ? [{ ...entryForm.vatLines[0], category: entryForm.category, amount: entryForm.amount, vatRate: entryForm.vatRate, salesVat: entryForm.type === "income" ? { ...entryForm.salesVat } : undefined }] : entryForm.vatLines;
    setEntryForm({ ...entryForm, vatLines: [...first, { ...createInvoiceVatLine(entryForm.category, "", entryForm.vatRate), salesVat: entryForm.type === "income" ? { ...entryForm.salesVat, foreignVatAmount: "" } : undefined }] });
  };

  const updateEntryVatLine = (
    lineId: string,
    field: keyof InvoiceVatLine,
    value: string | SalesVatDraft,
  ) => {
    const vatLines = entryForm.vatLines.map((line) =>
      line.id === lineId ? { ...line, [field]: value, ...(field === "salesVat" && (value as SalesVatDraft).treatment !== "nl" ? { vatRate: "0" } : {}) } : line,
    );
    const totalAmount = calculateInvoiceVatLineTotal(vatLines);
    const totalAmountInclVat = calculateInvoiceVatLineInclusiveTotal(vatLines);
    setEntryForm({
      ...entryForm,
      vatLines,
      ...(vatLines.length === 1 && vatLines[0].salesVat ? { salesVat: vatLines[0].salesVat } : {}),
      amount: formatDecimalInput(totalAmount),
      amountInclVat:
        totalAmountInclVat !== 0
          ? formatDecimalInput(roundCents(totalAmountInclVat))
          : entryForm.amountInclVat,
      vatRate: vatLines.length === 1 ? vatLines[0].vatRate : entryForm.vatRate,
      category: vatLines.length === 1 ? vatLines[0].category : entryForm.category,
    });
  };

  const removeEntryVatLine = (lineId: string) => {
    if (entryForm.vatLines.length <= 1) return;
    const vatLines = entryForm.vatLines.filter((line) => line.id !== lineId);
    const totalAmount = calculateInvoiceVatLineTotal(vatLines);
    const totalAmountInclVat = calculateInvoiceVatLineInclusiveTotal(vatLines);
    setEntryForm({
      ...entryForm,
      vatLines,
      vatRate: vatLines.length === 1 ? vatLines[0].vatRate : entryForm.vatRate,
      category: vatLines.length === 1 ? vatLines[0].category : entryForm.category,
      ...(vatLines.length === 1 && vatLines[0].salesVat ? { salesVat: vatLines[0].salesVat } : {}),
      amount: formatDecimalInput(totalAmount),
      amountInclVat:
        formatDecimalInput(roundCents(totalAmountInclVat)),
    });
  };

  const applyLoanInterestCalculation = (form: typeof entryForm) => {
    if (
      form.type !== "expense" ||
      form.category !== loanCategory ||
      form.loanInterestType === "manual"
    ) {
      return form;
    }

    const paymentAmount = parseAmountInput(form.amount);
    const balanceBeforePayment = parseAmountInput(form.loanBalanceBeforePayment);
    const annualRate = parseAmountInput(form.loanAnnualRate);
    const interest =
      paymentAmount !== null && balanceBeforePayment !== null && annualRate !== null
        ? calculateLoanInterest(
            paymentAmount,
            balanceBeforePayment,
            annualRate,
            form.loanInterestType,
          )
        : null;

    if (paymentAmount === null || interest === null) return form;

    return {
      ...form,
      financingInterest: formatDecimalInput(interest),
      financingPrincipal: formatDecimalInput(roundCents(paymentAmount - interest)),
      vatLines:
        form.vatLines.length === 1
          ? [{ ...form.vatLines[0], amount: form.amount, category: loanCategory }]
          : form.vatLines,
    };
  };

  const updateLoanCalculationField = (
    field: "loanInterestType" | "loanAnnualRate" | "loanBalanceBeforePayment",
    value: string,
  ) => {
    const nextForm = applyLoanInterestCalculation({
      ...entryForm,
      [field]: field === "loanInterestType" ? (value as LoanInterestType) : value,
    });
    setEntryForm(nextForm);
  };

  const updateFinancingField = (
    field: "financingPrincipal" | "financingInterest",
    value: string,
  ) => {
    const nextForm = { ...entryForm, [field]: value, loanInterestType: "manual" as LoanInterestType };
    const totalAmount = calculateFinancingTotalInput(
      nextForm.financingPrincipal,
      nextForm.financingInterest,
    );
    if (totalAmount) {
      nextForm.amount = totalAmount;
      nextForm.amountInclVat = calculateInclusiveAmountInput(totalAmount, nextForm.type === "expense" && nextForm.purchaseVat === "nl_reverse" ? "0" : nextForm.vatRate);
      if (nextForm.vatLines.length === 1) {
        nextForm.vatLines = [{ ...nextForm.vatLines[0], amount: totalAmount, category: loanCategory }];
      }
    }
    setEntryForm(nextForm);
  };

  const setReceiptAmount = (gross: string, rate = entryForm.vatRate) => {
    const amount = calculateExclusiveAmountInput(gross, entryForm.purchaseVat === "nl_reverse" ? "0" : rate);
    setEntryForm({ ...entryForm, amount, amountInclVat: gross, vatRate: rate,
      vatLines: entryForm.vatLines.length === 1 ? [{ ...entryForm.vatLines[0], amount, vatRate: rate }] : entryForm.vatLines });
  };
  const setExpenseTaxRule = (rule: ExpenseTaxRule) => {
    const restaurant = isRestaurant(rule);
    const rate = restaurant && !isRestaurant(entryForm.expenseTaxRule) && !entryUsesSplitVatLines ? "9" : entryForm.vatRate;
    const gross = entryForm.amountInclVat || calculateInclusiveAmountInput(entryForm.amount, entryForm.vatRate);
    const amount = restaurant && !entryUsesSplitVatLines ? calculateExclusiveAmountInput(gross, entryForm.purchaseVat === "nl_reverse" ? "0" : rate) : entryForm.amount;
    setEntryForm({ ...entryForm, expenseTaxRule: rule, inputVatBlocked: restaurant,
      nonDeductibleAmount: rule === "manual" ? entryForm.nonDeductibleAmount : "",
      nonDeductibleNote: rule === "standard" ? "" : entryForm.nonDeductibleNote,
      amount, amountInclVat: gross, vatRate: rate,
      category: restaurant ? "Representatiekosten" : entryForm.category,
      vatLines: entryForm.vatLines.map((line) => ({ ...line, category: restaurant ? "Representatiekosten" : line.category,
        amount: entryForm.vatLines.length === 1 ? amount : line.amount, vatRate: entryForm.vatLines.length === 1 ? rate : line.vatRate })) });
  };

  const addEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (duplicateSalesInvoiceNumber) return;
    setEntryVatError("");
    const vatDate = resolveVatDate(entryForm.type, entryForm.date, entryForm.vatDate, active.fiscalYear, period);
    const dateError = vatDateError(entryForm.type, entryForm.date, vatDate);
    if (dateError) { setEntryVatError(dateError); return; }
    if (entryForm.type === "expense" && entryForm.wkrType !== "none" && entryForm.wkrValue.trim() && parseOptionalAmountInput(entryForm.wkrValue) === undefined) return;
    if (entryForm.type === "expense" && entryForm.paymentMethod === "dga" && !entryForm.rcDga.trim()) return;
    const amount = parseAmountInput(entryForm.amount);
    const salesVat = entryForm.type === "income" ? salesVatDetails(entryForm.salesVat) : undefined;
    const treatmentError = entryForm.type === "income" ? salesInvoiceLinesError(salesDraftLines(entryForm), entryForm.salesVat) : "";
    if (treatmentError) { setEntryVatError(treatmentError); return; }
    const validVatLines = getValidInvoiceVatLines({
      ...entryForm,
      id: "entry-form",
      fileName: "",
      fileType: "",
      fileSize: 0,
      createdAt: "",
      source: "handmatig",
      confidence: 0,
      note: "",
      invoiceNumber: "",
      selected: true,
    });
    if (
      !entryForm.description.trim() ||
      (entryUsesSplitVatLines
        ? validVatLines.length !== entryForm.vatLines.length
        : !isValidBookingAmount(amount))
    ) {
      return;
    }

    if (editedSalesEntry?.reviewNote && entryUsesSplitVatLines) {
      setEntryVatError("Verwerk de vraagpost op één regel om de bankmutatie te behouden."); return;
    }
    if (entryForm.type === "expense") {
      if (entryForm.purchaseVat === "nl_reverse" && (entryUsesSplitVatLines ? entryForm.vatLines.some(l => !["9", "21"].includes(l.vatRate)) : !["9", "21"].includes(entryForm.vatRate))) { setEntryVatError("Kies 21% of 9% als rekentarief voor verlegde btw."); return; }
      const preview = expenseTaxPreview(Number(entryTaxBase), Number(entryTaxVat), String(entryForm.expenseTaxRule) as ExpenseTaxRule, Boolean(entryForm.inputVatBlocked), Number(parseAmountInput(entryForm.nonDeductibleAmount) ?? 0), Number(vatDeductionPercent));
      const error = expenseTaxError(String(entryForm.expenseTaxRule) as ExpenseTaxRule, Number(entryTaxBase), String(entryForm.nonDeductibleNote), Number(entryForm.nonDeductibleAmount.trim() ? parseAmountInput(entryForm.nonDeductibleAmount) ?? NaN : 0), Number(preview.cost));
      if (error) { setEntryVatError(error); return; }
    }
    const category =
      entryForm.category.trim() || entryCategories[entryForm.type][0] || "Algemeen";

    if (entryForm.type === "income" && entryUsesSplitVatLines) {
      const entries: Entry[] = resolveSalesInvoiceLines(salesDraftLines(entryForm), entryForm.salesVat).map((line, index) => ({
        ...line, id: uid(), date: entryForm.date, invoiceNumber: salesInvoiceNumber || undefined,
        description: `${entryForm.description.trim()} · regel ${index + 1}`,
        relation: entryForm.relation.trim() || "Onbekende relatie", category: entryForm.vatLines[index].category || category,
        status: entryForm.status, paidDate: entryForm.status === "paid" ? entryForm.paidDate || entryForm.date : undefined,
      }));
      updateActive({ ...active, entries: [...entries, ...active.entries] });
      setEntryForm({ ...emptyEntry, date: entryForm.date });
      return;
    }

    if (entryUsesSplitVatLines && !editingEntryId) {
      const rawEntries: Entry[] = validVatLines.map((line) => {
        const lineCategory = line.category || category;
        const lineDepreciationYears =
          lineCategory === "Investeringen" &&
          line.parsedAmount >= 450 &&
          entryForm.depreciationYears !== "none"
            ? (Number(entryForm.depreciationYears) as 5 | 10)
            : undefined;

        return {
          id: uid(),
          rcDga: entryForm.paymentMethod === "dga" ? entryForm.rcDga.trim() : undefined,
          wkrType: entryForm.wkrType === "none" ? undefined : entryForm.wkrType as "free" | "exempt" | "nil",
          // With split VAT lines the default fiscal value is the gross value per line.
          date: entryForm.date,
          vatDate: vatDate !== entryForm.date ? vatDate : undefined,
          invoiceNumber: entryForm.invoiceNumber.trim() || undefined,
          description: `${entryForm.description.trim()} · ${line.vatRate}% btw`,
          relation: entryForm.relation.trim() || "Onbekende relatie",
          category: lineCategory,
          type: "expense",
          purchaseVat: entryForm.purchaseVat || undefined,
          amount: line.parsedAmount,
          vatRate: line.parsedVatRate,
          status: entryForm.paymentMethod === "dga" && entryForm.type === "expense" ? "paid" : entryForm.status,
          paidDate: entryForm.status === "paid" || entryForm.paymentMethod === "dga" ? entryForm.paidDate || entryForm.date : undefined,
          depreciationYears: lineDepreciationYears,
        };
      });

      const taxLines = prepareExpenseTaxLines(rawEntries.map((line) => ({ type: "expense" as const, date: "", amount: Number(line.amount), vatRate: Number(line.vatRate), purchaseVat: line.purchaseVat })), entryForm.expenseTaxRule, entryForm.nonDeductibleNote, entryForm.inputVatBlocked, parseAmountInput(entryForm.nonDeductibleAmount) ?? 0, Number(vatDeductionPercent));
      const entries: Entry[] = rawEntries.map((line, index) => ({ ...line, ...taxLines[index], date: line.date }));
      const correctionError = deferredVatError(active.entries, entries, vatDeductionPercent);
      if (correctionError) { setEntryVatError(correctionError); return; }
      updateActive({
        ...active,
        entries: [...entries, ...active.entries],
      });
      setEntryForm({
        ...emptyEntry,
        date: entryForm.date,
        type: "expense",
        category: entryCategories.expense[0],
        vatLines: [createInvoiceVatLine(entryCategories.expense[0], "", "21")],
      });
      return;
    }

    if (!isValidBookingAmount(amount)) return;

    const depreciationYears =
      entryForm.type === "expense" &&
      category === "Investeringen" &&
      amount >= 450 &&
      entryForm.depreciationYears !== "none"
        ? (Number(entryForm.depreciationYears) as 5 | 10)
        : undefined;
    const financingPrincipal =
      entryForm.type === "expense" && category === loanCategory
        ? parseOptionalAmountInput(entryForm.financingPrincipal) ?? 0
        : undefined;
    const financingInterest =
      entryForm.type === "expense" && category === loanCategory
        ? parseOptionalAmountInput(entryForm.financingInterest) ??
          roundCents(amount - (financingPrincipal ?? 0))
        : undefined;
    const loanAnnualRate =
      entryForm.type === "expense" && category === loanCategory
        ? parseOptionalAmountInput(entryForm.loanAnnualRate)
        : undefined;
    const loanBalanceBeforePayment =
      entryForm.type === "expense" && category === loanCategory
        ? parseOptionalAmountInput(entryForm.loanBalanceBeforePayment)
        : undefined;
    const nonDeductibleAmount =
      entryForm.type === "expense"
        ? parseOptionalAmountInput(entryForm.nonDeductibleAmount)
        : undefined;
    const nonDeductibleNote =
      entryForm.type === "expense" ? entryForm.nonDeductibleNote.trim() : "";

    const rawEntry: Entry = {
      bankPaymentIds: editedSalesEntry?.bankPaymentIds,
      bankPayments: editedSalesEntry?.bankPayments,
      invoiceVatAmount: retainedInvoiceVatAmount,
      id: editingEntryId ?? uid(),
      rcDga: entryForm.type === "expense" && entryForm.paymentMethod === "dga" ? entryForm.rcDga.trim() : undefined,
      wkrType: entryForm.type === "expense" && entryForm.wkrType !== "none" ? entryForm.wkrType as "free" | "exempt" | "nil" : undefined,
      wkrValue: entryForm.type === "expense" && entryForm.wkrType !== "none" && entryForm.wkrValue.trim() ? parseOptionalAmountInput(entryForm.wkrValue) : undefined,
      documentId: editingEntryId ? active.entries.find((item) => item.id === editingEntryId)?.documentId : undefined,
      cashAmount: editingEntryId ? active.entries.find((item) => item.id === editingEntryId)?.cashAmount : undefined,
      date: entryForm.date,
      salesVat,
      vatDate: vatDate !== entryForm.date ? vatDate : undefined,
      invoiceNumber: salesInvoiceNumber || undefined,
      description: entryForm.description.trim(),
      relation: entryForm.relation.trim() || "Onbekende relatie",
      category,
      type: entryForm.type,
      purchaseVat: entryForm.type === "expense" ? entryForm.purchaseVat || undefined : undefined,
      amount,
      vatRate: Number(entryForm.vatRate),
      status: entryForm.paymentMethod === "dga" && entryForm.type === "expense" ? "paid" : entryForm.status,
      paidDate: entryForm.status === "paid" || entryForm.paymentMethod === "dga" ? entryForm.paidDate || entryForm.date : undefined,
      depreciationYears,
      financingPrincipal,
      financingInterest,
      loanInterestType:
        entryForm.type === "expense" && category === loanCategory
          ? entryForm.loanInterestType
          : undefined,
      loanAnnualRate,
      loanBalanceBeforePayment,
      nonDeductibleAmount,
      nonDeductibleNote: nonDeductibleNote || undefined,
      salaryRecordId: editingEntryId
        ? active.entries.find((item) => item.id === editingEntryId)?.salaryRecordId
        : undefined,
    };

    const taxFields = rawEntry.type === "expense" ? prepareExpenseTaxLines([{ type: "expense" as const, date: entryForm.date, amount, vatRate: Number(entryForm.vatRate), purchaseVat: entryForm.purchaseVat || undefined }], entryForm.expenseTaxRule, entryForm.nonDeductibleNote, entryForm.inputVatBlocked, parseAmountInput(entryForm.nonDeductibleAmount) ?? 0, Number(vatDeductionPercent), parseAmountInput(entryForm.amountInclVat) ?? undefined)[0] : {};
    const entry: Entry = { ...rawEntry, ...taxFields };
    if (editedSalesEntry?.reviewNote && (entry.type !== editedSalesEntry.type || entry.status !== "paid" ||
      entry.rcDga || entry.paidDate !== editedSalesEntry.paidDate ||
      roundCents(getEntryTotalInclVat(entry)) !== roundCents(editedSalesEntry.amount))) {
      setEntryVatError("Behoud de richting, bankdatum en het betaalde bedrag inclusief btw van de vraagpost."); return;
    }
    if (editedSalesEntry?.bankPaymentIds?.length && (entry.type !== editedSalesEntry.type || entry.amount !== editedSalesEntry.amount || entry.vatRate !== editedSalesEntry.vatRate || entry.status !== "paid" || entry.paidDate !== editedSalesEntry.paidDate || entry.invoiceNumber !== editedSalesEntry.invoiceNumber || getEntryTotalInclVat(entry) !== getEntryTotalInclVat(editedSalesEntry))) {
      setEntryVatError("Deze boeking is aan bankbetalingen gekoppeld. Ontkoppel eerst de betaling bij Facturen inlezen → Betalingen bepalen met bankafschriften voordat je bedrag, factuurnummer of betaalgegevens wijzigt."); return;
    }
    const correctionError = deferredVatError(active.entries.filter((item) => item.id !== editingEntryId), [entry], vatDeductionPercent);
    if (correctionError) { setEntryVatError(correctionError); return; }
    updateActive({
      ...active,
      entries: editingEntryId
        ? active.entries.map((item) => (item.id === editingEntryId ? entry : item))
        : [entry, ...active.entries],
    });
    setEntryForm({ ...emptyEntry, date: entryForm.date, type: entryForm.type, category: entryCategories[entryForm.type][0] });
    setEditingEntryId(null);
  };

  const readInvoiceFileText = async (file: File) => {
    try {
      if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) return "";
      const rawText = await file.text();
      if (/\.(xml|ubl)$/i.test(file.name) || rawText.trim().startsWith("<?xml")) {
        return rawText;
      }
      const readable = rawText
        .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u024F]/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
      if (readable.startsWith("%PDF-")) return "";
      const letterCount = (readable.match(/[a-zA-ZÀ-ž]/g) ?? []).length;
      if (readable.length < 30 || letterCount < 12) return "";
      return readable.slice(0, 20000);
    } catch {
      return "";
    }
  };

  const analyzeInvoiceWithAi = async (file: File) => {
    const formData = new FormData();
    formData.set("file", file);
    formData.set(
      "contacts",
      JSON.stringify(
        active.contacts.map((contact) => ({
          name: contact.name,
          type: contact.type,
          kvk: contact.kvk,
        })),
      ),
    );
    formData.set(
      "administration",
      JSON.stringify({
        name: active.name,
        owner: active.owner,
        kvk: active.kvk,
        vatNumber: active.vatNumber,
      }),
    );

    const response = await fetch("/api/invoices/analyze", {
      method: "POST",
      body: formData,
    });
    const data = (await response.json()) as {
      result?: InvoiceAiResult;
      results?: InvoiceAiResult[];
      error?: string;
    };

    const results = data.results?.length ? data.results : data.result ? [data.result] : [];

    if (!response.ok || !results.length) {
      throw new Error(data.error ?? "AI-herkenning mislukt.");
    }

    return results.map((result, index) => buildAiInvoiceDraft(file, result, index, results.length));
  };

  const importInvoiceFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;

    setInvoiceImportStatus(`${files.length} bestand(en) lezen...`);
    let aiCount = 0;
    let localCount = 0;
    let fallbackCount = 0;
    const fallbackMessages = new Set<string>();
    const draftGroups = await Promise.all(
      files.map(async (file) => {
        const sourceText = await readInvoiceFileText(file);
        const isPdfOrImage =
          file.type.startsWith("image/") || file.type === "application/pdf" || /\.pdf$/i.test(file.name);
        if (sourceText) {
          const localDraft = buildLocalInvoiceDraft(file, sourceText, active);
          const strongLocalDraft =
            localDraft.source === "UBL/XML" ||
            (localDraft.confidence >= 70 && Boolean(localDraft.invoiceNumber || localDraft.amount));
          if (strongLocalDraft) {
            localCount += 1;
            return [localDraft];
          }
        }

        try {
          const drafts = await analyzeInvoiceWithAi(file);
          aiCount += drafts.length;
          return drafts;
        } catch (error) {
          fallbackCount += 1;
          const errorMessage = error instanceof Error ? error.message : "AI-herkenning mislukt.";
          fallbackMessages.add(errorMessage);
          const draft = buildLocalInvoiceDraft(file, sourceText, active);
          if (!sourceText && isPdfOrImage) {
            return [
              {
                ...draft,
                source: "handmatig" as const,
                confidence: 0,
                amount: "",
                vatLines: [createInvoiceVatLine(draft.category, "", draft.vatRate)],
                note:
                  `Deze PDF kon zonder AI niet veilig worden gelezen. AI-fout: ${errorMessage}`,
              },
            ];
          }
          return [
            {
              ...draft,
              note: `${draft.note} AI-fout: ${errorMessage}`,
            },
          ];
        }
      }),
    );
    const archiveErrors: string[] = [];
    const archived = await Promise.all(files.map(async (file, index) => {
      try { return await uploadAdministrationDocument(file, workspacePin, active.id, active.fiscalYear, draftGroups[index].every((draft) => draft.type === "income") ? "Verkoopfacturen" : "Inkoopfacturen"); }
      catch (error) { archiveErrors.push(`${file.name}: ${(error as Error).message}`); return null; }
    }));
    const drafts = draftGroups.flatMap((group, index) => group.map((draft) => ({ ...draft, administrationId: active.id, documentId: archived[index]?.id,
      salesVat: draft.type === "income" ? draft.salesVat ?? { ...emptySalesVat } : undefined })));

    setInvoiceDrafts((items) => [...drafts, ...items]);
    const fallbackText = fallbackCount
      ? ` ${fallbackCount} bestand(en) zijn lokaal voorgesteld${fallbackMessages.size ? `: ${Array.from(fallbackMessages)[0]}` : "."}`
      : "";
    setInvoiceImportStatus(
      `${active.name}: ${drafts.length} conceptfactuur/facturen toegevoegd. ${localCount} lokaal gelezen. ${aiCount} via AI.${fallbackText} ${archived.filter(Boolean).length} origineel/originelen in het documentdossier bewaard.${archiveErrors.length ? ` Niet bewaard: ${archiveErrors.join("; ")}` : ""} Controleer de voorstellen.`,
    );
  };

  const updateInvoiceDraft = (
    draftId: string,
    field: keyof InvoiceDraft,
    value: string | boolean,
  ) => {
    setInvoiceDrafts((items) =>
      items.map((draft) => {
        if (draft.id !== draftId) return draft;
        const next = { ...draft, [field]: value };
        if (field === "type") {
          const type = value as EntryType;
          next.category = entryCategories[type][0];
          next.salesVat = type === "income" ? next.salesVat ?? { ...emptySalesVat } : undefined;
          next.status = type === "income" ? "open" : "paid";
          next.paidDate = type === "income" ? "" : next.paidDate || next.date || today;
          next.vatLines = [
            createInvoiceVatLine(entryCategories[type][0], next.amount, next.vatRate),
          ];
        }
        if (field === "status") {
          const status = value as EntryStatus;
          next.paidDate = status === "paid" ? next.paidDate || next.date || today : "";
        }
        if (field === "date" && next.status === "paid" && !next.paidDate) {
          next.paidDate = String(value);
        }
        if (field === "amount" && next.vatLines.length === 1) {
          next.vatLines = [{ ...next.vatLines[0], amount: String(value) }];
        }
        if (field === "vatRate" && next.vatLines.length === 1) {
          next.vatLines = [{ ...next.vatLines[0], vatRate: String(value) }];
        }
        if (field === "purchaseVat") {
          next.receiptGross = undefined;
          if (value === "nl_reverse") { next.vatDate = "invoice"; next.vatRate = ["9", "21"].includes(next.vatRate) ? next.vatRate : "21"; next.vatLines = next.vatLines.map(l => ({ ...l, vatRate: ["9", "21"].includes(l.vatRate) ? l.vatRate : "21" })); }
        }
        if (field === "amount") next.receiptGross = undefined;
        if (field === "expenseTaxRule") {
          const rule = value as ExpenseTaxRule;
          const restaurant = isRestaurant(rule);
          next.inputVatBlocked = restaurant;
          if (rule !== "manual") next.nonDeductibleAmount = "";
          if (rule === "standard") next.nonDeductibleNote = "";
          if (restaurant) {
            next.category = "Representatiekosten";
            if (next.vatLines.length === 1) {
              next.receiptGross = draft.receiptGross ?? calculateInclusiveAmountInput(draft.amount, draft.vatRate);
              next.vatRate = isRestaurant(draft.expenseTaxRule) ? draft.vatRate : "9";
              next.amount = calculateExclusiveAmountInput(next.receiptGross, next.purchaseVat === "nl_reverse" ? "0" : next.vatRate);
            }
            next.vatLines = next.vatLines.map((line) => ({ ...line, category: "Representatiekosten", amount: next.vatLines.length === 1 ? next.amount : line.amount, vatRate: next.vatLines.length === 1 ? next.vatRate : line.vatRate }));
          }
        }
        if (field === "receiptGross" || field === "vatRate" && isRestaurant(next.expenseTaxRule) && next.vatLines.length === 1) {
          next.receiptGross = field === "receiptGross" ? String(value) : draft.receiptGross ?? calculateInclusiveAmountInput(draft.amount, draft.vatRate);
          next.amount = calculateExclusiveAmountInput(next.receiptGross, next.purchaseVat === "nl_reverse" ? "0" : next.vatRate);
          next.vatLines = [{ ...next.vatLines[0], amount: next.amount, vatRate: next.vatRate }];
        }
        return next;
      }),
    );
  };

  const updateInvoiceSalesVat = (draftId: string, salesVat: SalesVatDraft) => {
    setInvoiceDrafts((items) => items.map((draft) => {
      if (draft.id !== draftId) return draft;
      const vatRate = salesVat.treatment === "nl" ? draft.vatRate : "0";
      return { ...draft, salesVat, vatRate, vatLines: draft.vatLines.map((line) => ({ ...line, vatRate: salesVat.treatment === "nl" ? line.vatRate : "0" })) };
    }));
  };

  const addInvoiceVatLine = (draftId: string) => {
    setInvoiceDrafts((items) => items.map((draft) => {
      if (draft.id !== draftId) return draft;
      const rows = draft.vatLines.length === 1 ? [{ ...draft.vatLines[0], amount: draft.amount, vatRate: draft.vatRate, category: draft.category }] : draft.vatLines;
      const resolved = draft.type === "income" ? resolveSalesInvoiceLines(rows.map((line) => ({ amount: parseAmountInput(line.amount) ?? 0, vatRate: Number(line.vatRate), salesVat: line.salesVat })), draft.salesVat) : [];
      return { ...draft, vatLines: [...rows.map((line, index) => ({ ...line, salesVat: resolved[index]?.salesVat ? toSalesVatDraft(resolved[index].salesVat) : undefined })), { ...createInvoiceVatLine(draft.category, "", draft.vatRate), salesVat: draft.type === "income" ? { ...(draft.salesVat ?? emptySalesVat), foreignVatAmount: "" } : undefined }] };
    }));
  };

  const updateInvoiceVatLine = (
    draftId: string,
    lineId: string,
    field: keyof InvoiceVatLine,
    value: string | SalesVatDraft,
  ) => {
    setInvoiceDrafts((items) =>
      items.map((draft) => {
        if (draft.id !== draftId) return draft;
        const resolved = draft.type === "income" ? resolveSalesInvoiceLines(salesDraftLines(draft), draft.salesVat) : [];
        const rows = field === "salesVat" ? draft.vatLines.map((line, index) => ({ ...line, salesVat: resolved[index]?.salesVat ? toSalesVatDraft(resolved[index].salesVat) : undefined })) : draft.vatLines;
        const vatLines = rows.map((line) =>
          line.id === lineId ? { ...line, [field]: value, ...(field === "salesVat" && (value as SalesVatDraft).treatment !== "nl" ? { vatRate: "0" } : {}) } : line,
        );
        const totalAmount = calculateInvoiceVatLineTotal(vatLines);
        return {
          ...draft,
          vatLines,
          amount: formatDecimalInput(totalAmount),
          ...(vatLines.length === 1 ? { vatRate: vatLines[0].vatRate, category: vatLines[0].category, salesVat: vatLines[0].salesVat ?? draft.salesVat } : {}),
          vatRate: vatLines.length === 1 ? vatLines[0].vatRate : draft.vatRate,
          category: vatLines.length === 1 ? vatLines[0].category : draft.category,
        };
      }),
    );
  };

  const removeInvoiceVatLine = (draftId: string, lineId: string) => {
    setInvoiceDrafts((items) =>
      items.map((draft) => {
        if (draft.id !== draftId || draft.vatLines.length <= 1) return draft;
        const resolved = draft.type === "income" ? resolveSalesInvoiceLines(salesDraftLines(draft), draft.salesVat) : [];
        const vatLines = draft.vatLines.map((line, index) => ({ ...line, salesVat: resolved[index]?.salesVat ? toSalesVatDraft(resolved[index].salesVat) : line.salesVat })).filter((line) => line.id !== lineId);
        const totalAmount = calculateInvoiceVatLineTotal(vatLines);
        return {
          ...draft,
          vatLines,
          amount: formatDecimalInput(totalAmount),
          ...(vatLines.length === 1 ? { vatRate: vatLines[0].vatRate, category: vatLines[0].category, salesVat: vatLines[0].salesVat ?? draft.salesVat } : {}),
        };
      }),
    );
  };

  const removeInvoiceDraft = (draftId: string) => {
    setInvoiceDrafts((items) => items.filter((draft) => draft.id !== draftId));
  };

  const clearInvoiceDrafts = () => {
    setInvoiceDrafts((items) => items.filter((draft) => draft.administrationId !== active.id));
    setInvoiceImportStatus("Werkvoorraad van deze administratie geleegd; bewaarde documenten blijven in het dossier.");
  };

  const bookInvoiceDrafts = () => {
    if (!bookableInvoiceDrafts.length) {
      setInvoiceImportStatus("Geen complete geselecteerde facturen om te boeken.");
      return;
    }

    const entries: Entry[] = bookableInvoiceDrafts.flatMap((draft) => {
      const draftAmount = parseAmountInput(draft.amount);
      const vatDate = resolveVatDate(draft.type, draft.date, draft.vatDate, active.fiscalYear, period);
      const salesVat = draft.type === "income" ? salesVatDetails(draft.salesVat) : undefined;
      const splitLines =
        draft.vatLines.length > 1
          ? getValidInvoiceVatLines(draft)
          : [];

      const invoiceEntries: Entry[] = (() => {
      if (splitLines.length) {
        const salesLines = draft.type === "income" ? resolveSalesInvoiceLines(salesDraftLines(draft), draft.salesVat) : [];
        return splitLines.map((line, index) => {
          return ({
          id: uid(),
          documentId: draft.documentId,
          date: draft.date || today,
          salesVat: salesLines[index]?.salesVat,
          vatDate: vatDate !== draft.date ? vatDate : undefined,
          invoiceNumber: draft.invoiceNumber.trim() || undefined,
          description: `${draft.description.trim()} · ${line.vatRate}% btw`,
          relation: draft.relation.trim() || "Onbekende relatie",
          category: line.category || draft.category || entryCategories[draft.type][0],
          type: draft.type,
          purchaseVat: draft.type === "expense" ? draft.purchaseVat || undefined : undefined,
          amount: line.parsedAmount,
          vatRate: line.parsedVatRate,
          status: draft.status,
          paidDate: draft.status === "paid" ? draft.paidDate || draft.date || today : undefined,
        }); });
      }

      if (!isValidBookingAmount(draftAmount)) return [];

      return [
        {
          id: uid(),
          documentId: draft.documentId,
          date: draft.date || today,
          salesVat,
          vatDate: vatDate !== draft.date ? vatDate : undefined,
          invoiceNumber: draft.invoiceNumber.trim() || undefined,
          description: draft.description.trim(),
          relation: draft.relation.trim() || "Onbekende relatie",
          category: draft.category || entryCategories[draft.type][0],
          type: draft.type,
          purchaseVat: draft.type === "expense" ? draft.purchaseVat || undefined : undefined,
          amount: draftAmount,
          vatRate: Number(draft.vatRate),
          status: draft.status,
          paidDate: draft.status === "paid" ? draft.paidDate || draft.date || today : undefined,
        },
      ];
      })();
      return draft.type === "expense" ? prepareExpenseTaxLines(invoiceEntries, draft.expenseTaxRule ?? "standard", draft.nonDeductibleNote ?? "", draft.inputVatBlocked, parseAmountInput(draft.nonDeductibleAmount ?? "") ?? 0, Number(vatDeductionPercent), !splitLines.length ? parseAmountInput(invoiceExpenseTax(draft, Number(vatDeductionPercent)).gross) ?? undefined : undefined) : invoiceEntries;
    });

    const correctionError = deferredVatError(active.entries, entries, vatDeductionPercent);
    if (correctionError) { setInvoiceImportStatus(correctionError); return; }
    updateActive({
      ...active,
      entries: [...entries, ...active.entries],
    });
    setInvoiceDrafts((items) =>
      items.filter((draft) => !bookableInvoiceDrafts.some((booked) => booked.id === draft.id)),
    );
    setInvoiceImportStatus(`${entries.length} factuur/facturen geboekt.`);
    setTab("entries");
  };

  const bookSpreadsheetEntries = (rows: SpreadsheetEntry[]) => {
    // Check against the current administration again at commit time, after preview.
    if (!rows.length || rows.some((row) => !row.invoiceNumber.trim() || !row.relation.trim() || !spreadsheetDate(row.date) || Number(row.date.slice(0, 4)) !== active.fiscalYear ||
      !Number.isFinite(row.amount) || row.amount === 0 || ![0, 9, 21].includes(row.vatRate) || !Number.isFinite(row.invoiceVatAmount) ||
      row.status === "paid" && !spreadsheetDate(row.paidDate ?? "") ||
      hasDuplicateSalesInvoice(active.entries, row.invoiceNumber) || activeInvoiceDrafts.some((draft) => draft.type === "income" && draft.invoiceNumber.trim().toLowerCase() === row.invoiceNumber.trim().toLowerCase()))) {
      setInvoiceImportStatus("Excel-selectie niet geboekt: controleer datums, bedragen, betaalgegevens en factuurnummers. Een nummer kan ook al in de werkvoorraad staan.");
      return false;
    }
    const entries: Entry[] = rows.map((row) => ({ ...row, id: uid(), salesVat: salesVatDetails({ ...emptySalesVat }) }));
    updateActive({ ...active, entries: [...entries, ...active.entries] });
    setInvoiceImportStatus(`${new Set(rows.map((row) => row.invoiceNumber.trim().toLowerCase())).size} verkoopfacturen uit Excel toegevoegd (${entries.length} boekingsregels). De bestaande boekingen zijn behouden.`);
    setPeriod("year");
    setTab("entries");
    return true;
  };

  const bookSpreadsheetWithBank = (rows: SpreadsheetEntry[], input: BankReconciliationInput) => {
    try {
      if (rows.some((row) => row.status !== "open" || !row.invoiceNumber.trim() || !row.relation.trim() || !spreadsheetDate(row.date) || Number(row.date.slice(0, 4)) !== active.fiscalYear || !Number.isFinite(row.amount) || row.amount === 0 || ![0, 9, 21].includes(row.vatRate) || !Number.isFinite(row.invoiceVatAmount) || hasDuplicateSalesInvoice(active.entries, row.invoiceNumber) || activeInvoiceDrafts.some((draft) => draft.type === "income" && draft.invoiceNumber.trim().toLowerCase() === row.invoiceNumber.trim().toLowerCase()))) throw new Error("Controleer de Excel-selectie; er zijn ongeldige gegevens of dubbele factuurnummers.");
      const added: Entry[] = rows.map((row) => ({ ...row, id: uid(), salesVat: salesVatDetails({ ...emptySalesVat }) }));
      const reconciled = reconcileBankPayments([...added, ...active.entries], active.bankStatements ?? [], input.statements, input.allocations, input.acceptedSimilarIds);
      updateActive({ ...active, entries: reconciled.entries, bankStatements: reconciled.bankStatements });
      setInvoiceImportStatus(`${new Set(rows.map((row) => row.invoiceNumber.toLowerCase())).size} nieuwe facturen toegevoegd; ${reconciled.paidInvoiceCount} facturen aan bankbetalingen gekoppeld. Niet-gekoppelde transacties blijven beschikbaar.`);
      setPeriod("year"); setTab("entries"); return true;
    } catch (error) { setInvoiceImportStatus((error as Error).message); return false; }
  };
  const unlinkBankTransaction = (transactionId: string) => {
    try { const result = unlinkBankPayment(active.entries, active.bankStatements ?? [], transactionId); updateActive({ ...active, entries: result.entries, bankStatements: result.bankStatements }); setInvoiceImportStatus("Betaling en alle bijbehorende facturen ontkoppeld. Die facturen staan weer open; de banktransacties en bron-PDF blijven behouden."); }
    catch (error) { setInvoiceImportStatus((error as Error).message); }
  };

  const saveContact = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextName = contactForm.name.trim();
    if (!nextName) return;

    const existingContact = active.contacts.find((contact) => contact.id === editingContactId);
    const nextContact = createContact(contactForm, editingContactId ?? uid());
    const nextContacts = editingContactId
      ? active.contacts.map((contact) => (contact.id === editingContactId ? nextContact : contact))
      : [nextContact, ...active.contacts];
    const nextEntries =
      existingContact && existingContact.name !== nextName
        ? active.entries.map((entry) =>
            entry.relation === existingContact.name ? { ...entry, relation: nextName } : entry,
          )
        : active.entries;

    updateActive({
      ...active,
      contacts: nextContacts,
      entries: nextEntries,
    });
    setContactForm(emptyContact);
    setEditingContactId(null);
  };

  const selectQuickContact = (contact: Contact) => {
    if (!quickContact || quickContact.administrationId !== active.id) return;
    const existing = active.contacts.find((item) => item.id === contact.id);
    if (existing && existing.type !== quickContact.role && existing.type !== "entrepreneur") {
      updateActive({ ...active, contacts: active.contacts.map((item) => item.id === existing.id ? { ...item, type: "entrepreneur" } : item) });
    }
    if (quickContact.target === "entry") {
      setEntryForm((current) => ({ ...current, relation: contact.name }));
    } else {
      setInvoiceDrafts((items) => items.map((draft) => draft.id === quickContact.draftId && draft.administrationId === active.id ? { ...draft, relation: contact.name } : draft));
    }
    setQuickContact(null);
  };

  const saveQuickContact = (draft: ContactDraft) => {
    if (!quickContact || quickContact.administrationId !== active.id || !draft.name.trim()) return;
    const contact = createContact(draft, uid());
    updateActive({ ...active, contacts: [contact, ...active.contacts] });
    selectQuickContact(contact);
  };

  const searchKvk = async () => {
    const query = kvkQuery.trim();
    if (!query) return;
    setKvkStatus("Zoeken bij KvK...");
    try {
      const response = await fetch(`/api/kvk/search?q=${encodeURIComponent(query)}`);
      const data = (await response.json()) as {
        results?: Array<{ name: string; kvk: string; address: string }>;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error ?? "KvK zoeken mislukt.");
      const first = data.results?.[0];
      if (!first) {
        setKvkStatus("Geen KvK-resultaat gevonden.");
        return;
      }
      setContactForm((current) => current.kind === "private" ? current : { ...current, name: first.name || current.name, kvk: first.kvk || current.kvk, address: first.address || current.address });
      setKvkStatus("Eerste KvK-resultaat ingevuld. Controleer de gegevens.");
    } catch (error) {
      setKvkStatus(
        error instanceof Error
          ? error.message
          : "KvK zoeken is nog niet beschikbaar.",
      );
    }
  };

  const saveSalary = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const selectedEmployee = activePayrollEmployees.find(
      (employee) => employee.id === salaryForm.employeeId,
    );
    const grossSalary = parseDecimal(salaryForm.grossSalary);
    const wageTax = parseDecimal(salaryForm.wageTax);
    const netSalary = parseDecimal(salaryForm.netSalary);
    const salaryYear = getSalaryYear(salaryForm.period) || active.fiscalYear;
    const zvwContributionType = normalizeZvwContributionType(salaryForm.zvwContributionType);
    if (
      !(selectedEmployee || salaryForm.employeeName.trim()) ||
      !salaryForm.period ||
      grossSalary === null ||
      wageTax === null ||
      netSalary === null
    ) {
      return;
    }

    if (activeSalaries.some(s => s.employeeId === selectedEmployee?.id && s.period === salaryForm.period && s.employeePayroll)) { window.alert("Voor deze medewerker en periode bestaat al een loonstrook. Gebruik Loonstrook medewerker."); return; }
    const salary: SalaryRecord = {
      id: editingSalaryId ?? uid(),
      employeeId: selectedEmployee?.id || undefined,
      employeeName: selectedEmployee?.name || salaryForm.employeeName.trim(),
      period: salaryForm.period,
      grossSalary,
      wageTax,
      netSalary,
      employerHealthContribution: calculateZvwContribution(grossSalary, salaryYear, zvwContributionType),
      zvwContributionType,
      status: salaryForm.status,
      paymentDate: salaryForm.paymentDate,
    };

    const existingSalaryEntry = active.entries.find((entry) => entry.salaryRecordId === salary.id);
    const entries = existingSalaryEntry
      ? active.entries.map((entry) =>
          entry.id === existingSalaryEntry.id
            ? buildSalaryExpenseEntry(active, salary, entry.id)
            : entry,
        )
      : active.entries;

    updateActive({
      ...active,
      salaries: editingSalaryId
        ? activeSalaries.map((item) => (item.id === editingSalaryId ? salary : item))
        : [salary, ...activeSalaries],
      entries,
    });
    setSalaryForm({ ...emptySalary, period: salaryForm.period });
    setEditingSalaryId(null);
  };

  const editSalary = (salary: SalaryRecord) => {
    if (salary.employeePayroll) { setTab("employeePayroll"); return; }
    setSalaryForm({
      employeeId: salary.employeeId ?? "",
      employeeName: salary.employeeName,
      period: salary.period,
      grossSalary: String(salary.grossSalary).replace(".", ","),
      wageTax: String(salary.wageTax).replace(".", ","),
      netSalary: String(salary.netSalary).replace(".", ","),
      employerHealthContribution: String(salary.employerHealthContribution).replace(".", ","),
      zvwContributionType: normalizeZvwContributionType(salary.zvwContributionType),
      status: salary.status,
      paymentDate: salary.paymentDate,
    });
    setEditingSalaryId(salary.id);
    setTab("payroll");
  };

  const lookupPayrollAddress = async () => {
    const postalCode = payrollEmployeeForm.postalCode.trim();
    const houseNumber = payrollEmployeeForm.houseNumber.trim();
    if (!postalCode || !houseNumber) {
      setAddressLookupStatus("Vul eerst postcode en huisnummer in.");
      return;
    }

    setAddressLookupStatus("Adres zoeken...");
    try {
      const params = new URLSearchParams({
        postalCode,
        houseNumber,
        addition: payrollEmployeeForm.houseAddition.trim(),
      });
      const response = await fetch(`/api/address/lookup?${params}`);
      const data = (await response.json()) as { address?: string; error?: string };
      if (!response.ok || !data.address) {
        throw new Error(data.error ?? "Adres niet gevonden.");
      }
      setPayrollEmployeeForm({ ...payrollEmployeeForm, address: data.address });
      setAddressLookupStatus("Adres ingevuld. Controleer het adres nog kort.");
    } catch (error) {
      setAddressLookupStatus(
        error instanceof Error ? error.message : "Adres zoeken mislukt.",
      );
    }
  };

  const savePayrollEmployee = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = payrollEmployeeForm.name.trim();
    if (!name) return;

    const employee: PayrollEmployee = {
      id: editingPayrollEmployeeId ?? uid(),
      name,
      birthDate: payrollEmployeeForm.birthDate,
      postalCode: payrollEmployeeForm.postalCode.trim(),
      houseNumber: payrollEmployeeForm.houseNumber.trim(),
      houseAddition: payrollEmployeeForm.houseAddition.trim(),
      address: payrollEmployeeForm.address.trim(),
    };

    const previous = activePayrollEmployees.find(
      (item) => item.id === editingPayrollEmployeeId,
    );
    const payrollEmployees = editingPayrollEmployeeId
      ? activePayrollEmployees.map((item) =>
          item.id === editingPayrollEmployeeId ? employee : item,
        )
      : [employee, ...activePayrollEmployees];
    const salaries =
      previous && previous.name !== employee.name
        ? activeSalaries.map((salary) =>
            salary.employeeId === previous.id && !salary.employeePayroll
              ? { ...salary, employeeName: employee.name }
              : salary,
          )
        : activeSalaries;

    updateActive({
      ...active,
      payrollEmployees,
      salaries,
    });
    setPayrollEmployeeForm(emptyPayrollEmployee);
    setEditingPayrollEmployeeId(null);
    setAddressLookupStatus("");
    if (!salaryForm.employeeId) {
      setSalaryForm({ ...salaryForm, employeeId: employee.id, employeeName: employee.name });
    }
  };

  const editPayrollEmployee = (employee: PayrollEmployee) => {
    setPayrollEmployeeForm({
      name: employee.name,
      birthDate: employee.birthDate,
      postalCode: employee.postalCode,
      houseNumber: employee.houseNumber,
      houseAddition: employee.houseAddition,
      address: employee.address,
    });
    setEditingPayrollEmployeeId(employee.id);
    setAddressLookupStatus("");
  };

  const cancelEditPayrollEmployee = () => {
    setPayrollEmployeeForm(emptyPayrollEmployee);
    setEditingPayrollEmployeeId(null);
    setAddressLookupStatus("");
  };

  const cancelEditSalary = () => {
    setSalaryForm(emptySalary);
    setEditingSalaryId(null);
  };

  const removeSalary = (salaryId: string) => {
    if (activeSalaries.find(s => s.id === salaryId)?.employeePayroll) { setTab("employeePayroll"); return; }
    updateActive({
      ...active,
      salaries: activeSalaries.filter((salary) => salary.id !== salaryId),
      entries: active.entries.filter((entry) => entry.salaryRecordId !== salaryId),
    });
    if (editingSalaryId === salaryId) cancelEditSalary();
  };

  const editContact = (contact: Contact) => {
    setContactForm(toContactDraft(contact));
    setEditingContactId(contact.id);
    setTab("contacts");
  };

  const cancelEditContact = () => {
    setContactForm(emptyContact);
    setEditingContactId(null);
  };

  const removeContact = (contactId: string) => {
    updateActive({
      ...active,
      contacts: active.contacts.filter((contact) => contact.id !== contactId),
    });
    if (editingContactId === contactId) {
      cancelEditContact();
    }
  };

  const removeEntry = (entryId: string) => {
    if (active.entries.find(e => e.id === entryId)?.issuedInvoiceId) { setTab("salesInvoices"); setSaveStatus("Een definitieve verkoopfactuur blijft bewaard. Verwerk de betaling of maak een afzonderlijke correctie."); return; }
    if (active.entries.find((entry) => entry.id === entryId)?.bankPaymentIds?.length) { setEntryVatError("Ontkoppel eerst de bijbehorende bankbetaling bij Facturen inlezen voordat je deze boeking verwijdert."); return; }
    const linkedSalary = activeSalaries.find(s => s.id === active.entries.find(e => e.id === entryId)?.salaryRecordId);
    if (linkedSalary) { setTab(linkedSalary.employeePayroll ? "employeePayroll" : "payroll"); return; }
    if (active.entries.find((entry) => entry.id === entryId)?.payrollDeclarationId) { setTab("payrollTax"); return; }
    updateActive({
      ...active,
      entries: active.entries.filter((entry) => entry.id !== entryId),
    });
    if (editingEntryId === entryId) {
      setEntryForm(emptyEntry);
      setEditingEntryId(null);
    }
  };

  const markSalaryPaid = (salaryId: string) => {
    const salaryPaymentDate =
      activeSalaries.find((salary) => salary.id === salaryId)?.paymentDate || today;
    updateActive({
      ...active,
      salaries: activeSalaries.map((salary) =>
        salary.id === salaryId ? { ...salary, status: "paid" } : salary,
      ),
      entries: active.entries.map((entry) =>
        entry.salaryRecordId === salaryId
          ? { ...entry, status: "paid", paidDate: entry.paidDate || salaryPaymentDate }
          : entry,
      ),
    });
  };

  const bookSalaryAsExpense = (salary: SalaryRecord) => {
    const existingSalaryEntry = active.entries.find((entry) => entry.salaryRecordId === salary.id);
    const salaryEntry = buildSalaryExpenseEntry(active, salary, existingSalaryEntry?.id);
    updateActive({
      ...active,
      entries: existingSalaryEntry
        ? active.entries.map((entry) => (entry.id === existingSalaryEntry.id ? salaryEntry : entry))
        : [salaryEntry, ...active.entries],
    });
  };

  const editEntry = (entry: Entry) => {
    if (entry.transferKind) {
      const previous = entry.transferOriginal;
      if (previous && window.confirm("Oorspronkelijke boeking inclusief eventuele btw herstellen?")) {
        updateActive({ ...active, entries: active.entries.map(item => item.id === entry.id ? previous : item) });
      }
      return;
    }
    if (entry.issuedInvoiceId) { setTab("salesInvoices"); setSaveStatus("Deze boeking hoort bij een definitieve verkoopfactuur en kan niet worden gewijzigd."); return; }
    if (entry.payrollDeclarationId) { setTab("payrollTax"); return; }
    if (entry.balanceOnly && entry.rcDga) { setTab("rc"); return; }
    if (entry.salaryRecordId) { setTab(activeSalaries.find(s => s.id === entry.salaryRecordId)?.employeePayroll ? "employeePayroll" : "payroll"); return; }
    setEntryVatError("");
    setEntryForm({
      paymentMethod: entry.rcDga ? "dga" : "company",
      rcDga: entry.rcDga ?? "",
      wkrType: entry.wkrType ?? "none",
      wkrValue: entry.wkrValue === undefined ? "" : formatDecimalInput(entry.wkrValue),
      date: entry.date,
      salesVat: toSalesVatDraft(entry.salesVat),
      purchaseVat: entry.purchaseVat || "",
      vatDate: entry.vatDate || "invoice",
      invoiceNumber: entry.invoiceNumber ?? "",
      description: entry.description,
      relation: entry.relation === "Onbekende relatie" ? "" : entry.relation,
      type: entry.type,
      category: entry.category,
      amount: String(entry.amount).replace(".", ","),
      amountInclVat: formatDecimalInput(getEntryTotalInclVat(entry)),
      vatRate: String(entry.vatRate),
      vatLines: [
        createInvoiceVatLine(
          entry.category,
          String(entry.amount).replace(".", ","),
          String(entry.vatRate),
        ),
      ],
      status: entry.status,
      paidDate: entry.paidDate ?? "",
      depreciationYears: entry.depreciationYears ? String(entry.depreciationYears) : "none",
      financingPrincipal:
        typeof entry.financingPrincipal === "number"
          ? String(entry.financingPrincipal).replace(".", ",")
          : "",
      financingInterest:
        typeof entry.financingInterest === "number"
          ? String(entry.financingInterest).replace(".", ",")
          : "",
      loanInterestType: entry.loanInterestType ?? "manual",
      loanAnnualRate:
        typeof entry.loanAnnualRate === "number"
          ? String(entry.loanAnnualRate).replace(".", ",")
          : "",
      loanBalanceBeforePayment:
        typeof entry.loanBalanceBeforePayment === "number"
          ? String(entry.loanBalanceBeforePayment).replace(".", ",")
          : "",
      expenseTaxRule: entry.expenseTaxRule ?? (entry.nonDeductibleAmount || entry.nonDeductibleNote || entry.inputVatBlocked ? "manual" : "standard"),
      inputVatBlocked: entry.inputVatBlocked ?? false,
      nonDeductibleAmount:
        typeof entry.nonDeductibleAmount === "number"
          ? String(entry.nonDeductibleAmount).replace(".", ",")
          : "",
      nonDeductibleNote: entry.nonDeductibleNote ?? "",
    });
    setEditingEntryId(entry.id);
    setTab("entries");
  };

  const cancelEditEntry = () => {
    setEntryForm(emptyEntry);
    setEntryVatError("");
    setEditingEntryId(null);
  };

  const markEntryPaid = (entryId: string) => {
    const linkedSalary = activeSalaries.find(s => s.id === active.entries.find(e => e.id === entryId)?.salaryRecordId);
    if (linkedSalary?.employeePayroll) {
      const paid = markEmployeeSalaryPaid(linkedSalary,today);
      updateActive({...active,salaries:activeSalaries.map(s=>s.id===paid.id?paid:s),entries:active.entries.map(e=>e.id===entryId?employeeExpenseEntry(paid,e.id):e)});
      return;
    }
    updateActive({
      ...active,
      entries: active.entries.map((entry) =>
        entry.id === entryId ? { ...entry, status: "paid", paidDate: entry.paidDate || today } : entry,
      ),
    });
  };

  const updateSettings = (field: keyof Administration, value: string | number) => {
    updateActive({ ...active, [field]: value });
  };

  const updateVatDeduction = (
    field: keyof VatDeductionSettings,
    value: string | number | boolean | undefined,
  ) => {
    updateActive({
      ...active,
      vatDeduction: {
        ...vatDeductionSettings,
        [field]: value,
      },
    });
  };

  const useVatTurnoverFromEntries = () => {
    updateActive({
      ...active,
      vatDeduction: {
        ...vatDeductionSettings,
        enabled: true,
        taxableTurnover: taxableIncomeFromEntries,
        exemptTurnover: exemptIncomeFromEntries,
        manualPercent: undefined,
      },
    });
  };

  const beginWorkspaceSession = (data: WorkspaceResponse, pin: string) => {
    if (!data.administrations?.length || !data.profile || !data.revision) throw new Error("De server heeft geen volledige werkruimte teruggegeven. Je lokale kopie is behouden.");
    invoiceIssueAttempt.current = null; setIssuePending(false); setInvoiceSession(n => n + 1);
    const sessionKey = `${recoveryPrefix}${uid()}`;
    pendingCacheKey.current = sessionKey;
    let confirmedCache = JSON.stringify(data.administrations);
    try {
      // Never replace the previous cache unless its differing contents were preserved.
      preserveBrowserCache(window.localStorage, data.administrations, uid());
      setRecoveryCount(browserRecoveryCopies(window.localStorage).length);
      window.localStorage.setItem(storageKey, confirmedCache);
    } catch { setCacheError("De lokale kopie kon niet worden bijgewerkt. Je bestaande lokale gegevens blijven behouden; download de lokale herstelkopieën."); }
    sync.current?.stop();
    sync.current = new WorkspaceSync(data.administrations, data.revision, {
      save: async (value, revision) => {
        const result = await workspaceRequest({ action: "save", pin, administrations: value, revision, purchaseVatVersion: 1 });
        if (!result.revision || !result.profile) throw new Error("De server heeft het opslaan niet bevestigd.");
        return { revision: result.revision, profile: result.profile };
      },
      persist: (pending) => {
        try { window.localStorage.setItem(sessionKey, JSON.stringify(pending)); }
        catch { setCacheError("De lokale herstelkopie kon niet worden bijgewerkt. Download je invoer als backup."); }
      },
      clear: () => {
        try { window.localStorage.removeItem(sessionKey); }
        catch { setCacheError("De lokale herstelkopie kon niet worden bijgewerkt. Download je invoer als backup."); }
      },
      state: (state, message) => {
        setSyncState(state);
        setSaveStatus(message || ({ saved: "Opgeslagen op server", pending: "Nog niet opgeslagen op server", saving: "Opslaan…", error: "Opslaan mislukt", conflict: "Opslaan gestopt: nieuwere serverversie" })[state]);
      },
      saved: (profile, value) => {
        setWorkspaceProfile(profile);
        try {
          // An older tab may still write the legacy cache; preserve its copy too.
          if (window.localStorage.getItem(storageKey) !== confirmedCache) preserveBrowserCache(window.localStorage, value, uid());
          confirmedCache = JSON.stringify(value);
          window.localStorage.setItem(storageKey, confirmedCache);
        } catch { setCacheError("De server heeft je invoer opgeslagen, maar de lokale kopie kon niet worden bijgewerkt."); }
      },
    });
    setAdministrations(data.administrations);
    setActiveId(data.administrations[0].id);
    setWorkspaceProfile(data.profile);
    setWorkspacePin(pin);
    setSyncState("saved");
    setWorkspaceState("unlocked");
    setSaveStatus("Opgeslagen op server");
  };

  const issueSalesInvoice = async (draft: SalesInvoiceDraft) => {
    if (issueInFlight.current) throw new Error("De factuur wordt al verwerkt.");
    if (!invoiceIssueAttempt.current) {
      if (!sync.current?.matchesConfirmed(administrations) || syncState !== "saved" || JSON.stringify(active.salesInvoiceDraft) !== JSON.stringify(draft)) throw new Error("Sla het concept op en wacht op bevestiging van de server.");
      invoiceIssueAttempt.current = { id: draft.id, revision: sync.current.revisionToken, draft };
      setIssuePending(true);
      sync.current.stop();
    }
    const attempt = invoiceIssueAttempt.current;
    if (attempt.id !== draft.id) throw new Error("Controleer eerst de uitgifte van het vorige concept.");
    const adminId = active.id;
    issueInFlight.current = true; setIssuingInvoice(true);
    try {
      const data = await workspaceRequest({ action: "issueSalesInvoice", pin: workspacePin, revision: attempt.revision, administrationId: adminId, draft: attempt.draft });
      beginWorkspaceSession(data, workspacePin); setActiveId(adminId); setTab("salesInvoices"); invoiceIssueAttempt.current = null;
    } catch (error) {
      // Only an explicit rejection is safe to reopen for editing. A lost response may already have committed.
      if (error instanceof WorkspaceSaveError && ["INVOICE_INVALID", "REVISION_CONFLICT"].includes(error.code)) {
        try {
          const current = await workspaceRequest({ action: "login", pin: workspacePin });
          beginWorkspaceSession(current, workspacePin); setActiveId(adminId); invoiceIssueAttempt.current = null;
        } catch { throw new WorkspaceSaveError("De uitgifte kon niet worden gecontroleerd. Probeer hetzelfde verzoek opnieuw.", "ISSUE_UNCERTAIN"); }
        throw error;
      }
      setSyncState("conflict"); setSaveStatus("Uitgifte nog niet bevestigd. Controleer hetzelfde verzoek bij Verkoopfacturen maken.");
      throw new WorkspaceSaveError("De uitgifte is nog niet bevestigd. Gebruik ‘Uitgifte opnieuw controleren’.", "ISSUE_UNCERTAIN");
    } finally { issueInFlight.current = false; setIssuingInvoice(false); }
  };

  const setupWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setWorkspaceError("");
    try {
      const data = await workspaceRequest({
        action: "setup",
        workspaceName: setupForm.workspaceName,
        email: setupForm.email,
        pin: setupForm.pin,
        administrations,
      });
      beginWorkspaceSession(data, setupForm.pin);
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : "Instellen mislukt");
    }
  };

  const unlockWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setWorkspaceError("");
    try {
      const data = await workspaceRequest({ action: "login", pin: workspacePin });
      beginWorkspaceSession(data, workspacePin);
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : "Ontgrendelen mislukt");
    }
  };

  const lockWorkspace = () => {
    if (sync.current?.dirty) {
      setSaveStatus("Je invoer is nog niet opgeslagen op server. Probeer opnieuw of download eerst een backup.");
      void sync.current.flush();
      return;
    }
    sync.current?.stop();
    sync.current = null;
    setWorkspacePin("");
    setWorkspaceState("locked");
    setSaveStatus("Werkruimte vergrendeld");
  };

  const downloadEntries = () => {
    downloadBlob(`${periodFileBase}-boekingen.pdf`, buildEntriesPdf(active, filteredEntries, periodLabel));
  };

  const downloadReport = () => {
    downloadBlob(`${periodFileBase}-overzicht.pdf`, buildReportPdf(active, summary, periodLabel));
  };

  const downloadMonthlyReport = () => {
    downloadBlob(
      `${administrationFileBase}-maandelijks-financieel-overzicht.pdf`,
      buildMonthlyReportPdf(active, active.entries, vatDeductionPercent),
    );
  };

  const downloadProfitLoss = () => {
    downloadBlob(
      `${periodFileBase}-winst-en-verliesrekening.pdf`,
      buildProfitLossPdf(active, profitLossStatement, periodLabel),
    );
  };

  const downloadVatOverview = () => {
    downloadBlob(
      `${vatPdfMonth === "period" ? periodFileBase : `${safeFileName(active.name)}-${active.fiscalYear}-${vatPdfMonth}`}-btw-overzicht.pdf`,
      buildVatOverviewPdf(active,
        vatPdfMonth === "period" ? vatOverview : buildVatOverview(filterVatMonth(active.entries, `${active.fiscalYear}-${vatPdfMonth}`), vatDeductionPercent),
        vatPdfMonth === "period" ? periodLabel : monthLabel(`${active.fiscalYear}-${vatPdfMonth}`)),
    );
  };

  const downloadFinancePdf = (title: string, label: string, sections: FinanceSection[]) => {
    downloadBlob(`${administrationFileBase}-${safeFileName(title)}-${safeFileName(label)}.pdf`, buildTablePdf(active, title, label, sections));
  };

  const processPayrollDeclaration = (declaration: PayrollDeclaration) => {
    const salaries = activeSalaries.filter((salary) => salary.period === declaration.period);
    if (!salaries.length) return;
    let entries = [...active.entries];
    for (const salary of salaries) {
      const existing = entries.find((entry) => entry.salaryRecordId === salary.id);
      const entry = buildSalaryExpenseEntry(active, salary, existing?.id);
      entries = [...entries.filter((item) => item.salaryRecordId !== salary.id), entry];
    }
    const processed = { ...declaration, processed: true };
    updateActive({ ...active, entries,
      payrollDeclarations: (active.payrollDeclarations ?? []).map((item) => item.id === processed.id ? processed : item),
    });
  };

  const downloadPdfReport = () => {
    downloadBlob(
      `${periodFileBase}-rapport.pdf`,
      buildPdfReport(active, filteredEntries, summary, periodLabel, quarterSummaries),
    );
  };

  const downloadContacts = () => {
    downloadBlob(`${administrationFileBase}-relaties.pdf`, buildContactsPdf(active));
  };

  const downloadPayrollOverview = () => {
    downloadBlob(
      `${administrationFileBase}-salarisoverzicht.pdf`,
      buildPayrollOverviewPdf(active, fiscalYearSalaries),
    );
  };

  const downloadPayslip = (salary: SalaryRecord) => {
    downloadBlob(
      `${administrationFileBase}-${salary.period}-loonstrook-${safeFileName(salary.employeeName)}.pdf`,
      buildPayslipPdf(active, salary, fiscalYearSalaries),
    );
  };

  const downloadAnnualIncomeStatement = (employeeName: string, employeeSalaries: SalaryRecord[]) => {
    downloadBlob(
      `${administrationFileBase}-jaaropgave-${safeFileName(employeeName)}.pdf`,
      buildAnnualIncomeStatementPdf(active, employeeName, employeeSalaries),
    );
  };

  const downloadBackup = () => {
    downloadTextFile(
      `${administrationFileBase}-backup.json`,
      JSON.stringify(active, null, 2),
      "application/json;charset=utf-8",
    );
  };

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const contents = await file.text();
      const parsed = JSON.parse(contents) as unknown;
      if (!isAdministration(parsed)) {
        setSaveStatus("Backupbestand is geen geldige administratie");
        return;
      }

      const imported = {
        ...parsed,
        id: uid(),
        name: `${parsed.name} (teruggezet)`,
      };

      setAdministrations((items) => [imported, ...items]);
      setActiveId(imported.id);
      setTab("overview");
      setSaveStatus("Backup teruggezet");
    } catch {
      setSaveStatus("Backup terugzetten mislukt");
    }
  };

  const filingSnapshot = (year: number, selectedPeriod: string): FilingSnapshot => {
    const entries = selectedPeriod.startsWith("m") ? filterVatMonth(active.entries, `${year}-${selectedPeriod.slice(1)}`) : filterVatPeriod(active.entries, year, selectedPeriod as PeriodKey);
    const overview = buildVatOverview(entries, vatDeductionPercent);
    const labels: Record<string, string> = { "2a": "Naar cliënt verlegde btw (binnenland)", "1a": "Leveringen/diensten hoog tarief", "1b": "Leveringen/diensten laag tarief", "1e": "Nederlandse 0%-omzet", "3a": "Uitvoer goederen buiten EU", "3b": "EU-goederen en -diensten", "3c": "Installatie-/afstandsverkopen lokaal" };
    return { year, period: selectedPeriod, label: selectedPeriod.startsWith("m") ? monthLabel(`${year}-${selectedPeriod.slice(1)}`).replace(String(year), "").trim() : getPeriodLabel(selectedPeriod as PeriodKey), capturedAt: new Date().toISOString(),
      rows: overview.international.rubrics.map((row) => ({ ...row, label: labels[row.code] || row.code })), inputVat: overview.deductibleInputVatTotal, balance: overview.vatBalance,
      icpTotal: overview.international.icpTotal, icpDifference: overview.international.icpDifference, entryCount: vatEntries(entries).length, entryIds: vatEntries(entries).map((entry) => entry.id).sort() };
  };
  const downloadFilingSnapshot = (snapshot: FilingSnapshot) => downloadBlob(`${safeFileName(active.name)}-${snapshot.year}-${snapshot.period}-aangiftecontrole.pdf`, buildTablePdf({ ...active, fiscalYear: snapshot.year }, "Aangiftecontrole (geen indieningsbewijs)", `${snapshot.label} ${snapshot.year}`, [
    { title: "Bewaarde controlecijfers / ondersteunde rubrieken", headers: ["Rubriek", "Omschrijving", "Grondslag", "Btw"], widths: [50, 221, 120, 120], rows: [...snapshot.rows.map((row) => [row.code, row.label, money.format(row.basis), money.format(row.vat)]), ["5b", "Aftrekbare voorbelasting", "", money.format(snapshot.inputVat)]] },
    { title: "Aansluiting en saldo", headers: ["Onderdeel", "Bedrag"], widths: [340,171], rows: [["Saldo volgens ondersteunde rubrieken", money.format(snapshot.balance)], ["ICP totaal", money.format(snapshot.icpTotal)], ["Verschil met 3b", money.format(snapshot.icpDifference)], ["Cijfers vastgelegd op", formatDutchTimestamp(snapshot.capturedAt)]] }
  ]));

  if (workspaceState !== "unlocked") {
    return (
      <WorkspaceGate
        error={workspaceError}
        onLogin={unlockWorkspace}
        onSetup={setupWorkspace}
        pin={workspacePin}
        profile={workspaceProfile}
        setPin={setWorkspacePin}
        setSetupForm={setSetupForm}
        setupForm={setupForm}
        state={workspaceState}
      />
    );
  }

  const storageNotice = <>
    {syncState !== "saved" && <div role="status" aria-live="polite" className={`mb-4 rounded-2xl border p-4 text-sm ${syncState === "error" || syncState === "conflict" ? "border-red-300 bg-red-50 text-red-950" : "border-amber-300 bg-amber-50 text-amber-950"}`}>
      <strong>{saveStatus}</strong>
      <p className="mt-1">{syncState === "conflict" ? "Je invoer staat nog in dit scherm. Download eerst je backup. Open daarna de nieuwste serverversie en vergelijk beide kopieën voordat je verder boekt." : "Je laatste wijzigingen zijn nog niet bevestigd door de server. Houd dit scherm open totdat het opslaan is voltooid."}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        {(syncState === "error" || syncState === "pending") && <button className="secondary-button" onClick={() => { void sync.current?.flush(); }}>Opnieuw opslaan</button>}
        <button className="secondary-button" onClick={downloadBackup}>Download backup van {active.name}</button>
        <button className="secondary-button" onClick={() => downloadTextFile("BoekBalans-niet-opgeslagen-werkruimte.json", JSON.stringify({ administrations }, null, 2))}>Download alle invoer</button>
      </div>
    </div>}
    {(recoveryCount > 0 || cacheError) && <div role="status" className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <strong>{cacheError || `${recoveryCount} lokale herstelkopie(ën) bewaard`}</strong>
      {recoveryCount > 0 && <p className="mt-1">Er zijn lokale kopieën die afwijken van de serverversie. Download en controleer deze op ontbrekende invoer.</p>}
      <button className="secondary-button mt-3" onClick={() => {
        try { downloadTextFile("BoekBalans-lokale-herstelkopieen.json", JSON.stringify({ browserCache: window.localStorage.getItem(storageKey), copies: browserRecoveryCopies(window.localStorage, pendingCacheKey.current) }, null, 2)); }
        catch { setCacheError("Lokale herstelkopieën konden niet worden gelezen."); }
      }}>Download lokale herstelkopieën</button>
    </div>}
  </>;

  if (tab === "filings") return <>{storageNotice}<FilingWorkspace key={active.id} name={active.name} administrationId={active.id} year={active.fiscalYear} pin={workspacePin} dossiers={active.filingDossiers ?? []}
    saveStatus={saveStatus} buildSnapshot={filingSnapshot} onSave={(filingDossiers) => updateActive({ ...active, filingDossiers })} onPdf={downloadFilingSnapshot} onExit={() => setTab("overview")}
    payroll={<PayrollTaxPanel key={`${active.id}-${active.fiscalYear}`} admin={active} onChange={(next) => updateActive({ ...active, ...next })} onProcess={processPayrollDeclaration} onPdf={downloadFinancePdf} />} /></>;

  return (
    <>
    <main inert={issuePending || undefined} className="app-shell min-h-screen bg-[var(--surface)] text-[var(--ink)]">
      <div className="grid min-h-screen workspace-layout">
        <aside className="workspace-sidebar">
          <button className="workspace-brand" onClick={() => setTab("clients")}><span className="brand-mark">B<span>·</span>B</span><span><strong>BoekBalans</strong><small>Helder in je administratie.</small></span></button>
          <div className="sidebar-section"><span>WERKRUIMTE</span><button className={`sidebar-link ${tab === "clients" ? "is-active" : ""}`} onClick={() => setTab("clients")}><i>▦</i> Klanten & administraties</button></div>
          <div className="sidebar-section"><span>ACTIEVE ADMINISTRATIE</span><select className="sidebar-client-select" aria-label="Wissel administratie" value={active.id} onChange={(event) => openAdministration(event.target.value)}>{administrations.map((admin) => <option key={admin.id} value={admin.id}>{admin.name}</option>)}</select></div>
          <nav aria-label="Administratie" className="sidebar-section">{[["overview", "Overzicht", "01"], ["entries", "Boekingen", "02"], ["invoices", "Facturen inlezen", "03"], ["salesInvoices", "Verkoopfacturen maken", "+"], ["documents", "Documenten", "04"], ["filings", "Aangiftewerkruimte", "05"], ["contacts", "Klanten & leveranciers", "06"]].map(([key,label,icon]) => <button key={key} className={`sidebar-link ${tab === key ? "is-active" : ""}`} onClick={() => setTab(key as TabKey)}><i>{icon}</i>{label}</button>)}</nav>
          <details className="sidebar-section" open={["payroll","employeePayroll","payrollTax","wkr","rc"].includes(tab)}><summary>SALARIS & DGA</summary>{[["payroll","Salarissen"],["employeePayroll","Medewerkerloonstroken"],["payrollTax","Loonheffingen"],["wkr","Werkkostenregeling"],["rc","Rekening-courant DGA"]].map(([key,label]) => <button key={key} className={`sidebar-link ${tab === key ? "is-active" : ""}`} onClick={() => setTab(key as TabKey)}>{label}</button>)}</details>
          <nav className="sidebar-section">{[["questions",`Vraagposten (${questions.length})`],["checks",`Controles${checkCount ? ` (${checkCount})` : ""}`],["reports","Rapporten & downloads"],["settings","Instellingen"]].map(([key,label]) => <button className={`sidebar-link ${tab === key ? "is-active" : ""}`} key={key} onClick={() => setTab(key as TabKey)}>{label}</button>)}</nav>
          <div className="sidebar-footer"><span className="live-dot" style={{ background: syncState === "saved" ? "var(--teal)" : "#b45309" }} /><small aria-live="polite">{saveStatus}</small><button onClick={lockWorkspace}>Vergrendel</button></div>
        </aside>

        <section className="min-w-0 px-5 py-5 md:px-8">
          {storageNotice}
          <div className="workspace-breadcrumb"><span>Werkruimte</span><span>/</span><strong>{tab === "clients" ? "Klanten & administraties" : active.name}</strong><span className="workspace-breadcrumb-right">{workspaceProfile?.workspaceName || "BoekBalans"}</span></div>
          {tab !== "clients" && <><header className="hero-panel">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--teal)]">
                Actieve administratie
              </p>
              <h2 className="mt-1 text-3xl font-semibold md:text-4xl">{active.name}</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--muted)]">
                Boekjaar {active.fiscalYear} · {active.owner || "Jouw administratie, overzichtelijk op één plek."}
              </p>
            </div>
            <div className="action-row">
              <label className="period-control">
                <span>Periode</span>
                <select value={period} onChange={(event) => setPeriod(event.target.value as PeriodKey)}>
                  {periodOptions.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <button className="primary-button" onClick={() => setTab("invoices")}>+ Facturen toevoegen</button>
            </div>
          </header>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Omzet" value={money.format(summary.revenue)} accent="teal" />
            <Metric label="Kosten" value={money.format(summary.costs)} accent="coral" />
            <Metric
              label="Resultaat"
              value={money.format(profit)}
              accent={profit >= 0 ? "blue" : "coral"}
            />
            <Metric label="Open posten" value={money.format(summary.open)} accent="yellow" />
          </div>

          </>}
          {tab === "clients" && <ClientWorkspace clients={administrations} onOpen={openAdministration} onCreate={createClient} />}
          {tab === "documents" && <DocumentsPanel key={`${active.id}-${active.fiscalYear}`} administrationId={active.id} pin={workspacePin} year={active.fiscalYear} />}
          {tab === "salesInvoices" && <SalesInvoicePanel key={`${active.id}-${active.fiscalYear}-${invoiceSession}`} admin={active} saved={syncState === "saved" && !issuePending} onSave={draft => setAdministrations(current => current.map(a => a.id === active.id ? { ...a, salesInvoiceDraft: draft } : a))} onContact={contact => setAdministrations(current => current.map(a => a.id === active.id ? { ...a, contacts: [...a.contacts, contact] } : a))} onIssue={issueSalesInvoice} onDownload={async invoice => { await downloadAdministrationDocument(workspacePin, active.id, invoice.documentId); }} />}

          {tab === "overview" && <div className="quick-action-grid"><button onClick={() => { cancelEditEntry(); setEntryForm({ ...emptyEntry, type: "expense", category: entryCategories.expense[0] }); setTab("entries"); }}><span>01 / INVOEREN</span><strong>Een boeking toevoegen ↗</strong><small>Inkomsten en uitgaven vastleggen</small></button><button onClick={() => setTab("documents")}><span>02 / BEWAREN</span><strong>Je documentdossier ↗</strong><small>Alle stukken bij de administratie</small></button><button onClick={() => setTab("filings")}><span>03 / CONTROLEREN</span><strong>Een aangifte voorbereiden ↗</strong><small>Een eigen werkruimte voor je aangifte</small></button></div>}

          {tab === "overview" && (
            <div className="mt-6 grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
              <section className="panel">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">{periodLabel} · {active.fiscalYear}</p>
                    <h3>Financiele stand</h3>
                  </div>
                  <span className="status-pill">
                    {summary.openCount ? `${summary.openCount} open` : "Alles betaald"}
                  </span>
                </div>

                <div className="mt-5 h-64 rounded-lg border border-[var(--line)] bg-white p-4">
                  <div className="flex h-full items-end gap-4">
                    <Bar label="Omzet" value={summary.revenue} max={Math.max(summary.revenue, summary.costs, profit, 1)} color="var(--teal)" />
                    <Bar label="Kosten" value={summary.costs} max={Math.max(summary.revenue, summary.costs, profit, 1)} color="var(--coral)" />
                    <Bar label="Resultaat" value={Math.max(profit, 0)} max={Math.max(summary.revenue, summary.costs, profit, 1)} color="var(--blue)" />
                  </div>
                </div>
              </section>

              <section className="panel">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Vandaag handig</p>
                    <h3>Aandacht nodig</h3>
                  </div>
                </div>
                <div className="mt-4 space-y-3">
                  <Notice
                    label="Btw saldo"
                    text={`${money.format(Math.abs(vatBalance))} ${vatBalance >= 0 ? "te betalen" : "terug te vragen"}`}
                  />
                  <Notice
                    label="Open posten"
                    text={`${summary.openCount} boekingen staan nog open`}
                  />
                  <Notice
                    label="Relaties"
                    text={`${active.contacts.length} klanten en leveranciers vastgelegd`}
                  />
                  <Notice
                    label="Afschrijvingen"
                    text={`${summary.depreciationCount} investering(en), ${money.format(summary.annualDepreciation)} per jaar`}
                  />
                </div>
              </section>

              <section className="panel xl:col-span-2">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Recente activiteit</p>
                    <h3>Laatste boekingen</h3>
                    <p className="mt-1 text-xs font-semibold text-[var(--muted)]">{periodLabel}</p>
                  </div>
                  <button className="secondary-button" onClick={() => setTab("entries")}>
                    Alles bekijken
                  </button>
                </div>
                <CompactEntries entries={latestEntries} />
              </section>
            </div>
          )}

          {tab === "entries" && (
            <div className="mt-6 grid gap-5">
              {editedSalesEntry?.reviewNote && <p className="panel">Vraagpost · {editedSalesEntry.reviewNote} Controleer categorie en btw. Bij opslaan wordt de bestaande post vervangen.</p>}
              <section className="panel entry-workbench">
                <div className="section-title invoice-editor-heading">
                  <div>
                    <p className="eyebrow">{active.name + " · " + active.fiscalYear}</p>
                    <h3>{editingEntryId ? "Factuur bewerken" : entryForm.type === "income" ? "Verkoopfactuur inboeken" : "Inkoopfactuur inboeken"}</h3>
                    <p className="mt-1 text-sm text-[var(--muted)]">Van factuurgegevens naar een gecontroleerde boeking, op één scherm.</p>
                  </div>
                  {editingEntryId ? (
                    <button className="ghost-button" onClick={cancelEditEntry} type="button">
                      Annuleer
                    </button>
                  ) : null}
                </div>
                <form className="invoice-editor-form" onSubmit={addEntry}>
<div className="invoice-editor-toolbar">
                  <div className="segmented-control">
                    <button
                      className={entryForm.type === "income" ? "is-active" : ""}
                      onClick={() =>
                        entryForm.type !== "income" && setEntryForm({
                          ...entryForm,
                          type: "income",
                          category: entryCategories.income[0],
                          relation: "",
                          vatLines: [createInvoiceVatLine(entryCategories.income[0], entryForm.amount, entryForm.vatRate)],
                          depreciationYears: "none",
                          financingPrincipal: "",
                          financingInterest: "",
                          loanInterestType: "manual",
                          loanAnnualRate: "",
                          loanBalanceBeforePayment: "",
                          nonDeductibleAmount: "",
                          nonDeductibleNote: "",
                        })
                      }
                      type="button"
                    >
                      Verkoopfactuur
                    </button>
                    <button
                      className={entryForm.type === "expense" ? "is-active" : ""}
                      onClick={() =>
                        entryForm.type !== "expense" && setEntryForm({
                          ...entryForm,
                          type: "expense",
                          category: entryCategories.expense[0],
                          relation: "",
                          vatLines: [createInvoiceVatLine(entryCategories.expense[0], entryForm.amount, entryForm.vatRate)],
                          depreciationYears: "none",
                          financingPrincipal: "",
                          financingInterest: "",
                          loanInterestType: "manual",
                          loanAnnualRate: "",
                          loanBalanceBeforePayment: "",
                        })
                      }
                      type="button"
                    >
                      Inkoopfactuur / bon
                    </button>
                  </div>
<span className="invoice-editor-context">{editingEntryId ? "Bestaande boeking aanpassen" : "Nieuwe factuur vastleggen"}</span></div>
<div className="invoice-editor-layout"><div className="invoice-editor-main">
<section className="invoice-editor-section" aria-labelledby="entry-metadata-title"><h4 id="entry-metadata-title">Factuurgegevens</h4><div className="invoice-metadata-grid">                    <div className="invoice-relation-field"><RelationPicker value={entryForm.relation} onChange={(relation) => setEntryForm({ ...entryForm, relation })} contacts={relationSuggestions} role={entryForm.type === "income" ? "customer" : "supplier"} onAdd={() => setQuickContact({ administrationId: active.id, target: "entry", initialName: entryForm.relation, role: entryForm.type === "income" ? "customer" : "supplier" })} /></div>
                    <Field label="Factuurdatum">
                      <DutchDateInput className="input"  value={entryForm.date} onChange={(event) => setEntryForm({ ...entryForm, date: event.target.value })} />
                    </Field>
                    {entryVatError && <p role="alert" className="invoice-form-error text-sm text-red-700">{entryVatError}</p>}
                    <div className="grid gap-1 text-sm font-semibold text-[var(--ink)]">
                      <label htmlFor="entry-invoice-number">Factuurnummer</label>
                      <input
                        id="entry-invoice-number"
                        className="input"
                        placeholder="Bijv. 2026-0161"
                        value={useAutomaticInvoiceNumber ? nextSalesInvoiceNumber : entryForm.invoiceNumber}
                        readOnly={useAutomaticInvoiceNumber}
                        aria-invalid={duplicateSalesInvoiceNumber}
                        onChange={(event) => setEntryForm({ ...entryForm, invoiceNumber: event.target.value })}
                      />
                      {entryForm.type === "income" && !editingEntryId && (
                        <label className="mt-2 flex items-center gap-2 text-xs text-[var(--muted)]">
                          <input type="checkbox" checked={active.autoInvoiceNumbering !== false}
                            onChange={(event) => {
                              updateActive({ ...active, autoInvoiceNumbering: event.target.checked });
                              setEntryForm({ ...entryForm, invoiceNumber: "" });
                            }} />
                          Automatisch doornummeren
                        </label>
                      )}
                      {duplicateSalesInvoiceNumber && <p role="alert" className="mt-2 text-xs text-red-700">Dit verkoopfactuurnummer bestaat al. Gebruik een ander nummer.</p>}
                    </div>
                    <div className="invoice-vat-period">{entryForm.type === "expense" && <VatPeriodField reverseCharge={entryForm.purchaseVat === "nl_reverse"} date={entryForm.date} selection={entryForm.vatDate} year={active.fiscalYear} period={period} onChange={(vatDate) => { setEntryVatError(""); setEntryForm({ ...entryForm, vatDate }); }} />}</div>
                    <div className="invoice-description-field"><Field label="Omschrijving">
                      <textarea className="input" rows={3} placeholder="Waar gaat deze factuur over?" value={entryForm.description} onChange={(event) => setEntryForm({ ...entryForm, description: event.target.value })} />
                    </Field></div>
</div></section>
                  {(
                    <div className="entry-vat-lines invoice-editor-section">
                      <div className="section-title">
                        <div>
                          <h4>Factuurregels</h4>
                          <p className="invoice-section-caption">Bedragen, categorie en btw bij elkaar.</p>
                        </div>
                        <button
                          className="secondary-button"
                          disabled={Boolean(editingEntryId)}
                          onClick={addEntryVatLine}
                          type="button"
                        >
                          Regel toevoegen
                        </button>
                      </div>
                      {!entryUsesSplitVatLines && <div className="invoice-amount-grid">
<div className="invoice-category-field">                    <Field label="Categorie">
                      <select
                        className="input"
                        value={entryForm.category}
                        disabled={entryUsesSplitVatLines}
                        onChange={(event) => {
                          const category = event.target.value;
                          setEntryForm({
                            ...entryForm,
                            category,
                            vatLines:
                              entryForm.vatLines.length === 1
                                ? [{ ...entryForm.vatLines[0], category }]
                                : entryForm.vatLines,
                            depreciationYears: category === "Investeringen" ? entryForm.depreciationYears : "none",
                            financingPrincipal:
                              category === loanCategory ? entryForm.financingPrincipal : "",
                            financingInterest:
                              category === loanCategory ? entryForm.financingInterest : "",
                            loanInterestType:
                              category === loanCategory ? entryForm.loanInterestType : "manual",
                            loanAnnualRate:
                              category === loanCategory ? entryForm.loanAnnualRate : "",
                            loanBalanceBeforePayment:
                              category === loanCategory ? entryForm.loanBalanceBeforePayment : "",
                          });
                        }}
                      >
                        {entryCategories[entryForm.type].map((category) => (
                          <option key={category} value={category}>
                            {category}
                          </option>
                        ))}
                      </select>
                    </Field></div>
                    <Field label="Bedrag incl. btw">
                      <input
                        className="input"
                        inputMode="decimal"
                        placeholder="Bijv. 121,00"
                        readOnly={entryUsesSplitVatLines || entryForm.type === "income" && isForeignVat(entryForm.salesVat.treatment)}
                        value={
                          !entryUsesSplitVatLines && entryForm.type === "income" && isForeignVat(entryForm.salesVat.treatment)
                            ? formatDecimalInput((parseAmountInput(entryForm.amount) ?? 0) + (salesVatDetails(entryForm.salesVat)?.foreignVatAmount || 0))
                            : entryUsesSplitVatLines
                            ? entryVatLinesInclTotal !== 0
                              ? formatDecimalInput(roundCents(entryVatLinesInclTotal))
                              : ""
                            : entryForm.amountInclVat
                        }
                        onChange={(event) => {
                          const amountInclVat = event.target.value;
                          const amount = calculateExclusiveAmountInput(amountInclVat, entryForm.type === "expense" && entryForm.purchaseVat === "nl_reverse" ? "0" : entryForm.vatRate);
                          setEntryForm(applyLoanInterestCalculation({
                            ...entryForm,
                            amountInclVat,
                            amount,
                            vatLines:
                              entryForm.vatLines.length === 1
                                ? [{ ...entryForm.vatLines[0], amount }]
                                : entryForm.vatLines,
                          }));
                        }}
                      />
                    </Field>
                    <Field label="Bedrag excl. btw">
                      <input
                        className="input"
                        inputMode="decimal"
                        readOnly={entryUsesSplitVatLines}
                        value={
                          entryUsesSplitVatLines
                            ? entryVatLinesTotal !== 0
                              ? formatDecimalInput(entryVatLinesTotal)
                              : ""
                            : entryForm.amount
                        }
                        onChange={(event) => {
                          const amount = event.target.value;
                          setEntryForm(applyLoanInterestCalculation({
                            ...entryForm,
                            amount,
                            amountInclVat: calculateInclusiveAmountInput(amount, entryForm.type === "expense" && entryForm.purchaseVat === "nl_reverse" ? "0" : entryForm.vatRate),
                            vatLines:
                              entryForm.vatLines.length === 1
                                ? [{ ...entryForm.vatLines[0], amount }]
                                : entryForm.vatLines,
                          }));
                        }}
                      />
                    </Field>
                    <Field label={entryForm.type === "expense" && entryForm.purchaseVat === "nl_reverse" ? "Rekentarief verlegde btw" : "Btw"}>
                      <select
                        className="input"
                        disabled={entryUsesSplitVatLines || entryForm.type === "income" && entryForm.salesVat.treatment !== "nl"}
                        value={entryForm.vatRate}
                        onChange={(event) => {
                          const vatRate = event.target.value;
                          const amount = entryForm.amountInclVat
                            ? calculateExclusiveAmountInput(entryForm.amountInclVat, entryForm.type === "expense" && entryForm.purchaseVat === "nl_reverse" ? "0" : vatRate)
                            : entryForm.amount;
                          setEntryForm(applyLoanInterestCalculation({
                            ...entryForm,
                            vatRate,
                            amount,
                            amountInclVat: entryForm.amountInclVat
                              ? entryForm.amountInclVat
                              : calculateInclusiveAmountInput(entryForm.amount, entryForm.type === "expense" && entryForm.purchaseVat === "nl_reverse" ? "0" : vatRate),
                            vatLines:
                              entryForm.vatLines.length === 1
                                ? [{ ...entryForm.vatLines[0], amount, vatRate }]
                                : entryForm.vatLines,
                          }));
                        }}
                      >
                        <option value="21">21%</option>
                        <option value="9">9%</option>
                        <option value="0">0%</option>
                      </select>
                    </Field>
                    {entryForm.type === "expense" && <PurchaseVatFields value={entryForm.purchaseVat} onChange={purchaseVat => { setEntryVatError(""); const rate = purchaseVat && !["9", "21"].includes(entryForm.vatRate) ? "21" : entryForm.vatRate; setEntryForm({ ...entryForm, purchaseVat, vatDate: purchaseVat ? "invoice" : entryForm.vatDate, vatRate: rate, amountInclVat: calculateInclusiveAmountInput(entryForm.amount, purchaseVat ? "0" : rate), vatLines: entryForm.vatLines.map(l => ({ ...l, vatRate: purchaseVat && !["9", "21"].includes(l.vatRate) ? "21" : l.vatRate })) }); }} />}
                    {entryForm.type === "income" && !entryUsesSplitVatLines && <InternationalVatFields value={entryForm.salesVat} onChange={(salesVat) => { setEntryVatError(""); const vatRate = salesVat.treatment === "nl" ? entryForm.vatRate : "0"; setEntryForm({ ...entryForm, salesVat, vatRate, amountInclVat: calculateInclusiveAmountInput(entryForm.amount, entryForm.type === "expense" && entryForm.purchaseVat === "nl_reverse" ? "0" : vatRate) }); }} />}
                      </div>}
                      <div className="mt-3 grid gap-2">
                        {entryUsesSplitVatLines && entryForm.vatLines.map((line, index) => (
                          <div className="invoice-vat-line" key={line.id}>
                            <Field label={`Regel ${index + 1}`}>
                              <select
                                className="input"
                                value={line.category}
                                onChange={(event) =>
                                  updateEntryVatLine(line.id, "category", event.target.value)
                                }
                              >
                                {entryCategories[entryForm.type].map((category) => (
                                  <option key={category} value={category}>
                                    {category}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label="Bedrag excl. btw">
                              <input
                                className="input"
                                inputMode="decimal"
                                value={line.amount}
                                onChange={(event) =>
                                  updateEntryVatLine(line.id, "amount", event.target.value)
                                }
                              />
                            </Field>
                            <Field label="Btw">
                              <select
                                className="input"
                                value={line.vatRate}
                                disabled={entryForm.type === "income" && (line.salesVat ?? entryForm.salesVat).treatment !== "nl"}
                                onChange={(event) =>
                                  updateEntryVatLine(line.id, "vatRate", event.target.value)
                                }
                              >
                                <option value="21">21%</option>
                                <option value="9">9%</option>
                                <option value="0">0%</option>
                              </select>
                            </Field>
                            {entryForm.type === "income" && <div className="vat-line-treatment"><InternationalVatFields value={line.salesVat ?? entryForm.salesVat} onChange={(value) => updateEntryVatLine(line.id, "salesVat", value)} /></div>}
                            <button
                              className="ghost-button"
                              disabled={entryForm.vatLines.length <= 1}
                              onClick={() => removeEntryVatLine(line.id)}
                              type="button"
                            >
                              Verwijder
                            </button>
                          </div>
                        ))}
                      </div>
                      <p className="mt-3 text-sm font-semibold text-[var(--muted)]">
                        {entryUsesSplitVatLines ? `Grondslag uit factuurregels: ${money.format(entryVatLinesTotal)}` : entryForm.type === "expense" && entryForm.purchaseVat === "nl_reverse" ? "Eén rekentarief? Gebruik de bedragvelden hierboven. Voeg voor 9% én 21% afzonderlijke regels toe. Alle regels vallen onder binnenlandse verlegging." : "Eén tarief? Gebruik de bedragvelden hierboven. Kies Regel toevoegen voor meerdere tarieven of behandelingen."}
                      </p>
                      {editingEntryId ? (
                        <p className="mt-1 text-xs font-medium text-[var(--muted)]">
                          Je bewerkt deze boekingsregel afzonderlijk. Voeg splitsingen toe bij een nieuwe factuur.
                        </p>
                      ) : null}
                    </div>
                  )}
                  {showFinancingTool ? (
                    <div className="entry-vat-lines">
                      <div className="section-title">
                        <div>
                          <p className="eyebrow">Leningen</p>
                          <h4>Splits aflossing en rente</h4>
                        </div>
                        <span className="status-pill">Balans + W&amp;V</span>
                      </div>
                      <div className="mt-3 grid gap-3 md:grid-cols-3">
                        <Field label="Berekening rente">
                          <select
                            className="input"
                            value={entryForm.loanInterestType}
                            onChange={(event) =>
                              updateLoanCalculationField("loanInterestType", event.target.value)
                            }
                          >
                            <option value="manual">Handmatig invullen</option>
                            <option value="nominal">Nominaal percentage</option>
                            <option value="effective">Effectief percentage</option>
                          </select>
                        </Field>
                        <Field label="Openstaande lening vóór betaling">
                          <input
                            className="input"
                            disabled={entryForm.loanInterestType === "manual"}
                            inputMode="decimal"
                            placeholder="Bijv. 18000,00"
                            value={entryForm.loanBalanceBeforePayment}
                            onChange={(event) =>
                              updateLoanCalculationField("loanBalanceBeforePayment", event.target.value)
                            }
                          />
                        </Field>
                        <Field label="Rentepercentage per jaar">
                          <input
                            className="input"
                            disabled={entryForm.loanInterestType === "manual"}
                            inputMode="decimal"
                            placeholder="Bijv. 6,5"
                            value={entryForm.loanAnnualRate}
                            onChange={(event) =>
                              updateLoanCalculationField("loanAnnualRate", event.target.value)
                            }
                          />
                        </Field>
                      </div>
                      <div className="mt-3 grid gap-3 md:grid-cols-2">
                        <Field label="Aflossing / hoofdsom naar balans">
                          <input
                            className="input"
                            inputMode="decimal"
                            placeholder="Bijv. 750,00"
                            readOnly={entryForm.loanInterestType !== "manual"}
                            value={entryForm.financingPrincipal}
                            onChange={(event) =>
                              updateFinancingField("financingPrincipal", event.target.value)
                            }
                          />
                        </Field>
                        <Field label="Rente naar winst-en-verlies">
                          <input
                            className="input"
                            inputMode="decimal"
                            placeholder="Bijv. 38,50"
                            readOnly={entryForm.loanInterestType !== "manual"}
                            value={entryForm.financingInterest}
                            onChange={(event) =>
                              updateFinancingField("financingInterest", event.target.value)
                            }
                          />
                        </Field>
                      </div>
                      <p className="mt-3 text-sm font-semibold text-[var(--muted)]">
                        Gesplitst totaal excl. btw: {money.format(financingSplitTotal)} ·
                        alleen {money.format(financingInterest)} komt als kosten in de winst- en verliesrekening.
                      </p>
                      {entryForm.loanInterestType !== "manual" ? (
                        <p className="mt-1 text-xs font-medium text-[var(--muted)]">
                          Berekende maandrente:{" "}
                          {calculatedLoanInterest === null
                            ? "vul termijnbedrag, openstaande lening en rentepercentage in"
                            : money.format(calculatedLoanInterest)}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {showNonDeductibleTool && <ExpenseTaxTool reverseCharge={entryForm.purchaseVat === "nl_reverse"} rule={entryForm.expenseTaxRule} blocked={entryForm.inputVatBlocked} manual={entryForm.nonDeductibleAmount} note={entryForm.nonDeductibleNote}
                    gross={entryForm.amountInclVat} vatRate={entryForm.vatRate} base={entryTaxBase} vat={entryTaxVat} deductionPercent={vatDeductionPercent} split={entryUsesSplitVatLines}
                    onRule={setExpenseTaxRule} onGross={(gross) => setReceiptAmount(gross)} onRate={(rate) => setReceiptAmount(entryForm.amountInclVat || calculateInclusiveAmountInput(entryForm.amount, entryForm.vatRate), rate)}
                    onBlocked={(inputVatBlocked) => setEntryForm({ ...entryForm, inputVatBlocked })} onManual={(nonDeductibleAmount) => setEntryForm({ ...entryForm, nonDeductibleAmount })} onNote={(nonDeductibleNote) => setEntryForm({ ...entryForm, nonDeductibleNote })} />}
                  {showDepreciation && (
                    <Field label="Afschrijving">
                      <select
                        className="input"
                        value={canDepreciate ? entryForm.depreciationYears : "none"}
                        onChange={(event) =>
                          setEntryForm({
                            ...entryForm,
                            depreciationYears: event.target.value,
                          })
                        }
                        disabled={!canDepreciate}
                      >
                        <option value="none">
                          {canDepreciate
                            ? "Niet afschrijven"
                            : "Vanaf € 450 excl. btw"}
                        </option>
                        <option value="5">Afschrijven in 5 jaar</option>
                        <option value="10">Afschrijven in 10 jaar</option>
                      </select>
                      <span className="text-xs font-medium text-[var(--muted)]">
                        Investeringen vanaf € 450 exclusief btw kun je over meerdere jaren verdelen.
                      </span>
                    </Field>
                  )}
<section className="invoice-editor-section" aria-labelledby="entry-payment-title"><h4 id="entry-payment-title">Betaling</h4><p className="invoice-section-caption">Leg vast of en wanneer deze factuur is betaald.</p><div className="invoice-payment-grid">                    <Field label="Status">
                      <select
                        className="input"
                        value={entryForm.status}
                        onChange={(event) => {
                          const status = event.target.value as EntryStatus;
                          setEntryForm({
                            ...entryForm,
                            status,
                            paidDate: status === "paid" ? entryForm.paidDate || entryForm.date : "",
                          });
                        }}
                      >
                        <option value="paid">Betaald</option>
                        <option value="open">Open</option>
                      </select>
                    </Field>
                    {entryForm.status === "paid" ? (
                      <Field label="Betaaldatum">
                        <DutchDateInput
                          className="input"

                          value={entryForm.paidDate}
                          onChange={(event) => setEntryForm({ ...entryForm, paidDate: event.target.value })}
                        />
                      </Field>
                    ) : null}
</div>                  {entryForm.type === "expense" && <details className="invoice-payment-options" open={entryForm.paymentMethod === "dga" || entryForm.wkrType !== "none"}><summary>Privé betaald en werkkostenregeling</summary><div className="mt-3 grid gap-3 md:grid-cols-2">
                    <Field label="Betaalwijze"><select className="input" value={entryForm.paymentMethod} onChange={(event) => setEntryForm({ ...entryForm, paymentMethod: event.target.value, status: event.target.value === "dga" ? "paid" : entryForm.status })}><option value="company">Zakelijke rekening / normale betaling</option><option value="dga">Rekening-courant DGA (zakelijk privé betaald)</option></select></Field>
                    {entryForm.paymentMethod === "dga" && <Field label="Naam DGA"><input className="input" required list="booking-dga-names" value={entryForm.rcDga} onChange={(event) => setEntryForm({ ...entryForm, rcDga: event.target.value })} /><datalist id="booking-dga-names">{Array.from(new Set([...active.entries.map((entry) => entry.rcDga), ...activeSalaries.map((salary) => salary.employeeName)].filter(Boolean))).map((name) => <option key={name} value={name} />)}</datalist><span className="text-xs text-[var(--muted)]">Rekening-courant wordt gecrediteerd inclusief btw op de betaaldatum. Gebruik voor privé-uitgaven via de BV het tabblad Rekening-courant DGA.</span></Field>}
                    <Field label="WKR-indeling"><select className="input" value={entryForm.wkrType} onChange={(event) => setEntryForm({ ...entryForm, wkrType: event.target.value })}><option value="none">Geen WKR</option><option value="free">Aangewezen als eindheffingsloon: vrije ruimte</option><option value="exempt">Gerichte vrijstelling</option><option value="nil">Nihilwaardering</option></select></Field>
                    {entryForm.wkrType !== "none" && !entryUsesSplitVatLines && <Field label="Fiscale WKR-waarde (optioneel)"><input className="input" inputMode="decimal" value={entryForm.wkrValue} onChange={(event) => setEntryForm({ ...entryForm, wkrValue: event.target.value })} placeholder="Standaard: bedrag inclusief btw" /><span className="text-xs text-[var(--muted)]">Bij nihilwaardering telt € 0 mee. Vul alleen een afwijkende waarde in als de fiscale waarderingsregels dit vragen.</span></Field>}
                  </div></details>}</section></div>
<InvoiceEntrySummary type={entryForm.type} relation={entryForm.relation} invoiceNumber={useAutomaticInvoiceNumber ? nextSalesInvoiceNumber : entryForm.invoiceNumber} date={entryForm.date} status={entryForm.status} paidDate={entryForm.paidDate}
  lineCount={entryUsesSplitVatLines ? entryForm.vatLines.length : 1}
  base={entryForm.type === "income" ? entrySalesTotals.base || 0 : enteredAmount || 0}
  vat={entryForm.type === "income" ? entrySalesTotals.vat || 0 : entryForm.purchaseVat === "nl_reverse" ? 0 : entryTaxVat || 0}
  gross={entryForm.type === "income" ? entrySalesTotals.gross || 0 : (enteredAmount || 0) + (entryForm.purchaseVat === "nl_reverse" ? 0 : entryTaxVat || 0)}>
  {entryForm.type === "expense" && entryForm.purchaseVat === "nl_reverse" && <p className="invoice-summary-caption">Zelf aangegeven btw (2a): {money.format(entryTaxVat || 0)}. Aftrekbare voorbelasting (5b): {money.format(entryForm.inputVatBlocked || isRestaurant(entryForm.expenseTaxRule) ? 0 : (entryTaxVat || 0) * vatDeductionPercent / 100)}.</p>}
  {retainedInvoiceVatAmount !== undefined && <p className="invoice-summary-caption">Het btw-bedrag uit de Excel-export blijft behouden. Bij wijziging van bedrag, tarief of btw-behandeling wordt de btw opnieuw berekend.</p>}
</InvoiceEntrySummary>
</div>
<div className="invoice-editor-actions"><p>{active.name} · boekjaar {active.fiscalYear}</p><button className="primary-button" type="submit">{editingEntryId ? "Wijziging opslaan" : entryForm.type === "income" ? "Verkoopfactuur opslaan" : "Inkoopfactuur opslaan"}</button></div>
</form></section>

              <TransferPanel onPayroll={() => setTab("payrollTax")} key={JSON.stringify([active.id, active.fiscalYear, period])} entries={filteredEntries} year={active.fiscalYear}
                onSave={transfer => {
                  if (editingEntryId === transfer.id) cancelEditEntry();
                  updateActive({ ...active, entries: active.entries.some(item => item.id === transfer.id)
                    ? active.entries.map(item => item.id === transfer.id ? transfer : item)
                    : [transfer, ...active.entries] });
                  setSaveStatus(transfer.reviewNote ? "Opgenomen onder Vraagposten" : "Balanspost verwerkt in " + active.name + " op " + formatDutchDate(transfer.date));
                }} />
              <details className="panel"><summary className="cursor-pointer font-semibold">Btw-betalingen controleren</summary><VatPayments key={active.id + "-" + active.fiscalYear} admin={active} setTarget={(key, amount) => updateActive({ ...active, vatTargets: { ...active.vatTargets, [key]: amount } })} /></details>
              <EntryTable
                entries={filteredEntries}
                onDocument={(id) => downloadAdministrationDocument(workspacePin, active.id, id).catch((error) => setSaveStatus(error.message))}
                onEdit={editEntry}
                onRemove={removeEntry}
                onDownload={downloadEntries}
                periodLabel={periodLabel}
              />
            </div>
          )}

          {tab === "employeePayroll" && <EmployeePayrollPanel key={`${active.id}-${active.fiscalYear}`} admin={active} onChange={(next) => updateActive({ ...active, ...next })} onPdf={downloadFinancePdf} />}

          {tab === "payrollTax" && <PayrollTaxPanel key={`${active.id}-${active.fiscalYear}`} admin={active} onChange={(next) => updateActive({ ...active, ...next })} onProcess={processPayrollDeclaration} onPdf={downloadFinancePdf} />}
          {tab === "wkr" && <WkrPanel key={`${active.id}-${active.fiscalYear}`} admin={active} onChange={(next) => updateActive({ ...active, ...next })} onPdf={downloadFinancePdf} onEntries={() => { cancelEditEntry(); setEntryForm({ ...emptyEntry, type: "expense", category: "Personeelskosten WKR", wkrType: "free" }); setTab("entries"); }} />}
          {tab === "rc" && <RcPanel key={`${active.id}-${active.fiscalYear}`} admin={active} onChange={(next) => updateActive({ ...active, ...next })} onPdf={downloadFinancePdf} onEntries={() => { cancelEditEntry(); setEntryForm({ ...emptyEntry, type: "expense", category: entryCategories.expense[0], paymentMethod: "dga" }); setTab("entries"); }} />}

          {tab === "invoices" && (
            <>
            <SpreadsheetInvoiceImport key={`${active.id}-${active.fiscalYear}`} administrationName={active.name} fiscalYear={active.fiscalYear}
              administrationId={active.id} iban={active.iban} pin={workspacePin} existingEntries={active.entries} bankStatements={active.bankStatements ?? []} onReconcile={bookSpreadsheetWithBank} onUnlink={unlinkBankTransaction}
              existingNumbers={[...active.entries.filter((entry) => entry.type === "income").map((entry) => entry.invoiceNumber ?? ""), ...activeInvoiceDrafts.filter((draft) => draft.type === "income").map((draft) => draft.invoiceNumber)]}
              onBook={bookSpreadsheetEntries} />
            <details className="panel mt-5">
              <summary className="cursor-pointer font-semibold">Losse PDF-facturen, bonnen of UBL-bestanden inlezen{activeInvoiceDrafts.length ? ` (${activeInvoiceDrafts.length} concepten)` : ""}</summary>
            <InvoiceImportPanel
              vatDeductionPercent={vatDeductionPercent}
              fiscalYear={active.fiscalYear}
              period={period}
              bookableCount={bookableInvoiceDrafts.length}
              contacts={active.contacts}
              drafts={activeInvoiceDrafts}
              importStatus={invoiceImportStatus}
              onAddContact={(draft) => setQuickContact({ administrationId: active.id, target: "draft", draftId: draft.id, initialName: draft.relation === "Onbekende relatie" ? "" : draft.relation, role: draft.type === "income" ? "customer" : "supplier" })}
              onBookSelected={bookInvoiceDrafts}
              onClear={clearInvoiceDrafts}
              onAddVatLine={addInvoiceVatLine}
              onImport={importInvoiceFiles}
              onRemove={removeInvoiceDraft}
              onRemoveVatLine={removeInvoiceVatLine}
              onUpdateSalesVat={updateInvoiceSalesVat}
              onUpdate={updateInvoiceDraft}
              onUpdateVatLine={updateInvoiceVatLine}
              selectedCount={selectedInvoiceDrafts.length}
            />
            </details>
            </>
          )}

          {tab === "payroll" && (
            <div className="mt-6 grid gap-5">
              <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
                <Metric label="Brutoloon" value={money.format(salaryTotals.grossSalary)} accent="teal" />
                <Metric label="Loonheffing" value={money.format(salaryTotals.wageTax)} accent="coral" />
                <Metric label="Arbeidskorting" value={money.format(salaryTotals.laborTaxCredit)} accent="blue" />
                <Metric label="Netto loon" value={money.format(salaryTotals.netSalary)} accent="blue" />
                <Metric label="Zvw totaal" value={money.format(salaryTotals.employerHealthContribution)} accent="teal" />
                <Metric label="Open salarissen" value={String(salaryTotals.openCount)} accent="yellow" />
              </div>

              <section className="panel">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Eenmalig vastleggen</p>
                    <h3>Persoonsgegevens DGA / medewerker</h3>
                  </div>
                  {editingPayrollEmployeeId ? (
                    <button className="ghost-button" onClick={cancelEditPayrollEmployee} type="button">
                      Annuleer
                    </button>
                  ) : null}
                </div>
                <form className="mt-4 grid gap-3" onSubmit={savePayrollEmployee}>
                  <div className="payroll-employee-grid">
                    <Field label="Naam DGA / werknemer">
                      <input
                        className="input"
                        value={payrollEmployeeForm.name}
                        onChange={(event) =>
                          setPayrollEmployeeForm({ ...payrollEmployeeForm, name: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="Geboortedatum">
                      <DutchDateInput
                        className="input"

                        value={payrollEmployeeForm.birthDate}
                        onChange={(event) =>
                          setPayrollEmployeeForm({ ...payrollEmployeeForm, birthDate: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="Postcode">
                      <input
                        className="input"
                        placeholder="1234 AB"
                        value={payrollEmployeeForm.postalCode}
                        onChange={(event) =>
                          setPayrollEmployeeForm({ ...payrollEmployeeForm, postalCode: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="Huisnummer">
                      <input
                        className="input"
                        inputMode="numeric"
                        value={payrollEmployeeForm.houseNumber}
                        onChange={(event) =>
                          setPayrollEmployeeForm({ ...payrollEmployeeForm, houseNumber: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="Toevoeging">
                      <input
                        className="input"
                        placeholder="A"
                        value={payrollEmployeeForm.houseAddition}
                        onChange={(event) =>
                          setPayrollEmployeeForm({ ...payrollEmployeeForm, houseAddition: event.target.value })
                        }
                      />
                    </Field>
                    <Field label="Adres">
                      <input
                        className="input"
                        value={payrollEmployeeForm.address}
                        onChange={(event) =>
                          setPayrollEmployeeForm({ ...payrollEmployeeForm, address: event.target.value })
                        }
                      />
                    </Field>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button className="secondary-button" onClick={lookupPayrollAddress} type="button">
                      Vul adres automatisch
                    </button>
                    <button className="primary-button justify-center py-3 md:w-fit">
                      {editingPayrollEmployeeId ? "Persoonsgegevens opslaan" : "Persoon toevoegen"}
                    </button>
                    <span className="text-xs font-medium text-[var(--muted)]">
                      {addressLookupStatus || "Vul postcode en huisnummer in om het adres op te halen."}
                    </span>
                  </div>
                </form>
                <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {activePayrollEmployees.map((employee) => (
                    <div className="payroll-person-card" key={employee.id}>
                      <div>
                        <strong>{employee.name}</strong>
                        <span>{employee.birthDate || "Geen geboortedatum"}</span>
                        <span>{employee.address || "Geen adres"}</span>
                      </div>
                      <button className="ghost-button" onClick={() => editPayrollEmployee(employee)}>
                        Bewerk
                      </button>
                    </div>
                  ))}
                  {!activePayrollEmployees.length ? (
                    <p className="rounded-lg bg-white p-4 text-sm text-[var(--muted)]">
                      Leg de DGA of medewerker vast. Maak medewerkerloonstroken vervolgens bij Loonstrook medewerker.
                    </p>
                  ) : null}
                </div>
              </section>

              <section className="panel">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">{editingSalaryId ? "Correctie" : "Nieuwe salarisregel"}</p>
                    <h3>{editingSalaryId ? "Salaris bewerken" : "DGA-salaris registreren"}</h3>
                  </div>
                  {editingSalaryId ? (
                    <button className="ghost-button" onClick={cancelEditSalary} type="button">
                      Annuleer
                    </button>
                  ) : null}
                </div>
                <form className="mt-4 grid gap-3" onSubmit={saveSalary}>
                  <div className="salary-form-grid">
                    <Field label="DGA / werknemer">
                      <select
                        className="input"
                        value={salaryForm.employeeId}
                        onChange={(event) => {
                          const employee = activePayrollEmployees.find(
                            (item) => item.id === event.target.value,
                          );
                          setSalaryForm({
                            ...salaryForm,
                            employeeId: event.target.value,
                            employeeName: employee?.name ?? "",
                          });
                        }}
                      >
                        <option value="">Kies DGA / werknemer</option>
                        {activePayrollEmployees.map((employee) => (
                          <option key={employee.id} value={employee.id}>
                            {employee.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Periode">
                      <input
                        className="input"
                        type="month"
                        value={salaryForm.period}
                        onChange={(event) => setSalaryForm({ ...salaryForm, period: event.target.value })}
                      />
                    </Field>
                    <Field label="Zvw-situatie">
                      <select
                        className="input"
                        value={salaryFormZvwContributionType}
                        onChange={(event) =>
                          setSalaryForm({
                            ...salaryForm,
                            zvwContributionType: event.target.value as ZvwContributionType,
                          })
                        }
                      >
                        {zvwContributionOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Brutoloon">
                      <input
                        className="input"
                        inputMode="decimal"
                        value={salaryForm.grossSalary}
                        onChange={(event) => setSalaryForm({ ...salaryForm, grossSalary: event.target.value })}
                      />
                    </Field>
                    <Field label="Loonheffing">
                      <input
                        className="input"
                        inputMode="decimal"
                        value={salaryForm.wageTax}
                        onChange={(event) => setSalaryForm({ ...salaryForm, wageTax: event.target.value })}
                      />
                    </Field>
                    <Field label="Netto loon">
                      <input
                        className="input"
                        inputMode="decimal"
                        value={salaryForm.netSalary}
                        onChange={(event) => setSalaryForm({ ...salaryForm, netSalary: event.target.value })}
                      />
                    </Field>
                    <Field label={`${salaryFormZvwShortLabel} (${salaryFormZvwRateLabel})`}>
                      <input
                        className="input"
                        inputMode="decimal"
                        readOnly
                        value={salaryFormZvwContributionValue}
                      />
                    </Field>
                    <Field label="Betaaldatum">
                      <DutchDateInput
                        className="input"

                        value={salaryForm.paymentDate}
                        onChange={(event) => setSalaryForm({ ...salaryForm, paymentDate: event.target.value })}
                      />
                    </Field>
                    <Field label="Status">
                      <select
                        className="input"
                        value={salaryForm.status}
                        onChange={(event) => setSalaryForm({ ...salaryForm, status: event.target.value as EntryStatus })}
                      >
                        <option value="paid">Betaald</option>
                        <option value="open">Open</option>
                      </select>
                    </Field>
                  </div>
                  <button className="primary-button mt-2 justify-center py-3 md:w-fit">
                    {editingSalaryId ? "Salaris opslaan" : "Salaris toevoegen"}
                  </button>
                </form>
              </section>

              <section className="panel">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">{fiscalYearSalaries.length} salarisregels · {active.fiscalYear}</p>
                    <h3>Loonstroken en jaaropgaven</h3>
                  </div>
                </div>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[980px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-xs font-bold uppercase text-[var(--muted)]">
                        <th className="py-3 pr-3">Periode</th>
                        <th className="py-3 pr-3">DGA / werknemer</th>
                        <th className="py-3 pr-3">Bruto</th>
                        <th className="py-3 pr-3">Loonheffing</th>
                        <th className="py-3 pr-3">Netto</th>
                        <th className="py-3 pr-3">Zvw</th>
                        <th className="py-3 pr-3">Status</th>
                        <th className="py-3 pr-3">Actie</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fiscalYearSalaries.filter(s => !s.employeePayroll).map((salary) => {
                        const salaryIsBooked = active.entries.some(
                          (entry) => entry.salaryRecordId === salary.id,
                        );

                        return (
                          <tr className="border-b border-[var(--line)] last:border-b-0" key={salary.id}>
                            <td className="py-3 pr-3">{getSalaryMonthLabel(salary.period)}</td>
                            <td className="py-3 pr-3">
                              <strong>{getSalaryEmployeeName(active, salary)}</strong>
                              <span className="mt-1 block text-xs text-[var(--muted)]">
                                {getSalaryEmployeeBirthDate(active, salary) || "Geen geboortedatum"} · {getSalaryEmployeeAddress(active, salary) || "Geen adres"}
                              </span>
                              <span className="mt-1 block text-xs text-[var(--muted)]">
                                Betaaldatum {salary.paymentDate || "-"}
                              </span>
                            </td>
                            <td className="py-3 pr-3">
                              {money.format(salary.grossSalary)}
                              <span className="mt-1 block text-xs text-[var(--muted)]">
                                Kostenpost {money.format(getSalaryEmployerCost(salary, active.fiscalYear))}
                              </span>
                            </td>
                            <td className="py-3 pr-3">{money.format(salary.wageTax)}</td>
                            <td className="py-3 pr-3">{money.format(salary.netSalary)}</td>
                            <td className="py-3 pr-3">
                              <strong>{money.format(getSalaryZvwContribution(salary, active.fiscalYear))}</strong>
                              <span className="mt-1 block text-xs text-[var(--muted)]">
                                {getSalaryZvwLabel(salary, active.fiscalYear)}
                              </span>
                            </td>
                            <td className="py-3 pr-3">
                              <span>{salary.status === "paid" ? "Betaald" : "Open"}</span>
                              <span className="mt-1 block text-xs text-[var(--muted)]">
                                {salaryIsBooked ? "Kosten geboekt" : "Nog niet geboekt"}
                              </span>
                            </td>
                            <td className="py-3 pr-3">
                              <div className="flex flex-wrap gap-2">
                                <button className="ghost-button" onClick={() => downloadPayslip(salary)}>
                                  Loonstrook
                                </button>
                                <button className="ghost-button" onClick={() => bookSalaryAsExpense(salary)}>
                                  {salaryIsBooked ? "Boeking bijwerken" : "Boek kosten"}
                                </button>
                                {salary.status === "open" ? (
                                  <button className="ghost-button" onClick={() => markSalaryPaid(salary.id)}>
                                    Betaald
                                  </button>
                                ) : null}
                                <button className="ghost-button" onClick={() => editSalary(salary)}>
                                  Bewerk
                                </button>
                                <button className="ghost-button" onClick={() => removeSalary(salary.id)}>
                                  Verwijder
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!fiscalYearSalaries.length && (
                    <p className="py-6 text-sm text-[var(--muted)]">
                      Nog geen salarissen voor dit boekjaar.
                    </p>
                  )}
                </div>
                {salaryEmployeeGroups.length ? (
                  <div className="mt-5 grid gap-2 border-t border-[var(--line)] pt-4 md:grid-cols-2 xl:grid-cols-3">
                    {salaryEmployeeGroups.map((group) => (
                      <button
                        className="secondary-button justify-center"
                        key={group.key}
                        onClick={() => downloadAnnualIncomeStatement(group.label, group.salaries)}
                      >
                        Jaaropgave {group.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </section>
            </div>
          )}

          {tab === "questions" && <ReviewPanel key={JSON.stringify([active.id,active.fiscalYear,period])} entries={questions} periodLabel={active.name + " · " + active.fiscalYear + " · " + periodLabel}
            onPayroll={() => setTab("payrollTax")}
            onUpdate={next => {
              if (editingEntryId === next.id) cancelEditEntry();
              updateActive({ ...active, entries: active.entries.map(item => item.id === next.id ? next : item) });
              setSaveStatus(next.reviewNote ? "Vraag bewaard" : "Vraagpost verwerkt");
            }}
            onInvoice={e => {
              if (editingEntryId && editingEntryId !== e.id && !window.confirm("Andere bewerking sluiten?")) return;
              editEntry({ ...e, transferKind: undefined, category: entryCategories[e.type][0] });
            }}
            onDownload={rows => downloadBlob(periodFileBase + "-vraagposten.pdf", buildTablePdf(active, "Openstaande vraagposten", periodLabel, [{
              title: "Te bespreken bankmutaties", headers: ["Datum", "Relatie", "Omschrijving", "Bij / af", "Vraag"],
              widths: [78, 140, 180, 95, 250], rows: rows.map(e => [formatDutchDate(e.date), e.relation, e.description,
                (e.type === "income" ? "Bij " : "Af ") + money.format(e.amount), e.reviewNote || "Waarvoor was deze betaling?"])
            }], { landscape: true }))} />}
          {tab === "checks" && (
            <div className="mt-6 grid gap-5 xl:grid-cols-4">
              <Metric label="Aandachtspunten" value={String(checkCount)} accent={checkCount ? "coral" : "teal"} />
              <Metric label="Open posten" value={String(openEntries.length)} accent="yellow" />
              <Metric label="Afschrijving check" value={String(depreciationCandidates.length)} accent="blue" />
              <Metric label="Open salarissen" value={String(openSalaries.length)} accent="yellow" />

              <section className="panel xl:col-span-2">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">{periodLabel}</p>
                    <h3>Open posten</h3>
                  </div>
                  <button className="secondary-button" onClick={() => setTab("entries")}>
                    Naar boekingen
                  </button>
                </div>
                <CheckRows emptyText="Geen open posten in deze periode.">
                  {openEntries.map((entry) => (
                    <CheckRow
                      key={entry.id}
                      title={entry.description}
                      meta={`${formatDutchDate(entry.date)} · ${entry.relation} · ${money.format(getEntryTotalInclVat(entry))} incl. btw`}
                    >
                      <button className="soft-button" onClick={() => markEntryPaid(entry.id)}>
                        Markeer betaald
                      </button>
                    </CheckRow>
                  ))}
                </CheckRows>
              </section>

              <section className="panel xl:col-span-2">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Salarissen · {active.fiscalYear}</p>
                    <h3>Open salarisbetalingen</h3>
                  </div>
                  <button className="secondary-button" onClick={() => setTab("payroll")}>
                    Naar salarissen
                  </button>
                </div>
                <CheckRows emptyText="Geen open salarisbetalingen.">
                  {openSalaries.map((salary) => (
                    <CheckRow
                      key={salary.id}
                      title={`${salary.employeeName} · ${getSalaryMonthLabel(salary.period)}`}
                      meta={`${money.format(salary.netSalary)} netto · betaaldatum ${salary.paymentDate || "-"}`}
                    >
                      <button className="soft-button" onClick={() => markSalaryPaid(salary.id)}>
                        Markeer betaald
                      </button>
                    </CheckRow>
                  ))}
                </CheckRows>
              </section>

              <section className="panel xl:col-span-2">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Basisgegevens</p>
                    <h3>Administratie compleet</h3>
                  </div>
                  <button className="secondary-button" onClick={() => setTab("settings")}>
                    Naar instellingen
                  </button>
                </div>
                <CheckRows emptyText="Alle basisgegevens zijn ingevuld.">
                  {missingSettings.map(([label]) => (
                    <CheckRow
                      key={label}
                      title={`${label} ontbreekt`}
                      meta="Vul dit aan voor nette exports en overdracht."
                    />
                  ))}
                </CheckRows>
              </section>

              <section className="panel xl:col-span-2">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Investeringen</p>
                    <h3>Afschrijving controleren</h3>
                  </div>
                  <button className="secondary-button" onClick={() => setTab("entries")}>
                    Naar boekingen
                  </button>
                </div>
                <CheckRows emptyText="Geen uitgaven boven € 450 zonder afschrijving in deze periode.">
                  {depreciationCandidates.map((entry) => (
                    <CheckRow
                      key={entry.id}
                      title={entry.description}
                      meta={`${formatDutchDate(entry.date)} · ${entry.category} · ${money.format(entry.amount)} excl. btw`}
                    />
                  ))}
                </CheckRows>
              </section>

              <section className="panel xl:col-span-2">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Boekingen</p>
                    <h3>Extra aandacht</h3>
                  </div>
                </div>
                <CheckRows emptyText="Geen boekingen met extra aandachtspunten in deze periode.">
                  {unknownRelationEntries.map((entry) => (
                    <CheckRow
                      key={`relation-${entry.id}`}
                      title="Relatie ontbreekt"
                      meta={`${formatDutchDate(entry.date)} · ${entry.description}`}
                    />
                  ))}
                  {zeroVatEntries.map((entry) => (
                    <CheckRow
                      key={`vat-${entry.id}`}
                      title="Btw 0%"
                      meta={`${formatDutchDate(entry.date)} · ${entry.description} · controleer of dit klopt`}
                    />
                  ))}
                </CheckRows>
              </section>
            </div>
          )}

          {tab === "reports" && (
            <div className="mt-6 grid gap-5 xl:grid-cols-3">
              <DownloadCard
                title="Financieel overzicht"
                text="Omzet, kosten, resultaat, btw en open posten in een compact PDF-bestand."
                button="Download PDF"
                onClick={downloadReport}
              />
              <DownloadCard
                title="Maandelijks financieel overzicht"
                text="Omzet, kosten, resultaat, btw, open posten en beschikbare ruimte per maand."
                button="Download PDF"
                onClick={downloadMonthlyReport}
              />
              <DownloadCard
                title="Winst- en verliesrekening"
                text="Opbrengsten, kosten, afschrijvingen en resultaat voor de gekozen periode."
                button="Download PDF"
                onClick={downloadProfitLoss}
              />
              <section className="panel grid gap-3"><h3 className="text-lg font-semibold">Btw-overzicht</h3><p className="text-sm text-[var(--muted)]">Kies de maand voor je PDF of gebruik de actieve jaar- of kwartaalperiode.</p><Field label="Periode btw-PDF"><select className="input" value={vatPdfMonth} onChange={(event) => setVatPdfMonth(event.target.value)}><option value="period">Actieve periode: {periodLabel}</option>{Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0")).map((month) => <option key={month} value={month}>{monthLabel(`${active.fiscalYear}-${month}`)}</option>)}</select></Field><button className="secondary-button" onClick={downloadVatOverview}>Download btw PDF</button></section>
              <DownloadCard
                title="PDF-rapport"
                text="Download direct een PDF-rapport voor de gekozen periode."
                button="Download PDF"
                onClick={downloadPdfReport}
              />
              <DownloadCard
                title="Alle boekingen"
                text="Een volledige export van de regels inclusief btw-bedragen en betaalstatus."
                button="Download PDF"
                onClick={downloadEntries}
              />
              <DownloadCard
                title="Relaties"
                text="Klanten en leveranciers, handig voor controle of overdracht."
                button="Download PDF"
                onClick={downloadContacts}
              />
              <DownloadCard
                title="Salarisoverzicht"
                text="Alle salarisregels van het boekjaar met bruto, loonheffing en netto loon."
                button="Download PDF"
                onClick={downloadPayrollOverview}
              />
              <section className="panel xl:col-span-3">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Gemengde btw · {periodLabel}</p>
                    <h3>Aftrekbare voorbelasting berekenen</h3>
                  </div>
                  <span className="status-pill">
                    {vatDeductionSettings.enabled
                      ? `${vatDeductionPercent.toFixed(1)}% aftrekbaar`
                      : "100% aftrekbaar"}
                  </span>
                </div>
                <div className="mt-5 grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
                  <div className="vat-tool-grid">
                    <label className="toggle-line">
                      <input
                        checked={vatDeductionSettings.enabled}
                        onChange={(event) => updateVatDeduction("enabled", event.target.checked)}
                        type="checkbox"
                      />
                      <span>Deze administratie heeft ook btw-vrijgestelde omzet</span>
                    </label>
                    <Field label="Btw-belaste omzet">
                      <input
                        className="input"
                        inputMode="decimal"
                        value={vatDeductionSettings.taxableTurnover || ""}
                        onChange={(event) =>
                          updateVatDeduction(
                            "taxableTurnover",
                            Number(event.target.value.replace(",", ".")) || 0,
                          )
                        }
                      />
                    </Field>
                    <Field label="Btw-vrijgestelde omzet">
                      <input
                        className="input"
                        inputMode="decimal"
                        value={vatDeductionSettings.exemptTurnover || ""}
                        onChange={(event) =>
                          updateVatDeduction(
                            "exemptTurnover",
                            Number(event.target.value.replace(",", ".")) || 0,
                          )
                        }
                      />
                    </Field>
                    <Field label="Handmatig percentage">
                      <input
                        className="input"
                        inputMode="decimal"
                        placeholder="Leeg = automatisch"
                        value={vatDeductionSettings.manualPercent ?? ""}
                        onChange={(event) => {
                          const value = event.target.value.trim();
                          updateVatDeduction(
                            "manualPercent",
                            value ? Number(value.replace(",", ".")) : undefined,
                          );
                        }}
                      />
                    </Field>
                    <button className="secondary-button justify-center" onClick={useVatTurnoverFromEntries}>
                      Neem omzet uit boekingen over
                    </button>
                  </div>
                  <div className="vat-result-card">
                    <p className="eyebrow">Doorwerking</p>
                    <dl className="mt-4 grid gap-3 text-sm">
                      <div className="summary-line">
                        <dt>Betaalde btw op kosten</dt>
                        <dd>{money.format(summary.inputVatTotal)}</dd>
                      </div>
                      <div className="summary-line">
                        <dt>Aftrekbare voorbelasting</dt>
                        <dd>{money.format(summary.vatToClaim)}</dd>
                      </div>
                      <div className="summary-line">
                        <dt>Niet-aftrekbare btw naar kosten</dt>
                        <dd>{money.format(summary.nonDeductibleVat)}</dd>
                      </div>
                      <div className="summary-line">
                        <dt>Aftrekpercentage</dt>
                        <dd>{vatDeductionPercent.toFixed(2)}%</dd>
                      </div>
                    </dl>
                    <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
                      Het niet-aftrekbare deel wordt automatisch als kosten meegenomen in de winst- en verliesrekening.
                    </p>
                  </div>
                </div>
              </section>
              <ProfitLossPanel statement={profitLossStatement} periodLabel={periodLabel} />
              <section className="panel xl:col-span-3">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Balans en fiscaal · {periodLabel}</p>
                    <h3>Leningen en bijtellingen</h3>
                  </div>
                </div>
                <div className="mt-5 grid gap-3 md:grid-cols-3">
                  <Metric
                    label="Aflossing naar balans"
                    value={money.format(profitLossStatement.loanPrincipalTotal)}
                    accent="teal"
                  />
                  <Metric
                    label="Rente in W&V"
                    value={money.format(profitLossStatement.loanInterestTotal)}
                    accent="blue"
                  />
                  <Metric
                    label="Fiscaal bij te tellen"
                    value={money.format(profitLossStatement.nonDeductibleCosts)}
                    accent="yellow"
                  />
                </div>
              </section>
              <section className="panel xl:col-span-2">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Btw-overzicht · {periodLabel}</p>
                    <h3>Aangiftevoorbereiding</h3><p className="mt-2 text-sm text-[var(--muted)]">Buitenlandse en 0%-omzet is niet automatisch vrijgesteld. Classificeer bestaande 0%-verkopen voordat je een omzetverhouding overneemt. Pro rata blijft een afzonderlijke beoordeling.</p>
                  </div>
                </div>
                <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <Metric label="Verschuldigde btw" value={money.format(summary.vatToPay)} accent="teal" />
                  <Metric label="Aftrekbare btw" value={money.format(summary.vatToClaim)} accent="blue" />
                  <Metric label="Niet aftrekbaar" value={money.format(vatOverview.nonDeductibleInputVatTotal)} accent="yellow" />
                  <Metric
                    label={vatBalance >= 0 ? "Te betalen" : "Terug te vragen"}
                    value={money.format(Math.abs(vatBalance))}
                    accent={vatBalance >= 0 ? "coral" : "blue"}
                  />
                </div>
                <p className="mt-4 text-sm leading-6 text-[var(--muted)]">Btw volgt de btw-datum; kosten volgen de factuurdatum. Kies bovenaan het kwartaal waarvoor je aangifte voorbereidt. De gekozen btw-datum wordt bij het boeken vastgelegd. Bestaande boekingen worden niet automatisch verschoven.</p>
                <InternationalVatReport data={vatOverview.international} />
                <VatPayments key={active.id + "-" + active.fiscalYear} admin={active} setTarget={(key, amount) => updateActive({ ...active, vatTargets: { ...active.vatTargets, [key]: amount } })} />
                {vatOverview.deferredEntries.length > 0 && <div className="mt-4 text-sm"><strong>Inkoopfacturen uit eerdere kwartalen</strong><ul className="mt-2 grid gap-1">{vatOverview.deferredEntries.map((entry) => <li key={entry.id}>{entry.invoiceNumber || entry.description}: factuur {formatDutchDate(entry.date)} → btw {formatDutchDate(getVatDate(entry))} · {money.format(deductibleExpenseVat({ ...entry }, Number(vatDeductionPercent)))}</li>)}</ul></div>}
                <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
                  {summary.depreciationCount
                    ? `${summary.depreciationCount} investering(en) worden verdeeld over 5 of 10 jaar.`
                    : "Nog geen investeringen met afschrijving vastgelegd."}
                </p>
              </section>
              <MonthlySpendablePanel months={monthlySpendableOverview} />
              <QuarterOverview quarters={quarterSummaries} />
              <section className="panel">
                <p className="eyebrow">Eigen kopie</p>
                <h3>Backup</h3>
                <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                  Download de actieve administratie als JSON-bestand of zet later zo&apos;n bestand terug als nieuwe administratie.
                </p>
                <button className="secondary-button mt-5 w-full justify-center" onClick={downloadBackup}>
                  Download backup
                </button>
                <label className="secondary-button mt-3 w-full justify-center">
                  Backup terugzetten
                  <input
                    accept="application/json"
                    className="sr-only"
                    onChange={importBackup}
                    type="file"
                  />
                </label>
              </section>
              <WorkspaceHistoryPanel key={active.id} pin={workspacePin} administrationId={active.id} />
            </div>
          )}

          {tab === "contacts" && (
            <div className="mt-6 grid gap-5 xl:grid-cols-[0.8fr_1.2fr]">
              <section className="panel">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">Adresboek</p>
                    <h3>{editingContactId ? "Relatie bewerken" : "Relatie toevoegen"}</h3>
                  </div>
                </div>
                <form className="mt-4 grid gap-3" onSubmit={saveContact}>
                  <ContactFields value={contactForm} onChange={setContactForm} businessSearch={
                  <div className="kvk-search-box">
                    <Field label="Zoeken bij KvK">
                      <div className="flex gap-2">
                        <input
                          className="input min-w-0 flex-1"
                          onChange={(event) => setKvkQuery(event.target.value)}
                          placeholder="Bedrijfsnaam of KvK-nummer"
                          value={kvkQuery}
                        />
                        <button className="secondary-button" onClick={searchKvk} type="button">
                          Zoek
                        </button>
                      </div>
                    </Field>
                    <p className="mt-2 text-xs font-medium text-[var(--muted)]">
                      {kvkStatus || "Met een KvK API-sleutel kan BoekBalans relaties automatisch aanvullen."}
                    </p>
                  </div>
                  } />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <button className="primary-button justify-center py-3">
                      {editingContactId ? "Wijziging opslaan" : "Relatie opslaan"}
                    </button>
                    {editingContactId && (
                      <button className="secondary-button justify-center py-3" onClick={cancelEditContact} type="button">
                        Annuleer
                      </button>
                    )}
                  </div>
                </form>
              </section>
              <section className="panel">
                <div className="section-title">
                  <div>
                    <p className="eyebrow">{active.contacts.length} relaties</p>
                    <h3>Klanten en leveranciers</h3>
                  </div>
                  <button className="secondary-button" onClick={downloadContacts}>
                    Download
                  </button>
                </div>
                <div className="mt-4 overflow-hidden rounded-lg border border-[var(--line)]">
                  {active.contacts.map((contact) => (
                    <div className="relation-row" key={contact.id}>
                      <div className="min-w-0">
                        <strong className="block">{contact.name}</strong>
                        <span className="mt-1 block text-sm text-[var(--muted)]">{contact.email || "Geen e-mail"}</span>
                        <span className="mt-1 block text-xs text-[var(--muted)]">
                          {contact.address || "Geen adres"}
                          {contactKind(contact) === "business" && (contact.kvk ? ` · KvK ${contact.kvk}` : " · KvK niet ingevuld")}
                        </span>
                      </div>
                      <span className="type-pill">{contactKindLabel(contact)} · {contactTypeLabel(contact.type)}</span>
                      <div className="flex flex-wrap gap-2">
                        <button className="ghost-button" onClick={() => editContact(contact)}>
                          Bewerk
                        </button>
                        <button className="ghost-button" onClick={() => removeContact(contact.id)}>
                          Verwijder
                        </button>
                      </div>
                    </div>
                  ))}
                  {!active.contacts.length && <p className="p-4 text-sm text-[var(--muted)]">Nog geen relaties.</p>}
                </div>
              </section>
            </div>
          )}

          {tab === "settings" && (
            <section className="panel mt-6">
              <div className="section-title">
                <div>
                  <p className="eyebrow">Basisgegevens</p>
                  <h3>Administratiegegevens</h3>
                </div>
              </div>
              <InvoiceNumberSettings key={`${active.id}-${nextSalesInvoiceNumber}`} nextNumber={nextSalesInvoiceNumber}
                onSave={(number) => updateActive({ ...active, nextInvoiceNumber: number })} />
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <Field label="Naam administratie">
                  <input className="input" value={active.name} onChange={(event) => updateSettings("name", event.target.value)} />
                </Field>
                <Field label="Ondernemer">
                  <input className="input" value={active.owner} onChange={(event) => updateSettings("owner", event.target.value)} />
                </Field>
                <Field label="KvK">
                  <input className="input" value={active.kvk} onChange={(event) => updateSettings("kvk", event.target.value)} />
                </Field>
                <Field label="E-mailadres"><input className="input" type="email" value={active.email ?? ""} onChange={(event) => updateSettings("email", event.target.value)} /></Field>
                <Field label="Telefoonnummer"><input className="input" value={active.phone ?? ""} onChange={(event) => updateSettings("phone", event.target.value)} /></Field>
                <Field label="Adres"><input className="input" value={active.address ?? ""} onChange={(event) => updateSettings("address", event.target.value)} /></Field>
                <Field label="Btw-nummer">
                  <input className="input" value={active.vatNumber} onChange={(event) => updateSettings("vatNumber", event.target.value)} />
                </Field>
                <Field label="Loonheffingennummer">
                  <input className="input" value={active.wageTaxNumber ?? ""} onChange={(event) => updateSettings("wageTaxNumber", event.target.value)} />
                </Field>
                <Field label="Boekjaar">
                  <input className="input" type="number" value={active.fiscalYear} onChange={(event) => updateSettings("fiscalYear", Number(event.target.value))} />
                </Field>
                <Field label="IBAN">
                  <input className="input" value={active.iban} onChange={(event) => updateSettings("iban", event.target.value)} />
                </Field>
              </div>
            </section>
          )}
        </section>
      </div>
    </main>
    {issuePending && <div className="invoice-issue-overlay" role="dialog" aria-modal="true" aria-label="Factuuruitgifte" aria-live="polite"><section className="panel"><h2>{issuingInvoice ? "Factuur vastleggen…" : "Serverbevestiging ontbreekt"}</h2><p>{issuingInvoice ? "Wacht op de serverbevestiging. Je factuur, PDF en boekingen worden samen opgeslagen." : "De factuur kan al zijn opgeslagen. Controleer hetzelfde verzoek; BoekBalans maakt daarbij geen dubbele factuur."}</p>{!issuingInvoice && <button autoFocus className="primary-button mt-4" onClick={() => { const attempt = invoiceIssueAttempt.current; if (attempt) void issueSalesInvoice(attempt.draft).catch(() => {}); }}>Uitgifte opnieuw controleren</button>}</section></div>}
    {quickContact && quickContact.administrationId === active.id && <QuickContactDialog key={`${quickContact.administrationId}-${quickContact.target}-${quickContact.draftId || "entry"}`} initialName={quickContact.initialName} role={quickContact.role} contacts={active.contacts} onSave={saveQuickContact} onSelect={selectQuickContact} onClose={() => setQuickContact(null)} />}
    </>
  );
}

function InvoiceNumberSettings({ nextNumber, onSave }: { nextNumber: string; onSave: (number: string) => void }) {
  const [number, setNumber] = useState(nextNumber);
  const [error, setError] = useState("");
  return (
    <form className="mt-5 rounded-xl border border-[var(--line)] p-4" onSubmit={(event) => {
      event.preventDefault();
      if (!isValidInvoiceSequence(number)) {
        setError("Gebruik maximaal 80 tekens en eindig met een cijfer, bijvoorbeeld 2026-0161.");
        return;
      }
      onSave(number.trim());
      setError("");
    }}>
      <Field label="Volgend verkoopfactuurnummer">
        <div className="flex flex-wrap gap-2">
          <input className="input flex-1" value={number} maxLength={80} required
            onChange={(event) => { setNumber(event.target.value); setError(""); }} />
          <button className="secondary-button" type="submit">Nummering opslaan</button>
        </div>
      </Field>
      <p className="mt-2 text-xs text-[var(--muted)]">Volgend nummer: {nextNumber}. De reeks loopt per administratie door na het opslaan van een inkomstenboeking. Bestaande nummers worden overgeslagen. Voor een nieuwe jaarreeks kun je hier het startnummer aanpassen. Ingelezen facturen houden hun eigen nummer.</p>
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
    </form>
  );
}

function WorkspaceGate({
  error,
  onLogin,
  onSetup,
  pin,
  profile,
  setPin,
  setSetupForm,
  setupForm,
  state,
}: {
  error: string;
  onLogin: (event: FormEvent<HTMLFormElement>) => void;
  onSetup: (event: FormEvent<HTMLFormElement>) => void;
  pin: string;
  profile: WorkspaceProfile | null;
  setPin: (pin: string) => void;
  setSetupForm: (form: { workspaceName: string; email: string; pin: string }) => void;
  setupForm: { workspaceName: string; email: string; pin: string };
  state: WorkspaceState;
}) {
  return (
    <main className="grid min-h-screen place-items-center bg-[var(--surface)] px-5 py-8 text-[var(--ink)]">
      <section className="login-panel">
        <div className="flex items-center gap-3">
          <div className="brand-mark">BB</div>
          <div>
            <p className="eyebrow">BoekBalans</p>
            <h1>{state === "setup" ? "Werkruimte instellen" : "Werkruimte ontgrendelen"}</h1>
          </div>
        </div>

        {state === "checking" && (
          <p className="mt-6 text-sm leading-6 text-[var(--muted)]">
            Werkruimte controleren...
          </p>
        )}

        {state === "setup" && (
          <form className="mt-6 grid gap-4" onSubmit={onSetup}>
            <Field label="Naam werkruimte">
              <input
                className="input"
                onChange={(event) =>
                  setSetupForm({ ...setupForm, workspaceName: event.target.value })
                }
                value={setupForm.workspaceName}
              />
            </Field>
            <Field label="E-mail">
              <input
                className="input"
                onChange={(event) =>
                  setSetupForm({ ...setupForm, email: event.target.value })
                }
                type="email"
                value={setupForm.email}
              />
            </Field>
            <Field label="Pincode">
              <input
                className="input"
                inputMode="numeric"
                maxLength={12}
                minLength={4}
                onChange={(event) =>
                  setSetupForm({ ...setupForm, pin: event.target.value })
                }
                type="password"
                value={setupForm.pin}
              />
            </Field>
            <p className="text-sm leading-6 text-[var(--muted)]">
              De huidige administraties worden opgeslagen in een lokaal databestand op deze computer.
            </p>
            <button className="primary-button justify-center py-3">
              Werkruimte aanmaken
            </button>
          </form>
        )}

        {state === "locked" && (
          <form className="mt-6 grid gap-4" onSubmit={onLogin}>
            <div className="notice">
              <p className="text-sm font-semibold">{profile?.workspaceName ?? "BoekBalans"}</p>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Vul je pincode in om de serveropslag te openen.
              </p>
            </div>
            <Field label="Pincode">
              <input
                autoFocus
                className="input"
                inputMode="numeric"
                maxLength={12}
                onChange={(event) => setPin(event.target.value)}
                type="password"
                value={pin}
              />
            </Field>
            <button className="primary-button justify-center py-3">
              Ontgrendel
            </button>
          </form>
        )}

        {error ? <p className="mt-4 rounded-lg bg-[var(--coral-soft)] p-3 text-sm text-[var(--ink)]">{error}</p> : null}
      </section>
    </main>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-sm font-semibold text-[var(--ink)]">
      {label}
      {children}
    </label>
  );
}

function Metric({
  label,
  value,
  accent = "teal",
}: {
  label: string;
  value: string;
  accent?: "teal" | "blue" | "coral" | "yellow";
}) {
  return (
    <div className={`metric-card accent-${accent}`}>
      <p className="text-xs font-bold uppercase text-[var(--muted)]">{label}</p>
      <p className="mt-2 text-xl font-semibold">{value}</p>
    </div>
  );
}

function Notice({ label, text }: { label: string; text: string }) {
  return (
    <div className="notice">
      <p className="text-sm font-semibold">{label}</p>
      <p className="mt-1 text-sm text-[var(--muted)]">{text}</p>
    </div>
  );
}

function DownloadCard({
  title,
  text,
  button,
  onClick,
}: {
  title: string;
  text: string;
  button: string;
  onClick: () => void;
}) {
  return (
    <section className="panel">
      <p className="eyebrow">Download</p>
      <h3>{title}</h3>
      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{text}</p>
      <button className="primary-button mt-5 w-full justify-center" onClick={onClick}>
        {button}
      </button>
    </section>
  );
}

function CheckRows({
  children,
  emptyText,
}: {
  children: ReactNode;
  emptyText: string;
}) {
  const items = Children.toArray(children).filter(Boolean);
  const isEmpty = items.length === 0;

  if (isEmpty) {
    return <p className="mt-4 rounded-lg bg-white p-4 text-sm text-[var(--muted)]">{emptyText}</p>;
  }

  return <div className="mt-4 grid gap-2">{items}</div>;
}

function CheckRow({
  title,
  meta,
  children,
}: {
  title: string;
  meta: string;
  children?: ReactNode;
}) {
  return (
    <div className="check-row">
      <div>
        <strong>{title}</strong>
        <p>{meta}</p>
      </div>
      {children ? <div className="check-action">{children}</div> : null}
    </div>
  );
}

function ProfitLossPanel({
  periodLabel,
  statement,
}: {
  periodLabel: string;
  statement: ProfitLossStatement;
}) {
  return (
    <section className="panel xl:col-span-3">
      <div className="section-title">
        <div>
          <p className="eyebrow">Rapportage · {periodLabel}</p>
          <h3>Winst- en verliesrekening</h3>
        </div>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1fr_0.85fr]">
        <div className="statement-block">
          <p className="text-xs font-bold uppercase text-[var(--teal)]">Opbrengsten</p>
          <StatementRows emptyText="Nog geen opbrengsten.">
            {statement.revenueLines.map((line) => (
              <StatementRow key={line.label} label={line.label} value={money.format(line.amount)} />
            ))}
          </StatementRows>
          <StatementTotal label="Totaal opbrengsten" value={money.format(statement.revenueTotal)} />
        </div>
        <div className="statement-block">
          <p className="text-xs font-bold uppercase text-[var(--coral)]">Kosten</p>
          <StatementRows emptyText="Nog geen kosten.">
            {statement.expenseLines.map((line) => (
              <StatementRow key={line.label} label={line.label} value={money.format(line.amount)} />
            ))}
          </StatementRows>
          <StatementRow label="Afschrijvingen" value={money.format(statement.depreciation)} />
          <StatementTotal
            label="Totaal kosten"
            value={money.format(statement.expenseTotal + statement.depreciation)}
          />
        </div>
        <div className="statement-result">
          <p className="text-xs font-bold uppercase text-[var(--muted)]">Resultaat</p>
          <dl className="mt-4 grid gap-3 text-sm">
            <div className="summary-line">
              <dt>Voor afschrijving</dt>
              <dd>{money.format(statement.profitBeforeDepreciation)}</dd>
            </div>
            <div className="summary-line">
              <dt>Na afschrijving</dt>
              <dd className={statement.profitAfterDepreciation >= 0 ? "amount-positive" : "amount-negative"}>
                {money.format(statement.profitAfterDepreciation)}
              </dd>
            </div>
            <div className="summary-line">
              <dt>Fiscaal bij te tellen</dt>
              <dd>{money.format(statement.nonDeductibleCosts)}</dd>
            </div>
            <div className="summary-line">
              <dt>Fiscaal resultaat</dt>
              <dd className={statement.fiscalProfit >= 0 ? "amount-positive" : "amount-negative"}>
                {money.format(statement.fiscalProfit)}
              </dd>
            </div>
            <div className="summary-line">
              <dt>Aflossing naar balans</dt>
              <dd>{money.format(statement.loanPrincipalTotal)}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}

function StatementRows({
  children,
  emptyText,
}: {
  children: ReactNode;
  emptyText: string;
}) {
  const items = Children.toArray(children).filter(Boolean);
  if (!items.length) {
    return <p className="mt-4 text-sm text-[var(--muted)]">{emptyText}</p>;
  }

  return <dl className="mt-4 grid gap-2 text-sm">{items}</dl>;
}

function StatementRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="statement-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function StatementTotal({ label, value }: { label: string; value: string }) {
  return (
    <div className="statement-total">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MonthlySpendablePanel({ months }: { months: MonthlySpendableOverview }) {
  const activeMonths = months.filter(
    (month) =>
      month.paidIncomeInclVat !== 0 ||
      month.paidExpensesInclVat !== 0 ||
      month.openIncomeInclVat !== 0 ||
      month.openExpenseInclVat !== 0,
  );
  const visibleMonths = activeMonths.length ? activeMonths : months.slice(0, 3);

  return (
    <section className="panel xl:col-span-3">
      <div className="section-title">
        <div>
          <p className="eyebrow">Advies</p>
          <h3>Netto te besteden per maand</h3>
        </div>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line)] text-xs font-bold uppercase text-[var(--muted)]">
              <th className="py-3 pr-3">Maand</th>
              <th className="py-3 pr-3">Ontvangen omzet</th>
              <th className="py-3 pr-3">Betaalde uitgaven</th>
              <th className="py-3 pr-3">Btw reserveren</th>
              <th className="py-3 pr-3">Beschikbaar</th>
              <th className="py-3 pr-3">Nog open omzet</th>
            </tr>
          </thead>
          <tbody>
            {visibleMonths.map((month) => (
              <tr className="border-b border-[var(--line)] last:border-b-0" key={month.monthKey}>
                <td className="py-3 pr-3 font-semibold capitalize">{month.monthLabel}</td>
                <td className="py-3 pr-3">{money.format(month.paidIncomeInclVat)}</td>
                <td className="py-3 pr-3">{money.format(month.paidExpensesInclVat)}</td>
                <td className="py-3 pr-3">{money.format(Math.max(0, month.vatReserve))}</td>
                <td className="py-3 pr-3">
                  <strong className={month.spendableAfterVatReserve >= 0 ? "amount-positive" : "amount-negative"}>
                    {money.format(month.spendableAfterVatReserve)}
                  </strong>
                </td>
                <td className="py-3 pr-3">
                  <span className={month.openIncomeInclVat > 0 ? "amount-positive" : ""}>
                    {money.format(month.openIncomeInclVat)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
        Open verkoopfacturen worden apart getoond en tellen pas mee zodra ze als betaald zijn geregistreerd.
      </p>
    </section>
  );
}

function QuarterOverview({
  quarters,
}: {
  quarters: Array<{ quarter: 1 | 2 | 3 | 4; entries: Entry[]; summary: Summary }>;
}) {
  return (
    <section className="panel xl:col-span-3">
      <div className="section-title">
        <div>
          <p className="eyebrow">Boekjaar per kwartaal</p>
          <h3>Kwartaaloverzicht</h3>
        </div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {quarters.map(({ quarter, entries, summary }) => {
          const profit = summary.revenue - summary.costs;
          const vatBalance = summary.vatToPay - summary.vatToClaim;

          return (
            <div className="quarter-card" key={quarter}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">Kwartaal {quarter}</p>
                  <h4>{entries.length} boekingen</h4>
                </div>
                <span className="status-pill">{vatBalance >= 0 ? "Te betalen" : "Terug"}</span>
              </div>
              <dl className="mt-4 grid gap-2 text-sm">
                <div className="summary-line">
                  <dt>Omzet</dt>
                  <dd>{money.format(summary.revenue)}</dd>
                </div>
                <div className="summary-line">
                  <dt>Kosten</dt>
                  <dd>{money.format(summary.costs)}</dd>
                </div>
                <div className="summary-line">
                  <dt>Resultaat</dt>
                  <dd>{money.format(profit)}</dd>
                </div>
                <div className="summary-line">
                  <dt>Btw saldo</dt>
                  <dd>{money.format(Math.abs(vatBalance))}</dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Bar({
  label,
  value,
  max,
  color,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
}) {
  const height = `${Math.max((value / max) * 100, value > 0 ? 8 : 2)}%`;

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col justify-end gap-2">
      <div className="flex min-h-0 items-end">
        <div
          className="w-full rounded-t-md"
          style={{ height, backgroundColor: color }}
          title={`${label}: ${money.format(value)}`}
        />
      </div>
      <div className="text-center text-xs font-semibold text-[var(--muted)]">{label}</div>
    </div>
  );
}

function CompactEntries({ entries }: { entries: Entry[] }) {
  if (!entries.length) {
    return <p className="mt-4 text-sm text-[var(--muted)]">Nog geen boekingen.</p>;
  }

  return (
    <div className="mt-4 grid gap-2">
      {entries.map((entry) => (
        <div className="compact-row" key={entry.id}>
          <div>
            <strong className="block">{entry.relation}</strong>
            <span className="text-xs text-[var(--muted)]">
              {formatDutchDate(entry.date)} · {entry.invoiceNumber ? `Factuur ${entry.invoiceNumber} · ` : ""}{entry.description}
            </span>
          </div>
          <span className={getEntryAmountClass(entry)}>{formatSignedEntryAmount(entry)}</span>
        </div>
      ))}
    </div>
  );
}

const balanceLabels = {
  suspense: "Vraagposten / nog uit te zoeken",
  internal: "Kruisposten", intercompany: "Rekening-courant groepsmaatschappij",
  vatPaid: "Betaalde omzetbelasting", vatReceived: "Ontvangen omzetbelasting",
  corporate: "Betaalde vennootschapsbelasting", draw: "Privéopname", deposit: "Privéstorting", other: "Overige balansposten",
};
type TransferKind = keyof typeof balanceLabels;
const taxPeriods = ["q1", "q2", "q3", "q4", "year", ...Array.from({ length: 12 }, (_, i) => "m" + String(i + 1).padStart(2, "0"))];
function taxLabel(key: string) {
  const [year, part] = key.split("/");
  if (part?.startsWith("m")) return monthLabel(year + "-" + part.slice(1));
  return (part === "year" ? "Jaar" : part.toUpperCase()) + " " + year;
}

function taxRows(admin: Administration) {
  const totals = new Map<string, number>();
  for (const filing of admin.filingDossiers ?? []) {
    if (filing.status === "submitted") totals.set(filing.snapshot.year + "/" + filing.snapshot.period, 0);
  }
  for (const key of Object.keys(admin.vatTargets ?? {})) totals.set(key, 0);
  for (const entry of admin.entries) {
    if (!entry.taxPeriod || (entry.transferKind !== "vatPaid" && entry.transferKind !== "vatReceived")) continue;
    const sign = entry.transferKind === "vatPaid" ? 1 : -1;
    totals.set(entry.taxPeriod, (totals.get(entry.taxPeriod) ?? 0) + sign * Math.round(entry.amount * 100));
  }
  return Array.from(totals.keys()).sort().reverse().map(key => {
    const paid = totals.get(key) ?? 0;
    const target = admin.vatTargets?.[key];
    const left = target == null ? null : Math.round(target * 100) - paid;
    const status = target == null || left === null ? "Aangiftebedrag invullen" : left === 0 ?
      (target === 0 ? "Geen saldo" : target < 0 ? "Ontvangen" : "Betaald") :
      (left > 0 ? "Te betalen " : "Te ontvangen ") + money.format(Math.abs(left) / 100);
    return { key, paid, status };
  });
}

function VatPayments({ admin, setTarget }: { admin: Administration; setTarget: (key: string, value: number) => void }) {
  const [year, changeYear] = useState(String(admin.fiscalYear));
  const [period, changePeriod] = useState("q1");
  const [error, setError] = useState("");
  const key = year + "/" + period;
  const rows = taxRows(admin);
  return <section className="panel grid gap-3">
    <h3 className="text-lg font-semibold">Btw-betalingen per aangiftetijdvak</h3>
    <p>Vergelijk de geboekte betalingen en teruggaven met het bedrag op de ingediende aangifte. Vul een teruggaaf met een minteken in. Het aangiftebedrag is alleen voor de controle.</p>
    <form className="grid gap-3 md:grid-cols-2" onSubmit={event => {
      event.preventDefault();
      const raw = String(new FormData(event.currentTarget).get("target") ?? "").trim();
      const amount = parseAmountInput(raw);
      if (!/^-?\d+(?:[.,]\d{1,2})?$/.test(raw) || amount === null || !Number.isSafeInteger(Math.round(amount * 100))) {
        setError("Gebruik bijvoorbeeld 3500 of -450,25 zonder duizendtallen."); return;
      }
      setError(""); setTarget(key, amount);
    }}>
      <Field label="Aangiftejaar"><input className="input" type="number" required min="1900" max="9999" value={year} onChange={event => changeYear(event.target.value)} /></Field>
      <Field label="Tijdvak"><select className="input" value={period} onChange={event => changePeriod(event.target.value)}>{taxPeriods.map(p => <option key={p} value={p}>{taxLabel((Number(year) >= 1900 && Number(year) <= 9999 ? year : admin.fiscalYear) + "/" + p)}</option>)}</select></Field>
      <Field label="Aangiftebedrag (€)"><input className="input" key={key} name="target" required defaultValue={admin.vatTargets?.[key] ?? ""} /></Field>
      <button className="ghost-button" type="submit">Aangiftebedrag bewaren</button>
      {error && <p role="alert">{error}</p>}
    </form>
    {rows.length ? <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr>{["Tijdvak","Aangifte","Netto betaald","Status"].map(label => <th className="p-2" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.key}>
        <td className="p-2"><button className="document-link" onClick={() => { const [y,p] = row.key.split("/"); changeYear(y); changePeriod(p); }}>{taxLabel(row.key)}</button></td>
        <td className="p-2">{admin.vatTargets?.[row.key] == null ? "—" : money.format(admin.vatTargets[row.key])}</td>
        <td className="p-2">{money.format(row.paid / 100)}</td><td className="p-2">{row.status}</td>
      </tr>)}</tbody>
    </table></div> : <p>Nog geen ingediende tijdvakken of btw-betalingen in deze administratie.</p>}
    <small>Alle boekjaren in deze administratie. Klik op een tijdvak om het controlebedrag aan te passen. Een negatief bedrag onder ‘Netto betaald’ in deze tabel betekent een netto teruggaaf.</small>
  </section>;
}



function transferable(e: Entry) {
  return !e.balanceOnly && !e.issuedInvoiceId && !e.salaryRecordId && !e.payrollDeclarationId &&
    !e.payrollSettlement && !e.rcDga && !e.bankPayments?.length && !e.bankPaymentIds?.length &&
    !e.invoiceNumber?.trim() && !e.depreciationYears && e.category !== loanCategory &&
    !e.wkrType && !e.purchaseVat && !e.salesVat && e.amount > 0;
}

function balanceTransfer(kind: TransferKind, account: string, data: Pick<Entry, "id" | "date" | "type" | "amount" | "description">, original?: Entry): Entry {
  if (original && !transferable(original)) throw new Error("Deze boeking heeft een aparte verwerking.");
  if (!account.trim() || !Number.isFinite(data.amount) || data.amount <= 0) throw new Error("Controleer tegenrekening en bedrag.");
  return {
    id: data.id, date: data.date, paidDate: original?.paidDate || data.date,
    relation: account.trim(), type: data.type, amount: data.amount, description: data.description,
    category: balanceLabels[kind],
    status: "paid", balanceOnly: true, vatRate: 0, documentId: original?.documentId,
    transferKind: kind, transferOriginal: original,
  };
}

function ReviewPanel({ entries, periodLabel, onUpdate, onInvoice, onDownload, onPayroll }: {
  entries: Entry[]; periodLabel: string; onUpdate: (entry: Entry) => void; onInvoice: (entry: Entry) => void;
  onDownload: (rows: Entry[]) => void; onPayroll: () => void;
}) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState("");
  const rows = entries.filter(e => [e.relation, e.description, e.reviewNote, e.category, formatDutchDate(e.date), money.format(e.amount)]
    .join(" ").toLowerCase().includes(query.trim().toLowerCase())).sort((a,b) => a.date.localeCompare(b.date));
  const total = (type: EntryType) => money.format(rows.reduce((sum,e) => sum + (e.type === type ? e.amount : 0), 0));
  return <section className="panel mt-6 grid gap-4">
    <div className="section-title"><div><p className="eyebrow">{periodLabel}</p><h3>Vraagposten · {rows.length} van {entries.length}</h3></div>
      <button className="secondary-button" disabled={!rows.length} onClick={() => onDownload(rows)}>Download selectie als PDF</button></div>
    <p>Bij {total("income")} · Af {total("expense")}</p>
    <input className="input" type="search" aria-label="Zoek in vraagposten" placeholder="Zoek op relatie, omschrijving, bedrag of vraag" value={query} onChange={event => setQuery(event.target.value)} />
    {!rows.length && <p>{query ? "Geen resultaten voor deze zoekopdracht." : "Geen openstaande vragen in deze periode. Voeg een vraagpost toe via Boekingen → Balanspost boeken."}</p>}
    {rows.map(e => <article key={e.id} className="grid gap-3 border-t border-[var(--line)] py-4">
      <div><p className="eyebrow">{formatDutchDate(e.date)} · {e.category}</p>
        <h4 className="font-bold">{e.relation} · {e.type === "income" ? "Bij" : "Af"} {money.format(e.amount)}</h4><p>{e.description}</p></div>
      <form className="grid gap-2" onSubmit={event => {
        event.preventDefault();
        const note = String(new FormData(event.currentTarget).get("note") ?? "").trim();
        if (note) onUpdate({ ...e, reviewNote: note });
      }}>
        <Field label="Vraag voor de klant"><textarea name="note" className="input" required maxLength={500} defaultValue={e.reviewNote} /></Field>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="ghost-button">Vraag bewaren</button>
          {e.transferKind !== "suspense" && <button type="button" className="secondary-button" onClick={() => {
            if (window.confirm("Vraag afsluiten en de huidige boeking behouden?")) onUpdate({ ...e, reviewNote: undefined });
          }}>Huidige boeking bevestigen</button>}
          <button type="button" className="secondary-button" onClick={() => setExpanded(expanded === e.id ? "" : e.id)}>{expanded === e.id ? "Annuleren" : "Toewijzen aan balanspost"}</button>
          <button type="button" className="ghost-button" onClick={() => onInvoice(e)}>Als inkomsten of uitgaven verwerken</button>
        </div>
      </form>
      {expanded === e.id && <TransferPanel resolving={e} entries={[]} year={Number(e.date.slice(0,4))} onPayroll={onPayroll} onSave={next => { setExpanded(""); onUpdate(next); }} />}
    </article>)}
  </section>;
}

function TransferPanel({ entries, year, onSave, onPayroll, resolving }: {
  resolving?: Entry;
  onPayroll: () => void;
  entries: Entry[]; year: number; onSave: (entry: Entry) => void;
}) {
  const [selected, setSelected] = useState(resolving?.id ?? "");
  const [kind, setKind] = useState<TransferKind>("internal");
  const [error, setError] = useState("");
  const candidates = entries.filter(e => transferable(e) || (kind === "suspense" && !e.reviewNote && (e.transferKind === "intercompany" || e.transferKind === "other")));
  const original = resolving ?? candidates.find(e => e.id === selected);
  const internal = kind === "internal";
  const vat = kind === "vatPaid" || kind === "vatReceived";
  const tax = vat || kind === "corporate";
  const fixed = tax || kind === "draw" || kind === "deposit";
  const direction = kind === "vatReceived" || kind === "deposit" ? "income" : "expense";
  const net = entries.reduce((sum, e) => e.transferKind === "internal" ? sum + (e.type === "expense" ? e.amount : -e.amount) : sum, 0);
  return <details className="panel" open={resolving ? true : undefined}>
    <summary className="cursor-pointer font-semibold">{resolving ? "Definitieve balanspost" : "Balanspost boeken"}</summary>
    {!resolving && <p className="my-3">Kruisposten in deze periode (af − bij) · {money.format(roundCents(net))}</p>}
    <form className="grid gap-3 md:grid-cols-2" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      const read = (key: string) => String(fields.get(key) ?? "").trim();
      const date = original?.date || read("date");
      const amount = original ? roundCents(getEntryTotalInclVat(original)) : parseAmountInput(read("amount"));
      if ((selected && !original) || !date.startsWith(year + "-") || !amount || !Number.isFinite(amount) || amount <= 0 || roundCents(amount) !== amount || !read("account")) {
        setError("Controleer de boeking, het boekjaar, de tegenrekening en het positieve bedrag met maximaal twee decimalen.");
        return;
      }
      if (original && fixed && original.type !== direction) {
        setError("De richting van deze boeking past niet bij de gekozen balanspost."); return;
      }
      const taxPeriod = tax ? read("taxYear") + "/" + (vat ? read("period") : "year") : undefined;
      if (taxPeriod && (!/^[0-9]{4}$/.test(read("taxYear")) || (vat && !taxPeriods.includes(read("period"))))) {
        setError("Kies het aangiftejaar en tijdvak."); return;
      }
      const reviewNote = read("reviewNote");
      if (kind === "suspense" && !reviewNote) { setError("Vul de vraag voor de klant in."); return; }
      if (!resolving && original?.transferKind && kind === "suspense") {
        onSave({ ...original, reviewNote }); form.reset(); setSelected(""); setKind("internal"); setError(""); return;
      }
      if (resolving && !window.confirm("Deze vraagpost vervangen door " + balanceLabels[kind] + "?")) return;
      if (!resolving && original && !window.confirm("Deze boeking wordt betaald gemarkeerd. Het volledige bedrag van " + money.format(amount) + " verhuist naar de balans. Eerdere omzet, kosten en btw van deze regel vervallen. Doorgaan?")) return;
      const transfer = balanceTransfer(kind, read("account"), {
        id: original?.id || uid(), date, amount,
        type: fixed ? direction : original?.type || (read("direction") === "income" ? "income" : "expense"),
        description: [taxPeriod ? balanceLabels[kind] + " " + taxLabel(taxPeriod) : "", original?.description || read("description")].filter(Boolean).join(" · ") || balanceLabels[kind],
      }, resolving ? undefined : original);
      onSave({ ...transfer, taxPeriod, reviewNote: reviewNote || undefined,
        paidDate: original?.paidDate || transfer.paidDate, documentId: original?.documentId,
        transferOriginal: resolving ? resolving.transferOriginal : transfer.transferOriginal });
      form.reset(); setSelected(""); setKind("internal"); setError("");
    }}>
      {!resolving && <Field label="Boeking"><select className="input" value={selected} onChange={e => setSelected(e.target.value)}>
        <option value="">Nieuwe overboeking</option>
        {candidates.map(e => <option key={e.id} value={e.id}>{formatDutchDate(e.date)} · {e.type === "income" ? "Bij" : "Af"} {money.format(getEntryTotalInclVat(e))} · {e.relation} · {e.description}</option>)}
      </select></Field>}
      <Field label="Verwerking"><select className="input" value={kind} onChange={e => { if (!resolving && original?.transferKind) setSelected(""); if (e.target.value === "payroll") { onPayroll(); return; } setKind(e.target.value as TransferKind); setError(""); }}>
        <option value="internal">Kruispost · eigen rekeningen</option>
        <option value="intercompany">Rekening-courant · andere bv</option>
        <option value="vatPaid">Betaalde omzetbelasting</option>
        <option value="vatReceived">Ontvangen omzetbelasting</option>
        {!resolving && <option value="payroll">Betaalde loonheffingen → naar Loonheffingen</option>}
        {!resolving && <option value="suspense">Vraagposten / nog uit te zoeken</option>}
        <option value="corporate">Betaalde vennootschapsbelasting</option>
        <option value="draw">Privéopname</option>
        <option value="deposit">Privéstorting</option>
        <option value="other">Overige balansposten</option>
      </select></Field>
      {kind === "suspense" && <Field label="Vraag voor de klant"><textarea className="input" name="reviewNote" required maxLength={500} placeholder="Waarvoor is dit bedrag overgemaakt?" /></Field>}
      <p className="md:col-span-2">{kind === "suspense" ? "Vul de bankomschrijving in en kies eventueel een bestaande boeking. Bij een bestaande rekening-courant tussen bv’s of overige balanspost blijft de categorie behouden." : internal ? "Boek de afschrijving en de ontvangst apart." : kind === "intercompany" ? "Boek de tegenpost ook in de andere bv. Koppel een factuurbetaling aan de factuur." : vat ? "Kies het tijdvak van de aangifte en gebruik de bankdatum als boekdatum. Vul onder Btw-betalingen het aangiftebedrag in voor de controle." : kind === "corporate" ? "Kies het belastingjaar van de aanslag." : kind === "other" ? "Vul de balansrekening en de tegenpartij in." : "Voor privébewegingen van de ondernemer. Gebruik voor een dga de rekening-courant DGA."} Balansposten blijven buiten resultaat en btw.</p>
      {tax && <>
        <Field label="Belastingjaar"><input className="input" type="number" name="taxYear" required min="1900" max="9999" defaultValue={year} /></Field>
        {vat && <Field label="Aangiftetijdvak"><select className="input" name="period" required defaultValue=""><option value="">Kies tijdvak</option>{taxPeriods.map(p => <option key={p} value={p}>{taxLabel(year + "/" + p).replace(String(year), "").trim()}</option>)}</select></Field>}
      </>}
      <Field label={internal ? "Andere eigen rekening" : kind === "intercompany" ? "Naam andere bv" : kind === "other" ? "Balansrekening en tegenpartij" : "Relatie"}><input key={kind + selected} className="input" required name="account" readOnly={tax || Boolean(!resolving && original?.transferKind)} defaultValue={tax ? "Belastingdienst" : original?.relation || (fixed ? "Privé" : kind === "suspense" ? "Onbekende relatie" : "")} /></Field>
      {!selected && <>
        <Field label="Boekdatum"><input className="input" type="date" name="date" required min={year + "-01-01"} max={year + "-12-31"} /></Field>
        <Field label="Richting"><select key={kind} className="input" name="direction" disabled={fixed} defaultValue={direction}><option value="expense">Afgeschreven</option><option value="income">Bijgeschreven</option></select></Field>
        <Field label="Bedrag (€)"><input className="input" name="amount" inputMode="decimal" required /></Field>
        <Field label="Omschrijving"><input className="input" name="description" required={kind === "suspense"} /></Field>
      </>}
      {error && <p role="alert">{error}</p>}
      <button className="primary-button" type="submit">{resolving ? "Vraagpost verwerken" : kind === "suspense" ? "Vraagpost bewaren" : selected ? "Omzetten naar balanspost" : "Balanspost opslaan"}</button>
    </form>
  </details>;
}

function EntryTable({
  entries,
  onDocument,
  onEdit,
  onRemove,
  onDownload,
  periodLabel,
}: {
  entries: Entry[];
  onDocument: (id: string) => void;
  onEdit: (entry: Entry) => void;
  onRemove: (entryId: string) => void;
  onDownload: () => void;
  periodLabel: string;
}) {
  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <p className="eyebrow">{entries.length} regels</p>
          <h3>Boekingen</h3>
          <p className="mt-1 text-xs font-semibold text-[var(--muted)]">{periodLabel}</p>
        </div>
        <button className="secondary-button" onClick={onDownload}>
          Download
        </button>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[1240px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line)] text-xs font-bold uppercase text-[var(--muted)]">
              <th className="py-3 pr-3">Relatie</th>
              <th className="py-3 pr-3">Datum</th>
              <th className="py-3 pr-3">Factuur</th>
              <th className="py-3 pr-3">Omschrijving</th>
              <th className="py-3 pr-3">Excl. btw</th>
              <th className="py-3 pr-3">Btw</th>
              <th className="py-3 pr-3">Status</th>
              <th className="py-3 pr-3">Soort</th>
              <th className="py-3 pr-3">Categorie</th>
              <th className="py-3 pr-3">Verwerking</th>
              <th className="py-3 pr-3">Afschrijving</th>
              <th className="py-3 pr-3">Actie</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr className="border-b border-[var(--line)] last:border-b-0" key={entry.id}>
                <td className="py-3 pr-3 font-semibold">{entry.relation}</td>
                <td className="py-3 pr-3">{formatDutchDate(entry.date)}</td>
                <td className="py-3 pr-3">{entry.invoiceNumber || "-"}</td>
                <td className="py-3 pr-3">
                  <strong className="block">{entry.description}</strong>
                  {entry.reviewNote && <span className="status-pill">Nog uit te zoeken</span>}
                  {entry.documentId && <button className="document-link" onClick={() => onDocument(entry.documentId!)}>↓ Origineel document</button>}
                </td>
                <td className="py-3 pr-3">{money.format(entry.amount)}</td>
                <td className="py-3 pr-3">{entry.vatRate}%{entry.purchaseVat === "nl_reverse" ? " verlegd" : ""}</td>
                <td className="py-3 pr-3">
                  <span className="font-semibold">{entry.payrollDeclarationId && !entry.balanceOnly ? "Via aangifte" : entry.rcKind === "opening" ? "Beginsaldo" : entry.status === "paid" ? "Betaald" : "Open"}</span>
                  {entry.status === "paid" && entry.paidDate ? (
                    <span className="block text-xs text-[var(--muted)]">op {entry.paidDate}</span>
                  ) : null}
                </td>
                <td className="py-3 pr-3">{entry.transferKind ? (entry.type === "income" ? "Balans · bij" : "Balans · af") : entry.balanceOnly ? "Balans" : entry.type === "income" ? "Inkomsten" : "Uitgaven"}</td>
                <td className="py-3 pr-3">{entry.category}</td>
                <td className="py-3 pr-3">
                  <span className="text-xs font-semibold text-[var(--muted)]">
                    {formatEntryProcessing(entry)}
                  </span>
                  {entry.nonDeductibleNote ? (
                    <span className="block text-xs text-[var(--muted)]">{entry.nonDeductibleNote}</span>
                  ) : null}
                </td>
                <td className="py-3 pr-3">
                  {entry.depreciationYears
                    ? `${entry.depreciationYears} jaar · ${money.format(entry.amount / entry.depreciationYears)} p.j.`
                    : "-"}
                </td>
                <td className="py-3 pr-3">
                  <div className="flex gap-2">
                    {(!entry.transferKind || entry.transferOriginal) && <button className="ghost-button" onClick={() => onEdit(entry)}>
                      {entry.transferOriginal ? "Herstel boeking" : "Bewerk"}
                    </button>}
                    {!entry.transferOriginal && <button className="ghost-button" onClick={() => onRemove(entry.id)}>
                      Verwijder
                    </button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!entries.length && <p className="py-6 text-sm text-[var(--muted)]">Nog geen boekingen.</p>}
      </div>
    </section>
  );
}

function InvoiceImportPanel({
  vatDeductionPercent,
  fiscalYear,
  period,
  bookableCount,
  contacts,
  drafts,
  importStatus,
  onAddContact,
  onAddVatLine,
  onBookSelected,
  onClear,
  onImport,
  onRemove,
  onRemoveVatLine,
  onUpdate,
  onUpdateSalesVat,
  onUpdateVatLine,
  selectedCount,
}: {
  vatDeductionPercent: number;
  fiscalYear: number;
  period: PeriodKey;
  bookableCount: number;
  contacts: Contact[];
  drafts: InvoiceDraft[];
  importStatus: string;
  onAddContact: (draft: InvoiceDraft) => void;
  onAddVatLine: (draftId: string) => void;
  onBookSelected: () => void;
  onClear: () => void;
  onImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onRemove: (draftId: string) => void;
  onRemoveVatLine: (draftId: string, lineId: string) => void;
  onUpdateSalesVat: (draftId: string, value: SalesVatDraft) => void;
  onUpdate: (draftId: string, field: keyof InvoiceDraft, value: string | boolean) => void;
  onUpdateVatLine: (
    draftId: string,
    lineId: string,
    field: keyof InvoiceVatLine,
    value: string | SalesVatDraft,
  ) => void;
  selectedCount: number;
}) {

  return (
    <div className="mt-6 grid gap-5">
      <section className="panel invoice-upload-panel">
        <div className="section-title">
          <div>
            <p className="eyebrow">Facturen verwerken</p>
            <h3>Meerdere facturen uploaden</h3>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted)]">
              Upload verkoopfacturen, inkoopfacturen, bonnen of UBL-bestanden. BoekBalans maakt
              conceptboekingen die je eerst controleert.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="primary-button">
              Kies bestanden
              <input
                className="sr-only"
                multiple
                onChange={onImport}
                type="file"
                accept="application/pdf,image/*,.xml,.ubl,.csv,.txt"
              />
            </label>
            <button className="secondary-button" onClick={onBookSelected} type="button">
              Boek selectie
            </button>
            {drafts.length ? (
              <button className="ghost-button" onClick={onClear} type="button">
                Leeg lijst
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <Metric label="Conceptfacturen" value={String(drafts.length)} accent="teal" />
          <Metric label="Geselecteerd" value={String(selectedCount)} accent="blue" />
          <Metric label="Boekbaar" value={String(bookableCount)} accent="yellow" />
        </div>

        <div className="mt-4 rounded-lg border border-[var(--line)] bg-white p-4">
          <p className="text-sm font-semibold">Slim inlezen</p>
          <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
            UBL/XML-facturen leest BoekBalans rechtstreeks in met factuurnummer, relatie, bedragen
            en btw-regels. PDF&apos;s, afbeeldingen en scanbundels met meerdere facturen worden met AI
            gelezen; als dat niet lukt maakt de app een lokaal controlevoorstel.
          </p>
          {importStatus ? (
            <p className="mt-2 text-sm font-semibold text-[var(--teal)]">{importStatus}</p>
          ) : null}
        </div>
      </section>

      <section className="grid gap-4">
        {drafts.map((draft) => {
          const amount = parseAmountInput(draft.amount);
          const validVatLines = getValidInvoiceVatLines(draft);
          const splitTotal = calculateInvoiceVatLineTotal(draft.vatLines);
          const usesSplitLines = draft.vatLines.length > 1;
          const resolvedSalesLines = draft.type === "income" ? resolveSalesInvoiceLines(salesDraftLines(draft), draft.salesVat) : [];
          const treatmentError = draft.type === "income" ? salesInvoiceLinesError(salesDraftLines(draft), draft.salesVat) : "";
          const expenseTax = invoiceExpenseTax(draft, Number(vatDeductionPercent));
          const expenseError = draft.type === "expense" ? expenseTax.error : "";
          const isBookable = !expenseError && !treatmentError && !vatDateError(draft.type, draft.date, resolveVatDate(draft.type, draft.date, draft.vatDate, fiscalYear, period)) && (usesSplitLines
            ? draft.description.trim() && validVatLines.length === draft.vatLines.length
            : draft.description.trim() && isValidBookingAmount(amount));

          return (
            <article className="invoice-draft-card" key={draft.id}>
              <div className="invoice-draft-header">
                <label className="toggle-line compact-toggle">
                  <input
                    checked={draft.selected}
                    onChange={(event) => onUpdate(draft.id, "selected", event.target.checked)}
                    type="checkbox"
                  />
                  <span>Meenemen</span>
                </label>
                <div className="min-w-0">
                  <h4>{draft.fileName}</h4>
                  <p>
                    {draft.source} · zekerheid {draft.confidence}% · {(draft.fileSize / 1024).toFixed(0)} KB
                  </p>
                </div>
                <span className={`status-pill ${isBookable ? "" : "warning-pill"}`}>
                  {isBookable ? "Boekbaar" : "Aanvullen"}
                </span>
              </div>

              <div className="invoice-form-grid">
                <RelationPicker value={draft.relation} onChange={(relation) => onUpdate(draft.id, "relation", relation)} contacts={contacts} role={draft.type === "income" ? "customer" : "supplier"} onAdd={() => onAddContact(draft)} />
                <Field label="Factuurdatum">
                  <DutchDateInput
                    className="input"

                    value={draft.date}
                    onChange={(event) => onUpdate(draft.id, "date", event.target.value)}
                  />
                </Field>
                {draft.type === "expense" && <VatPeriodField reverseCharge={draft.purchaseVat === "nl_reverse"} date={draft.date} selection={draft.vatDate} year={fiscalYear} period={period} onChange={(value) => onUpdate(draft.id, "vatDate", value)} />}
                <Field label="Factuurnummer">
                  <input
                    className="input"
                    value={draft.invoiceNumber}
                    onChange={(event) => onUpdate(draft.id, "invoiceNumber", event.target.value)}
                  />
                </Field>
                <Field label="Omschrijving">
                  <input
                    className="input"
                    value={draft.description}
                    onChange={(event) => onUpdate(draft.id, "description", event.target.value)}
                  />
                </Field>
                <Field label="Bedrag excl. btw">
                  <input
                    className="input"
                    inputMode="decimal"
                    readOnly={usesSplitLines}
                    value={draft.amount}
                    onChange={(event) => onUpdate(draft.id, "amount", event.target.value)}
                  />
                </Field>
                <Field label={draft.type === "expense" && draft.purchaseVat === "nl_reverse" ? "Rekentarief verlegde btw" : "Btw"}>
                  <select
                    className="input"
                    disabled={usesSplitLines || draft.type === "income" && (draft.salesVat?.treatment ?? "nl") !== "nl"}
                    value={draft.vatRate}
                    onChange={(event) => onUpdate(draft.id, "vatRate", event.target.value)}
                  >
                    {!["0", "9", "21"].includes(draft.vatRate) && <option value={draft.vatRate}>{draft.vatRate}% gedetecteerd; beoordeel behandeling</option>}
                    <option value="21">21%</option>
                    <option value="9">9%</option>
                    <option value="0">0%</option>
                  </select>
                </Field>
                {draft.type === "expense" && <PurchaseVatFields value={draft.purchaseVat} onChange={value => onUpdate(draft.id, "purchaseVat", value)} />}
                {draft.type === "income" && !usesSplitLines && <InternationalVatFields value={draft.salesVat} onChange={(value) => onUpdateSalesVat(draft.id, value)} />}
                {treatmentError && <p role="alert" className="text-sm text-red-700">{treatmentError}</p>}
                <Field label="Status">
                  <select
                    className="input"
                    value={draft.status}
                    onChange={(event) => onUpdate(draft.id, "status", event.target.value as EntryStatus)}
                  >
                    <option value="paid">Betaald</option>
                    <option value="open">Open</option>
                  </select>
                </Field>
                {draft.status === "paid" ? (
                  <Field label="Betaaldatum">
                    <DutchDateInput
                      className="input"

                      value={draft.paidDate}
                      onChange={(event) => onUpdate(draft.id, "paidDate", event.target.value)}
                    />
                  </Field>
                ) : null}
                <Field label="Soort">
                  <select
                    className="input"
                    value={draft.type}
                    onChange={(event) => onUpdate(draft.id, "type", event.target.value as EntryType)}
                  >
                    <option value="income">Verkoopfactuur</option>
                    <option value="expense">Inkoopfactuur</option>
                  </select>
                </Field>
                <Field label="Categorie">
                  <select
                    className="input"
                    value={draft.category}
                    disabled={usesSplitLines}
                    onChange={(event) => onUpdate(draft.id, "category", event.target.value)}
                  >
                    {entryCategories[draft.type].map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              {draft.type === "expense" && <ExpenseTaxTool reverseCharge={draft.purchaseVat === "nl_reverse"} rule={expenseTax.rule} blocked={draft.inputVatBlocked ?? false} manual={draft.nonDeductibleAmount ?? ""} note={draft.nonDeductibleNote ?? ""}
                gross={expenseTax.gross} vatRate={draft.vatRate} base={expenseTax.base} vat={expenseTax.vat} deductionPercent={vatDeductionPercent} split={usesSplitLines}
                onRule={(value) => onUpdate(draft.id, "expenseTaxRule", value)} onGross={(value) => onUpdate(draft.id, "receiptGross", value)} onRate={(value) => onUpdate(draft.id, "vatRate", value)}
                onBlocked={(value) => onUpdate(draft.id, "inputVatBlocked", value)} onManual={(value) => onUpdate(draft.id, "nonDeductibleAmount", value)} onNote={(value) => onUpdate(draft.id, "nonDeductibleNote", value)} />}
              {expenseError && <p role="alert" className="text-sm text-red-700">{expenseError}</p>}
              {(

                <div className="invoice-vat-lines">
                  <div className="section-title">
                    <div>
                      <p className="eyebrow">
                        {draft.type === "income" ? "Btw-regels verkoopfactuur" : "Btw-regels inkoopfactuur"}
                      </p>
                      <h4>Factuurregels en btw-behandeling</h4>
                    </div>
                    <button
                      className="secondary-button"
                      onClick={() => onAddVatLine(draft.id)}
                      type="button"
                    >
                      Regel toevoegen
                    </button>
                  </div>
                  <div className="mt-3 grid gap-2">
                    {usesSplitLines && draft.vatLines.map((line, index) => (
                      <div className="invoice-vat-line" key={line.id}>
                        <Field label={`Regel ${index + 1}`}>
                          <select
                            className="input"
                            value={line.category}
                            onChange={(event) =>
                              onUpdateVatLine(draft.id, line.id, "category", event.target.value)
                            }
                          >
                            {entryCategories[draft.type].map((category) => (
                              <option key={category} value={category}>
                                {category}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Bedrag excl. btw">
                          <input
                            className="input"
                            inputMode="decimal"
                            value={line.amount}
                            onChange={(event) =>
                              onUpdateVatLine(draft.id, line.id, "amount", event.target.value)
                            }
                          />
                        </Field>
                        <Field label="Btw">
                          <select
                            className="input"
                            value={line.vatRate}
                            disabled={draft.type === "income" && (line.salesVat ?? draft.salesVat)?.treatment !== "nl" && Boolean(line.salesVat ?? draft.salesVat)}
                            onChange={(event) =>
                              onUpdateVatLine(draft.id, line.id, "vatRate", event.target.value)
                            }
                          >
                            <option value="21">21%</option>
                            <option value="9">9%</option>
                            <option value="0">0%</option>
                          </select>
                        </Field>
                        {draft.type === "income" && <div className="vat-line-treatment"><InternationalVatFields value={line.salesVat ?? (resolvedSalesLines[index]?.salesVat ? toSalesVatDraft(resolvedSalesLines[index].salesVat) : draft.salesVat)} onChange={(value) => onUpdateVatLine(draft.id, line.id, "salesVat", value)} /></div>}
                        <button
                          className="ghost-button"
                          disabled={draft.vatLines.length <= 1}
                          onClick={() => onRemoveVatLine(draft.id, line.id)}
                          type="button"
                        >
                          Verwijder
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-sm font-semibold text-[var(--muted)]">
                    Grondslag: {money.format(usesSplitLines ? splitTotal : amount || 0)}{draft.type === "income" ? ` · Factuurtotaal: ${money.format(salesInvoiceTotals(salesDraftLines(draft), draft.salesVat).gross || 0)}` : draft.purchaseVat === "nl_reverse" ? ` · Factuurtotaal zonder btw: ${money.format(expenseTax.base)} · Zelf aangegeven btw (2a): ${money.format(expenseTax.vat)}` : ""}
                  </p>
                </div>
              )}

              <div className="invoice-draft-footer">
                <p>{draft.note}</p>
                <button className="ghost-button" onClick={() => onRemove(draft.id)} type="button">
                  Verwijder
                </button>
              </div>
            </article>
          );
        })}

        {!drafts.length ? (
          <section className="panel">
            <p className="text-sm text-[var(--muted)]">
              Nog geen facturen geupload. Kies meerdere bestanden om een werkvoorraad met
              conceptboekingen te maken.
            </p>
          </section>
        ) : null}
      </section>
    </div>
  );
}

