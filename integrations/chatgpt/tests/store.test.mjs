import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { administration, credentialDigest, digest, totals, validPin, validateInvoices, validDate } from '../src/model.ts';
import { ensureSchema, checkGrant, connection, prepareBatch, commitBatch, readBatch, readStore, makeProps, revokeConnection, attemptPin } from '../src/store.ts';

export function database() {
  const sql = new DatabaseSync(':memory:');
  const prepare = (query, values = []) => ({ query, values, bind: (...v) => prepare(query, v),
    first: async () => sql.prepare(query).get(...values) ?? null,
    all: async () => ({ results: sql.prepare(query).all(...values) }),
    run: async () => ({ meta: { changes: Number(sql.prepare(query).run(...values).changes) } }),
  });
  return { sql, prepare, batch: async statements => {
    sql.exec('BEGIN');
    try { const results = statements.map(s => ({ meta: { changes: Number(sql.prepare(s.query).run(...s.values).changes) } })); sql.exec('COMMIT'); return results; }
    catch (error) { sql.exec('ROLLBACK'); throw error; }
  } };
}
const now = new Date('2026-11-29T00:00:00Z');
const base = () => ({ profile: { pinHash: digest('518624'), createdAt: '2026-07-01' }, revision: 'before', updatedAt: now.toISOString(),
  administrations: [{ id: 'client', name: 'Fictieve onderneming', fiscalYear: 2026, vatDeduction: { enabled: false },
    entries: [], contacts: [{ id: 'customer', name: 'Fictieve debiteur', type: 'customer' }], salaries: [{ sensitive: 'preserve-dont-expose' }], issuedSalesInvoices: [{ id: 'immutable', snapshot: 'keep' }] },
  { id: 'other', name: 'Andere administratie', fiscalYear: 2026, entries: [{ id: 'elsewhere', amount: 12 }], contacts: [] }], preservedNewField: { a: 1 } });
const invoice = (number = '2026-0001') => ({ invoiceNumber: number, date: '2026-10-01', contactId: 'customer', description: 'Schoonmaak', category: 'Omzet diensten', amountExVat: 100, vatRate: 21, vatAmount: 21, amountInclVat: 121 });
async function fixture() {
  const db = database(), store = base(); await ensureSchema(db);
  db.sql.exec('CREATE TABLE workspace_store (id TEXT PRIMARY KEY,data TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE TABLE administration_documents (id TEXT PRIMARY KEY,administration_id TEXT NOT NULL)');
  await db.prepare('INSERT INTO workspace_store VALUES (?,?,?)').bind('main', JSON.stringify(store), store.updatedAt).run();
  const props = makeProps(store, ['client']); await connection(db, props); return { db, store, props };
}
test('PIN, connection scope, removed administrations and PIN rotation all fail closed', async () => {
  const {db,store,props} = await fixture();
  assert.equal(validPin(store, '518624'), true); assert.equal(validPin(store, '0000'), false); assert.equal(validPin(store, null), false);
  assert.throws(() => administration(store,props,'other'), /Geen toegang/);
  await assert.rejects(() => checkGrant(db, {...props,administrationIds:['client','other']}), /ingetrokken/);
  store.profile.pinHash = digest('829162'); await db.prepare("UPDATE workspace_store SET data = ?").bind(JSON.stringify(store)).run();
  await assert.rejects(() => checkGrant(db,props), /verlopen/);
  assert.notEqual(credentialDigest(store),props.credentialDigest);
});
test('strict dates, cents, duplicates, contacts, credit signs and tax arithmetic', () => {
  const admin = base().administrations[0];
  assert.equal(validDate('2026-02-30'),false); assert.equal(validDate('2024-02-29'),true);
  validateInvoices(admin,[invoice()]);
  for (const changes of [{date:'2025-10-01'}, {date:'2026-02-30'}, {amountExVat:100.001}, {vatAmount:22,amountInclVat:122}, {amountInclVat:120}, {contactId:'other'}, {category:'Leningen'}, {amountExVat:0,vatAmount:0,amountInclVat:0}, {vatRate:0}, {vatAmount:-21,amountInclVat:79}]) assert.throws(() => validateInvoices(admin,[{...invoice(),...changes}]));
  assert.throws(() => validateInvoices(admin,[invoice(),invoice(' 2026-0001 ')]), /dubbel/);
  admin.entries.push({type:'income',invoiceNumber:'2026-0001'}); assert.throws(() => validateInvoices(admin,[invoice()]), /bestaat/); admin.entries=[];
  validateInvoices(admin,[{...invoice(),amountExVat:-100,vatAmount:-21,amountInclVat:-121}]);
  assert.deepEqual(totals([invoice(),{...invoice('credit'),amountExVat:-10,vatAmount:-2.1,amountInclVat:-12.1}]),{amountExVat:90,vatAmount:18.9,amountInclVat:108.9});
});
test('staging does not book, concurrent retries deduplicate and different contents cannot reuse a key', async () => {
  const {db,store,props} = await fixture();
  const batches=await Promise.all([prepareBatch(db,props,'client','request-0001',[invoice()],now),prepareBatch(db,props,'client','request-0001',[invoice()],now)]);
  assert.equal(batches[0].id,batches[1].id); assert.deepEqual(await readStore(db),store);
  await assert.rejects(() => prepareBatch(db,props,'client','request-0001',[invoice('different')],now),/andere/);
  await assert.rejects(() => prepareBatch(db,props,'other','request-0002',[invoice()],now),/Geen toegang/);
});
test('document references must belong to the same administration, at preparation and commit', async () => {
  const {db,props} = await fixture();
  db.sql.exec("INSERT INTO administration_documents VALUES ('source','other')");
  await assert.rejects(() => prepareBatch(db,props,'client','request-0001',[{...invoice(),documentId:'source'}],now), /andere administratie/);
  db.sql.exec("UPDATE administration_documents SET administration_id = 'client'");
  const b=await prepareBatch(db,props,'client','request-0001',[{...invoice(),documentId:'source'}],now);
  db.sql.exec("DELETE FROM administration_documents");
  await assert.rejects(() => commitBatch(db,b.id,b.digest,'before',now),/bronbestand/);
});
test('approval books exactly once, preserves unrelated data and keeps history plus audit atomically', async () => {
  const {db,store,props}=await fixture(), b=await prepareBatch(db,props,'client','request-0001',[invoice()],now);
  const results=await Promise.all([commitBatch(db,b.id,b.digest,'before',now),commitBatch(db,b.id,b.digest,'before',now)]);
  assert.equal(results.every(r=>r.status==='booked'),true);
  const saved=await readStore(db); assert.equal(saved.administrations[0].entries.length,1);
  assert.equal(saved.administrations[0].entries[0].invoiceVatAmount,21); assert.equal(saved.administrations[0].entries[0].status,'open');
  assert.deepEqual(saved.administrations[1],store.administrations[1]);
  assert.deepEqual(saved.administrations[0].salaries,store.administrations[0].salaries);
  assert.deepEqual(saved.administrations[0].issuedSalesInvoices,store.administrations[0].issuedSalesInvoices);
  assert.deepEqual(saved.preservedNewField,store.preservedNewField);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM mcp_audit').get().n,1);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM workspace_history').get().n,1);
  assert.deepEqual(JSON.parse(db.sql.prepare('SELECT administrations FROM workspace_history').get().administrations),store.administrations);
  const retry=await prepareBatch(db,props,'client','request-0001',[invoice()],now); assert.equal(retry.status,'booked');
});
test('stale review, expired batch, changed fingerprint and revocation cannot book',async()=>{
  for(const mode of ['stale','expired','digest','revoked','tampered']) {
    const {db,store,props}=await fixture(),b=await prepareBatch(db,props,'client','request-0001',[invoice()],now);
    if(mode==='revoked')await revokeConnection(db,props.connectionId);
    if(mode==='tampered'){const mutated={...b,invoices:[{...invoice(),amountExVat:200,vatAmount:42,amountInclVat:242}]};await db.prepare('UPDATE mcp_invoice_batches SET data = ?').bind(JSON.stringify(mutated)).run();}
    await assert.rejects(()=>commitBatch(db,b.id,mode==='digest'?'wrong':b.digest,mode==='stale'?'old':'before',mode==='expired'?new Date('2026-12-02'):now));
    assert.deepEqual(await readStore(db),store);
  }
});
test('audit or workspace failure rolls back all financial changes and allows safe retry',async()=>{
  const {db,store,props}=await fixture(),b=await prepareBatch(db,props,'client','request-0001',[invoice()],now);
  db.sql.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON mcp_audit BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");
  await assert.rejects(()=>commitBatch(db,b.id,b.digest,'before',now),/audit unavailable/);
  assert.deepEqual(await readStore(db),store); assert.equal((await readBatch(db,b.id)).status,'draft');
  assert.equal(db.sql.prepare("SELECT count(*) n FROM sqlite_master WHERE name = 'workspace_history'").get().n,0);
  db.sql.exec('DROP TRIGGER fail_audit'); await commitBatch(db,b.id,b.digest,'before',now);
  assert.equal((await readBatch(db,b.id)).status,'booked');
});
test('database rate limit serializes guesses, limits distributed guesses and expires',async()=>{
  const db=database();await ensureSchema(db);
  const results=await Promise.allSettled(Array.from({length:8},()=>attemptPin(db,'ip',now.getTime())));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,5);
  for(let i=0;i<25;i++)await attemptPin(db,'other-'+i,now.getTime());
  await assert.rejects(()=>attemptPin(db,'distributed',now.getTime()),/Te veel/);
  await attemptPin(db,'ip',now.getTime()+300_000);
});
