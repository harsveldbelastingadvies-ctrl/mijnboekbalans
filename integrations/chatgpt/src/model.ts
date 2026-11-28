import { createHash, timingSafeEqual } from "node:crypto";

export const READ = "boekbalans:read";
export const DRAFT = "boekbalans:drafts";
export const scopes = [READ, DRAFT, "offline_access"];
export const incomeCategories = ["Omzet diensten", "Omzet producten", "Abonnementen", "Overige inkomsten"] as const;

export type Entry = {
  id: string; date: string; invoiceNumber?: string; description: string; relation: string;
  type: string; category: string; amount: number; vatRate: number; status: string;
  invoiceVatAmount?: number; documentId?: string;
};
export type Administration = {
  id: string; name: string; fiscalYear: number; kvk?: string;
  entries: Entry[]; contacts: Array<{ id: string; name: string; type: string }>;
  [key: string]: unknown;
};
export type Workspace = {
  profile: { pinHash: string; createdAt: string }; revision?: string; updatedAt: string;
  administrations: Administration[]; [key: string]: unknown;
};
export type GrantProps = { connectionId: string; administrationIds: string[]; credentialDigest: string };
export type Invoice = {
  invoiceNumber: string; date: string; contactId: string; description: string;
  category: typeof incomeCategories[number]; amountExVat: number;
  vatRate: 0 | 9 | 21; vatAmount: number; amountInclVat: number;
  documentId?: string;
};
export type Batch = {
  id: string; administrationId: string; owner: string; digest: string;
  invoices: Invoice[]; createdAt: string; expiresAt: string;
  status: "draft" | "booked"; bookedRevision?: string;
};
export class InputError extends Error { }
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const credentialDigest = (store: Workspace) => digest(`${store.profile.createdAt}:${store.profile.pinHash}`);
export function equal(a: string, b: string) {
  const aa = Buffer.from(a), bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}
export function validPin(store: Workspace, pin: unknown) {
  return typeof pin === "string" && /^\d{4,12}$/.test(pin) && equal(digest(pin), store.profile.pinHash);
}
export function authorized(store: Workspace, props: GrantProps, id?: string) {
  if (!props || !Array.isArray(props.administrationIds) || !equal(props.credentialDigest || "", credentialDigest(store))) throw new InputError("De koppeling is verlopen. Meld opnieuw aan.");
  if (id && !props.administrationIds.includes(id)) throw new InputError("Geen toegang tot deze administratie.");
}
export function administration(store: Workspace, props: GrantProps, id: string) {
  authorized(store, props, id);
  const admin = store.administrations.find(a => a.id === id);
  if (!admin) throw new InputError("Administratie niet gevonden.");
  return admin;
}
export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function cents(value: number) {
  if (!Number.isFinite(value) || Math.abs(value) > 10_000_000 || Math.abs(value * 100 - Math.round(value * 100)) > 0.00001) throw new InputError("Gebruik eurobedragen met maximaal twee decimalen.");
  return Math.round(value * 100);
}
const key = (value: string) => value.trim().toLocaleLowerCase("nl-NL");

// First version deliberately supports existing Dutch sales invoices with one VAT rate.
// Neither ambiguous tax treatments nor payment dates are inferred.
export function validateInvoices(admin: Administration, invoices: Invoice[]) {
  if (!Array.isArray(invoices) || !invoices.length || invoices.length > 100) throw new InputError("Lever 1 tot 100 verkoopfacturen aan.");
  const seen = new Set(admin.entries.filter(e => e.type === "income" && e.invoiceNumber).map(e => key(e.invoiceNumber!)));
  for (const item of invoices) {
    if (!item.invoiceNumber.trim() || item.invoiceNumber.length > 80 || !item.description.trim() || item.description.length > 1000) throw new InputError("Factuurnummer of omschrijving ontbreekt of is te lang.");
    if (!validDate(item.date) || Number(item.date.slice(0, 4)) !== admin.fiscalYear) throw new InputError(`${item.invoiceNumber}: controleer factuurdatum en boekjaar.`);
    if (seen.has(key(item.invoiceNumber))) throw new InputError(`${item.invoiceNumber}: dit verkoopfactuurnummer bestaat al of komt dubbel voor.`);
    seen.add(key(item.invoiceNumber));
    const contact = admin.contacts.find(c => c.id === item.contactId && ["customer", "both"].includes(c.type));
    if (!contact) throw new InputError(`${item.invoiceNumber}: selecteer een bestaande debiteur uit deze administratie.`);
    if (!incomeCategories.includes(item.category) || ![0, 9, 21].includes(item.vatRate)) throw new InputError("Categorie of btw-tarief wordt nog niet ondersteund.");
    const base = cents(item.amountExVat), vat = cents(item.vatAmount), gross = cents(item.amountInclVat);
    if (!base || !gross) throw new InputError(`${item.invoiceNumber}: een nulfactuur vereist afzonderlijke beoordeling.`);
    if (base + vat !== gross || (vat !== 0 && Math.sign(base) !== Math.sign(vat))) throw new InputError(`${item.invoiceNumber}: grondslag, btw en totaal sluiten niet aan.`);
    if (Math.abs(vat - Math.round(base * item.vatRate / 100)) > 1) throw new InputError(`${item.invoiceNumber}: btw wijkt af van het opgegeven tarief.`);
    if (item.vatRate === 0 && vat !== 0) throw new InputError(`${item.invoiceNumber}: bij 0% moet het btw-bedrag nul zijn.`);
  }
}
export function invoiceEntries(admin: Administration, batch: Batch): Entry[] {
  validateInvoices(admin, batch.invoices);
  return batch.invoices.map((i, index) => ({
    id: `mcp-${batch.id}-${index}`, date: i.date, invoiceNumber: i.invoiceNumber.trim(),
    description: i.description.trim(), relation: admin.contacts.find(c => c.id === i.contactId)!.name,
    type: "income", category: i.category, amount: i.amountExVat,
    vatRate: i.vatRate, invoiceVatAmount: i.vatAmount, status: "open",
    ...(i.documentId ? { documentId: i.documentId } : {}),
  }));
}
export function totals(invoices: Invoice[]) {
  const sums = invoices.reduce((sum, i) => [sum[0] + cents(i.amountExVat), sum[1] + cents(i.vatAmount), sum[2] + cents(i.amountInclVat)], [0, 0, 0]);
  return { amountExVat: sums[0] / 100, vatAmount: sums[1] / 100, amountInclVat: sums[2] / 100 };
}
export function safeEntry(e: Entry) {
  return { id: e.id, date: e.date, invoiceNumber: e.invoiceNumber, description: e.description,
    relation: e.relation, type: e.type, category: e.category, amount: e.amount,
    vatRate: e.vatRate, status: e.status, documentId: e.documentId, invoiceVatAmount: e.invoiceVatAmount };
}
