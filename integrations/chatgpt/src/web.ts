import { createHmac, randomBytes } from "node:crypto";
import { AuthorizationError, CimdFetchError, type AuthRequest, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { credentialDigest, digest, equal, InputError, READ, DRAFT, scopes, totals, validPin, type Workspace } from "./model.ts";
import { attemptPin, batchGrant, checkGrant, commitBatch, connection, makeProps, readBatch, readStore, revokeConnection } from "./store.ts";

export type Env = {
  DB: D1Database; OAUTH_KV: KVNamespace; OAUTH_PROVIDER: OAuthHelpers;
  MCP_ENABLED: string; MCP_ORIGIN: string; CHATGPT_REDIRECT_URIS: string;
};
export const escapeHtml = (v: unknown) => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nonce = () => randomBytes(32).toString("base64url");
const sessionName = "__Host-bb-session", csrfName = "__Host-bb-csrf";
const cookie = (request: Request, name: string) => request.headers.get("Cookie")?.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="))?.slice(name.length + 1) ?? "";
const setCookie = (headers: Headers, name: string, value: string, seconds: number) => headers.append("Set-Cookie", `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`);
const money = (v: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(v);
export function page(body: string, headers = new Headers(), status = 200, oauthReturn = false) {
  headers.set("Content-Type", "text/html; charset=utf-8"); headers.set("Cache-Control", "no-store");
  // Only consent pages may follow their form response back to ChatGPT. The exact
  // callback remains checked by allowedRedirect; no external form target is supplied by a user.
  headers.set("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${oauthReturn ? ' https://chatgpt.com' : ''}; frame-ancestors 'none'; base-uri 'none'`);
  // Form navigation under no-referrer sends Origin: null, breaking same-origin CSRF checks.
  // same-origin preserves the form's Origin and suppresses referrers to external sites.
  headers.set("X-Frame-Options", "DENY"); headers.set("Referrer-Policy", "same-origin"); headers.set("X-Content-Type-Options", "nosniff");
  return new Response(`<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BoekBalans · ChatGPT</title><style>body{font:16px system-ui;background:#f5f7f7;color:#183638;margin:0;padding:32px}main{max-width:1050px;margin:auto;background:white;padding:32px;border-radius:16px}h1{font-size:28px}label{display:block;margin:16px 0}input,button{font:inherit;padding:10px}input[type=checkbox]{margin-right:8px}button{background:#1a5658;color:white;border:0;border-radius:6px;margin-right:12px;cursor:pointer}td,th{text-align:left;padding:12px;border-bottom:1px solid #ddd}table{border-collapse:collapse;width:100%}.scroll{overflow:auto}.notice{background:#f4edda;padding:16px}small{color:#536667}a{color:#1a5658}</style><main><small>BOEKBALANS · CHATGPT-KOPPELING</small>${body}</main></html>`, { status, headers });
}
export function allowedRedirect(env: Env, value: string) {
  try {
    const parsed = new URL(value);
    return parsed.origin === "https://chatgpt.com" && !parsed.username && !parsed.password && !parsed.hash && !parsed.search
      && Array.isArray(JSON.parse(env.CHATGPT_REDIRECT_URIS)) && JSON.parse(env.CHATGPT_REDIRECT_URIS).includes(value);
  } catch { return false; }
}
export function sameOrigin(request: Request, env: Env) {
  if (request.headers.get("Origin") !== env.MCP_ORIGIN) throw new InputError("Open dit scherm opnieuw vanuit BoekBalans.");
}
async function formBody(request: Request) {
  const reader = request.body?.getReader(); let total = 0; const chunks: Uint8Array[] = [];
  if (reader) while (true) { const { value, done } = await reader.read(); if (done) break; total += value.length; if (total > 20_000) { await reader.cancel(); throw new InputError("Het formulier is te groot."); } chunks.push(value); }
  return new Request(request.url, { method: "POST", headers: request.headers, body: Buffer.concat(chunks) }).formData();
}
async function session(request: Request, env: Env, store: Workspace) {
  const value = cookie(request, sessionName);
  if (!/^[\w-]{43}$/.test(value)) return null;
  const stored = await env.OAUTH_KV.get<{ credential: string; expires: number }>(`bb-session:${digest(value)}`, "json");
  return stored && stored.expires > Date.now() && equal(stored.credential, credentialDigest(store)) ? value : null;
}
async function signIn(request: Request, env: Env, store: Workspace, pin: unknown, headers: Headers) {
  await attemptPin(env.DB, request.headers.get("CF-Connecting-IP") ?? "unknown");
  if (!validPin(store, pin)) throw new InputError("Pincode klopt niet. Open de aanmelding opnieuw.");
  const value = nonce();
  await env.OAUTH_KV.put(`bb-session:${digest(value)}`, JSON.stringify({ credential: credentialDigest(store), expires: Date.now() + 900_000 }), { expirationTtl: 900 });
  setCookie(headers, sessionName, value, 900); return value;
}
const csrf = (session: string, action: string) => createHmac("sha256", session).update(action).digest("hex");
function checkCsrf(form: FormData, sess: string, action: string) {
  if (!equal(String(form.get("csrf") ?? ""), csrf(sess, action))) throw new InputError("Het formulier is verlopen. Open het opnieuw.");
}
function nextPath(value: string) {
  return value === "/manage" || /^\/review\?id=[a-f0-9-]{36}$/.test(value) ? value : "/manage";
}
async function consentPage(env: Env, auth: AuthRequest, store: Workspace, loggedIn: boolean, headers = new Headers()) {
  if (!allowedRedirect(env, auth.redirectUri) || auth.codeChallengeMethod !== "S256" || !auth.codeChallenge) throw new InputError("Deze aanmeldroute is niet vrijgegeven of mist PKCE-beveiliging.");
  const details = await env.OAUTH_PROVIDER.describeConsent(auth), consent = await env.OAUTH_PROVIDER.beginConsent(auth);
  consent.headers.forEach((value, name) => { if (name.toLowerCase() === "set-cookie") headers.append(name, value); else headers.set(name, value); });
  const fields = loggedIn
    ? `<h2>Welke administraties mogen worden benaderd?</h2>${store.administrations.map(a => `<label><input type="checkbox" name="administrationId" value="${escapeHtml(a.id)}">${escapeHtml(a.name)} · ${a.fiscalYear}</label>`).join("")}<p>Lezen omvat boekingen, debiteuren en documentnamen van de gekozen administraties.</p><input type="hidden" name="scope" value="${READ}"><label><input type="checkbox" name="scope" value="${DRAFT}" checked>Conceptverkoopfacturen klaarzetten. Boeken kan uitsluitend na jouw controle op een apart scherm.</label>${auth.scope.includes("offline_access") ? '<input type="hidden" name="scope" value="offline_access"><p>De verbinding mag actief blijven tot je haar intrekt of zij verloopt.</p>' : ""}<button name="decision" value="approve">Koppeling toestaan</button>`
    : '<label>Pincode van je BoekBalans-werkruimte <input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required minlength="4" maxlength="12"></label><button name="decision" value="login">Verder</button>';
  return page(`<h1>BoekBalans verbinden</h1><p>Aanvrager: <strong>${escapeHtml(details.clientName)}</strong>. De naam van een geregistreerde app is geen bewijs van identiteit.</p><p>Je geeft toegang aan de toepassing op <strong>${escapeHtml(details.redirectHost)}</strong>.</p><form method="post" action="/authorize"><input type="hidden" name="handle" value="${escapeHtml(consent.handle)}">${fields}<button name="decision" value="deny" formnovalidate>Annuleren</button></form>`, headers, 200, true);
}
async function authorize(request: Request, env: Env) {
  const store = await readStore(env.DB), sess = await session(request, env, store);
  if (request.method === "GET") return consentPage(env, await env.OAUTH_PROVIDER.parseAuthRequest(request), store, Boolean(sess));
  if (request.method !== "POST") return new Response(null, { status: 405 });
  sameOrigin(request, env); const form = await formBody(request), handle = String(form.get("handle") ?? "");
  if (form.get("decision") === "deny") { const denied = await env.OAUTH_PROVIDER.denyConsent(request, handle); return new Response(null, { status: 303, headers: denied.headers }); }
  if (!sess) {
    const headers = new Headers(); await signIn(request, env, store, form.get("pin"), headers);
    const approved = await env.OAUTH_PROVIDER.approveConsent(request, handle);
    return consentPage(env, approved.request, store, true, headers);
  }
  const ids = [...new Set(form.getAll("administrationId").map(String))];
  if (!ids.length || ids.some(id => !store.administrations.some(a => a.id === id))) throw new InputError("Kies minstens één geldige administratie.");
  const selected = [...new Set(form.getAll("scope").map(String))];
  if (!selected.includes(READ) || selected.some(s => !scopes.includes(s))) throw new InputError("De gekozen rechten zijn niet geldig.");
  const approved = await env.OAUTH_PROVIDER.approveConsent(request, handle, { scope: selected });
  if (!allowedRedirect(env, approved.request.redirectUri)) throw new InputError("Deze terugkeerroute is niet vrijgegeven.");
  const props = makeProps(store, ids); await connection(env.DB, props);
  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({ request: approved.request, userId: "boekbalans-owner", scope: selected, props, metadata: { connectionId: props.connectionId, administrationCount: ids.length } });
  approved.headers.set("Location", redirectTo); approved.headers.set("Cache-Control", "no-store");
  return new Response(null, { status: 303, headers: approved.headers });
}
async function login(request: Request, env: Env) {
  if (request.method === "GET") {
    const token = nonce(), headers = new Headers(); setCookie(headers, csrfName, token, 600);
    return page(`<h1>Werkruimte ontgrendelen</h1><form method="post"><input type="hidden" name="csrf" value="${token}"><input type="hidden" name="next" value="${escapeHtml(nextPath(new URL(request.url).searchParams.get("next") ?? ""))}"><label>Pincode <input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required minlength="4" maxlength="12"></label><button>Ontgrendel</button></form>`, headers);
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  sameOrigin(request, env); const form = await formBody(request), token = cookie(request, csrfName);
  if (!token || !equal(token, String(form.get("csrf") ?? ""))) throw new InputError("Open het aanmeldscherm opnieuw.");
  const headers = new Headers(); await signIn(request, env, await readStore(env.DB), form.get("pin"), headers);
  headers.set("Location", nextPath(String(form.get("next") ?? ""))); setCookie(headers, csrfName, "", 0);
  return new Response(null, { status: 303, headers });
}
async function review(request: Request, env: Env, sess: string) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const batch = await readBatch(env.DB, id), props = await batchGrant(env.DB, batch), store = await checkGrant(env.DB, props);
  // OAuth disconnection can also revoke a grant outside our own management screen.
  let cursor: string | undefined, active = false;
  do {
    const grants = await env.OAUTH_PROVIDER.listUserGrants("boekbalans-owner", { limit: 100, cursor });
    active = grants.items.some(g => g.metadata?.connectionId === batch.owner && g.scope.includes(DRAFT));
    cursor = grants.cursor;
  } while (!active && cursor);
  if (!active) throw new InputError("De toestemming voor dit concept is verlopen of ingetrokken. Maak een nieuw voorstel.");
  const admin = store.administrations.find(a => a.id === batch.administrationId)!;
  if (request.method === "POST") {
    sameOrigin(request, env); const form = await formBody(request); checkCsrf(form, sess, `review:${id}:${batch.digest}`);
    if (form.get("confirmed") !== "yes") throw new InputError("Bevestig eerst de controle van de originele facturen en btw-behandeling.");
    await commitBatch(env.DB, id, String(form.get("digest")), String(form.get("revision")));
    return page(`<h1>Facturen opgeslagen</h1><p>${batch.invoices.length} verkoopfacturen zijn als openstaand geboekt bij <strong>${escapeHtml(admin.name)}</strong>. De server heeft de opslag bevestigd.</p><p>Ververs een al geopende BoekBalans-sessie voordat je daar verder werkt. Bij een melding over eigen niet-opgeslagen invoer: bewaar die eerst.</p><p><a href="/manage">Koppelingen beheren</a></p>`);
  }
  if (request.method !== "GET") return new Response(null, { status: 405 });
  if (batch.status === "booked") return page("<h1>Al verwerkt</h1><p>Dit voorstel is al opgeslagen. Er zijn geen nieuwe boekingen gemaakt.</p>");
  const sum = totals(batch.invoices), missing = batch.invoices.filter(i => !i.documentId).length;
  return page(`<h1>Controleer de verkoopfacturen</h1><p><strong>${escapeHtml(admin.name)}</strong> · boekjaar ${admin.fiscalYear} · ${batch.invoices.length} facturen</p><p class="notice">${missing ? `${missing} factuur/facturen hebben nog geen gekoppeld origineel. Bewaar deze via Documenten in BoekBalans; deze koppeling uploadt zelf geen bestanden.<br>` : ""}Deze versie ondersteunt bestaande gewone Nederlandse verkoopfacturen met één btw-tarief. Beoordeel 0%, creditnota's en de fiscale behandeling zelf. Alle facturen worden openstaand geboekt.</p><div class="scroll"><table><tr><th>Factuur / datum</th><th>Debiteur</th><th>Omschrijving</th><th>Excl.</th><th>Btw</th><th>Totaal</th><th>Bron gekoppeld</th></tr>${batch.invoices.map(i => `<tr><td>${escapeHtml(i.invoiceNumber)}<br>${escapeHtml(i.date)}</td><td>${escapeHtml(admin.contacts.find(c => c.id === i.contactId)?.name ?? "ONBEKENDE DEBITEUR")}</td><td>${escapeHtml(i.description)}</td><td>${money(i.amountExVat)}</td><td>${money(i.vatAmount)} (${i.vatRate}%)</td><td>${money(i.amountInclVat)}</td><td>${i.documentId ? "Ja" : "Nee"}</td></tr>`).join("")}</table></div><p><strong>Totaal: ${money(sum.amountExVat)} exclusief · ${money(sum.vatAmount)} btw · ${money(sum.amountInclVat)} inclusief</strong></p><form method="post"><input type="hidden" name="csrf" value="${csrf(sess, `review:${id}:${batch.digest}`)}"><input type="hidden" name="digest" value="${batch.digest}"><input type="hidden" name="revision" value="${escapeHtml(store.revision ?? store.updatedAt)}"><label><input type="checkbox" name="confirmed" value="yes" required>Ik heb de originele facturen, debiteuren, bedragen en Nederlandse btw-behandeling gecontroleerd en wil deze facturen boeken.</label><button>Facturen definitief inboeken</button></form>`);
}
async function manage(request: Request, env: Env, sess: string) {
  if (request.method === "POST") {
    sameOrigin(request, env); const form = await formBody(request); checkCsrf(form, sess, "manage");
    const grantId = String(form.get("grantId") ?? ""), connectionId = String(form.get("connectionId") ?? "");
    const grants = await env.OAUTH_PROVIDER.listUserGrants("boekbalans-owner", { limit: 100 });
    const grant = grants.items.find(g => g.id === grantId && g.metadata?.connectionId === connectionId);
    if (!grant) throw new InputError("Koppeling niet gevonden. Ververs het overzicht.");
    await revokeConnection(env.DB, connectionId); await env.OAUTH_PROVIDER.revokeGrant(grantId, "boekbalans-owner");
  } else if (request.method !== "GET") return new Response(null, { status: 405 });
  const grants = await env.OAUTH_PROVIDER.listUserGrants("boekbalans-owner", { limit: 100 });
  return page(`<h1>ChatGPT-koppelingen</h1><p>Intrekken blokkeert ook het boeken van nog niet verwerkte concepten.</p>${grants.items.map(g => `<form method="post"><input type="hidden" name="csrf" value="${csrf(sess, "manage")}"><input type="hidden" name="grantId" value="${escapeHtml(g.id)}"><input type="hidden" name="connectionId" value="${escapeHtml(g.metadata?.connectionId ?? "")}"><p>${escapeHtml(g.clientId)} · ${escapeHtml(g.scope.join(", "))}</p><button>Koppeling intrekken</button></form>`).join("") || "<p>Geen actieve koppelingen.</p>"}${grants.cursor ? "<p>Er zijn meer koppelingen; trek eerst zichtbare oude koppelingen in om de volgende te beheren.</p>" : ""}`);
}
export async function browserHandler(request: Request, env: Env) {
  try {
    const url = new URL(request.url);
    if (url.pathname === "/authorize") return await authorize(request, env);
    if (url.pathname === "/login") return await login(request, env);
    if (["/review", "/manage"].includes(url.pathname)) {
      const store = await readStore(env.DB), sess = await session(request, env, store);
      if (!sess) return Response.redirect(`${env.MCP_ORIGIN}/login?next=${encodeURIComponent(nextPath(url.pathname + url.search))}`, 303);
      return url.pathname === "/review" ? await review(request, env, sess) : await manage(request, env, sess);
    }
    return page('<h1>BoekBalans met ChatGPT</h1><p>Verbind deze server als aangepaste MCP-server in ChatGPT. Je kiest zelf de toegankelijke administraties. Nieuwe facturen blijven concept tot je ze op het controlescherm goedkeurt.</p><p><a href="/manage">Koppelingen beheren</a></p>');
  } catch (error) {
    if (error instanceof InputError || error instanceof AuthorizationError || error instanceof CimdFetchError) return page(`<h1>Controle nodig</h1><p>${escapeHtml(error instanceof CimdFetchError ? "De aanvragende toepassing kon niet worden gecontroleerd." : error.message)}</p><p>Open het oorspronkelijke scherm opnieuw vanuit ChatGPT.</p>`, new Headers(), 400);
    return page("<h1>Tijdelijk niet beschikbaar</h1><p>De actie is niet bevestigd. Controleer de status voordat je opnieuw boekt.</p>", new Headers(), 503);
  }
}
