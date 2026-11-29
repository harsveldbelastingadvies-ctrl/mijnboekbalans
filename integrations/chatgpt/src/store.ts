import { randomUUID } from "node:crypto";
import { administration, authorized, credentialDigest, digest, InputError, invoiceEntries, validateInvoices, type Batch, type GrantProps, type Invoice, type Workspace } from "./model.ts";

export const schema = [
  "CREATE TABLE IF NOT EXISTS mcp_connections (id TEXT PRIMARY KEY, administration_ids TEXT NOT NULL, credential_digest TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS mcp_invoice_batches (id TEXT PRIMARY KEY, owner TEXT NOT NULL, idempotency_key TEXT NOT NULL, digest TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', UNIQUE(owner, idempotency_key))",
  "CREATE TABLE IF NOT EXISTS mcp_login_attempts (id TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS mcp_audit (id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, administration_id TEXT NOT NULL, action TEXT NOT NULL, batch_id TEXT, revision TEXT, created_at TEXT NOT NULL)",
];
export async function ensureSchema(db: D1Database) { await db.batch(schema.map(sql => db.prepare(sql))); }
export async function readStore(db: D1Database): Promise<Workspace> {
  const row = await db.prepare("SELECT data FROM workspace_store WHERE id = 'main'").first<{ data: string }>();
  if (!row) throw new InputError("De BoekBalans-werkruimte is nog niet ingesteld.");
  return JSON.parse(row.data);
}
export async function checkGrant(db: D1Database, props: GrantProps) {
  const store = await readStore(db); authorized(store, props);
  const row = await db.prepare("SELECT id FROM mcp_connections WHERE id = ? AND revoked = 0 AND credential_digest = ? AND administration_ids = ?")
    .bind(props.connectionId, props.credentialDigest, JSON.stringify(props.administrationIds)).first();
  if (!row) throw new InputError("Deze koppeling is ingetrokken. Meld opnieuw aan.");
  return store;
}
export async function connection(db: D1Database, props: GrantProps) {
  await db.prepare("INSERT INTO mcp_connections (id,administration_ids,credential_digest,created_at) VALUES (?,?,?,?)")
    .bind(props.connectionId, JSON.stringify(props.administrationIds), props.credentialDigest, new Date().toISOString()).run();
}
export async function attemptPin(db: D1Database, ip: string, now = Date.now()) {
  const bucket = Math.floor(now / 300_000), expires = now + 600_000;
  await db.prepare("DELETE FROM mcp_login_attempts WHERE expires_at < ?").bind(now).run();
  // D1 serializes increments; simultaneous requests cannot all see the same allowance.
  for (const [id, limit] of [[`ip-${digest(ip)}-${bucket}`, 5], [`workspace-${bucket}`, 30]] as const) {
    const row = await db.prepare("INSERT INTO mcp_login_attempts (id,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET attempts = attempts + 1 RETURNING attempts")
      .bind(id, expires).first<{ attempts: number }>();
    if (!row || row.attempts > limit) throw new InputError("Te veel aanmeldpogingen. Probeer het over vijf minuten opnieuw.");
  }
}
async function validateDocuments(db: D1Database, administrationId: string, invoices: Invoice[]) {
  for (const id of new Set(invoices.flatMap(i => i.documentId ? [i.documentId] : []))) {
    const row = await db.prepare("SELECT id FROM administration_documents WHERE id = ? AND administration_id = ?").bind(id, administrationId).first();
    if (!row) throw new InputError("Een bronbestand ontbreekt of hoort bij een andere administratie.");
  }
}
export async function prepareBatch(db: D1Database, props: GrantProps, administrationId: string, idempotencyKey: string, invoices: Invoice[], now = new Date()) {
  const store = await checkGrant(db, props), admin = administration(store, props, administrationId);
  if (!/^[a-zA-Z0-9_-]{8,100}$/.test(idempotencyKey)) throw new InputError("Gebruik een unieke verwerkingssleutel van 8 tot 100 tekens.");
  const fingerprint = digest(JSON.stringify({ administrationId, invoices }));
  const previous = await db.prepare("SELECT data, digest FROM mcp_invoice_batches WHERE owner = ? AND idempotency_key = ?").bind(props.connectionId, idempotencyKey).first<{ data: string; digest: string }>();
  if (previous) {
    if (previous.digest !== fingerprint) throw new InputError("Deze verwerkingssleutel is al voor andere factuurgegevens gebruikt.");
    return JSON.parse(previous.data) as Batch;
  }
  validateInvoices(admin, invoices); await validateDocuments(db, administrationId, invoices);
  const batch: Batch = { id: randomUUID(), administrationId, owner: props.connectionId, digest: fingerprint,
    invoices, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + 86400_000).toISOString(), status: "draft" };
  await db.prepare("INSERT OR IGNORE INTO mcp_invoice_batches (id,owner,idempotency_key,digest,data) VALUES (?,?,?,?,?)")
    .bind(batch.id, props.connectionId, idempotencyKey, fingerprint, JSON.stringify(batch)).run();
  const saved = await db.prepare("SELECT data,digest FROM mcp_invoice_batches WHERE owner = ? AND idempotency_key = ?").bind(props.connectionId, idempotencyKey).first<{ data: string; digest: string }>();
  if (!saved || saved.digest !== fingerprint) throw new InputError("De verwerkingssleutel is gelijktijdig voor andere gegevens gebruikt.");
  return JSON.parse(saved.data) as Batch;
}
export async function readBatch(db: D1Database, id: string) {
  const row = await db.prepare("SELECT data FROM mcp_invoice_batches WHERE id = ?").bind(id).first<{ data: string }>();
  if (!row) throw new InputError("Concept niet gevonden.");
  return JSON.parse(row.data) as Batch;
}
export async function batchGrant(db: D1Database, batch: Batch) {
  const row = await db.prepare("SELECT administration_ids,credential_digest FROM mcp_connections WHERE id = ? AND revoked = 0").bind(batch.owner).first<{ administration_ids: string; credential_digest: string }>();
  if (!row) throw new InputError("De koppeling voor dit concept is ingetrokken.");
  return { connectionId: batch.owner, administrationIds: JSON.parse(row.administration_ids), credentialDigest: row.credential_digest } as GrantProps;
}

// Only called by the human review form, never exposed as an MCP tool.
export async function commitBatch(db: D1Database, id: string, expectedDigest: string, expectedRevision: string, now = new Date()) {
  const batch = await readBatch(db, id), props = await batchGrant(db, batch), store = await checkGrant(db, props);
  if (batch.digest !== expectedDigest) throw new InputError("De conceptinhoud is gewijzigd. Controleer opnieuw.");
  if (digest(JSON.stringify({ administrationId: batch.administrationId, invoices: batch.invoices })) !== batch.digest) throw new InputError("De conceptinhoud is niet volledig. Maak een nieuw voorstel.");
  if (batch.status === "booked") return batch; // Lost-response retry never creates a second invoice.
  if (batch.expiresAt <= now.toISOString()) throw new InputError("Dit concept is verlopen. Maak een nieuw voorstel.");
  const oldRevision = store.revision ?? store.updatedAt;
  if (oldRevision !== expectedRevision) throw new InputError("De administratie is intussen gewijzigd. Open het controleoverzicht opnieuw.");
  const admin = administration(store, props, batch.administrationId);
  await validateDocuments(db, admin.id, batch.invoices);
  const entries = invoiceEntries(admin, batch), revision = randomUUID();
  const nextStore = { ...store, revision, updatedAt: now.toISOString(), administrations: store.administrations.map(a => a.id === admin.id ? { ...a, entries: [...entries, ...a.entries] } : a) };
  const done: Batch = { ...batch, status: "booked", bookedRevision: revision };
  const token = "COALESCE(json_extract(data, '$.revision'),json_extract(data, '$.updatedAt'))";
  const permitted = "EXISTS (SELECT 1 FROM mcp_connections WHERE id = ? AND revoked = 0) AND EXISTS (SELECT 1 FROM mcp_invoice_batches WHERE id = ? AND status = 'draft')";
  const fresh = "EXISTS (SELECT 1 FROM workspace_store WHERE id = 'main' AND json_extract(data,'$.revision') = ?)";
  // Same revision/history contract as workspace-store.ts; guard all mutations in one D1 transaction.
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS workspace_history (revision TEXT PRIMARY KEY, administrations TEXT NOT NULL, saved_at TEXT NOT NULL)"),
    db.prepare(`INSERT OR IGNORE INTO workspace_history (revision,administrations,saved_at) SELECT ${token},json_extract(data,'$.administrations'),updated_at FROM workspace_store WHERE id = 'main' AND ${token} = ? AND ${permitted}`).bind(oldRevision, props.connectionId, id),
    db.prepare(`UPDATE workspace_store SET data = ?,updated_at = ? WHERE id = 'main' AND ${token} = ? AND ${permitted}`).bind(JSON.stringify(nextStore), nextStore.updatedAt, oldRevision, props.connectionId, id),
    db.prepare(`UPDATE mcp_invoice_batches SET data = ?,status = 'booked' WHERE id = ? AND ${fresh}`).bind(JSON.stringify(done), id, revision),
    db.prepare(`INSERT INTO mcp_audit (id,connection_id,administration_id,action,batch_id,revision,created_at) SELECT ?,?,?,'book_sales_invoices',?,?,? WHERE ${fresh}`).bind(randomUUID(), props.connectionId, admin.id, id, revision, nextStore.updatedAt, revision),
    db.prepare("DELETE FROM workspace_history WHERE revision NOT IN (SELECT revision FROM workspace_history ORDER BY saved_at DESC,rowid DESC LIMIT 200)"),
  ]);
  const saved = await readBatch(db, id);
  if (saved.status !== "booked") throw new InputError("De administratie of koppeling is intussen gewijzigd. Controleer opnieuw.");
  return saved;
}
export async function revokeConnection(db: D1Database, id: string) {
  await db.prepare("UPDATE mcp_connections SET revoked = 1 WHERE id = ?").bind(id).run();
}
export const makeProps = (store: Workspace, ids: string[]): GrantProps => ({ connectionId: randomUUID(), administrationIds: ids, credentialDigest: credentialDigest(store) });
