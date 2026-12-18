import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const origin='https://mcp.example.test', callback='https://chatgpt.com/connector_platform_oauth_redirect';
const READ='boekbalans:read', DRAFT='boekbalans:drafts';
test('real Worker: OAuth consent, scoped MCP, human review, persisted booking, revocation', {timeout:90000}, async t=>{
  const built=await build({entryPoints:['src/index.ts'],bundle:true,write:false,format:'esm',platform:'node',target:'es2022',external:['cloudflare:workers','node:*']});
  const mf=new Miniflare(convertV4MiniflareOptions({ name:'test',modules:true,script:built.outputFiles[0].text, compatibilityDate:'2026-11-28',compatibilityFlags:['nodejs_compat','global_fetch_strictly_public'],
    d1Databases:['DB'],kvNamespaces:['OAUTH_KV'],bindings:{MCP_ENABLED:'true',MCP_ORIGIN:origin,CHATGPT_REDIRECT_URIS:JSON.stringify([callback])} }));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  await db.exec("CREATE TABLE workspace_store (id TEXT PRIMARY KEY,data TEXT NOT NULL,updated_at TEXT NOT NULL)");
  await db.exec("CREATE TABLE administration_documents (id TEXT PRIMARY KEY,administration_id TEXT NOT NULL)");
  const store={profile:{pinHash:createHash('sha256').update('518624').digest('hex'),createdAt:'2026-07-01'},revision:'initial',updatedAt:'2026-11-29T00:00:00Z',administrations:[
    {id:'client',name:'Testbedrijf',fiscalYear:2026,entries:[],contacts:[{id:'customer',name:'Testdebiteur',type:'customer'}]},
    {id:'other',name:'Niet toegestaan',fiscalYear:2026,entries:[],contacts:[]} ]};
  await db.prepare("INSERT INTO workspace_store VALUES ('main',?,?)").bind(JSON.stringify(store),store.updatedAt).run();
  const cookies=new Map();
  let documentReferrerPolicy='strict-origin-when-cross-origin';
  const fetch=async(path,options={})=>{
    const headers=new Headers(options.headers);
    if(cookies.size)headers.set('Cookie',[...cookies].map(([k,v])=>k+'='+v).join('; '));
    // HTML form navigation follows Fetch §3.2: no-referrer produces Origin: null.
    // A raw fetch() with the Origin forced to our host hid this browser failure.
    if(options.method==='POST' && options.browser && !headers.has('Origin'))headers.set('Origin',documentReferrerPolicy==='no-referrer'?'null':origin);
    const r=await mf.dispatchFetch(origin+path,{...options,headers,redirect:'manual'});
    for(const c of r.headers.getSetCookie()){ const [kv]=c.split(';'); const pos=kv.indexOf('=');cookies.set(kv.slice(0,pos),kv.slice(pos+1)); }
    if(r.headers.get('Content-Type')?.includes('text/html'))documentReferrerPolicy=r.headers.get('Referrer-Policy')??'strict-origin-when-cross-origin';
    return r;
  };
  const form=(values)=>new URLSearchParams(values);
  const hidden=(html,name)=>{const match=html.match(new RegExp(`name="${name}" value="([^"]*)"`));assert.ok(match,`missing field ${name}`);return match[1].replace(/&#38;/g,'&');};
  const denied=await fetch('/mcp',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json, text/event-stream'},body:'{}'});
  assert.equal(denied.status,401);assert.match(denied.headers.get('WWW-Authenticate'),/resource_metadata/);
  const metadataPath=new URL(denied.headers.get('WWW-Authenticate').match(/resource_metadata="([^"]+)"/)[1]).pathname;
  const discovery=await fetch(metadataPath);assert.equal(discovery.status,200);assert.equal((await discovery.json()).resource,origin+'/mcp');
  const register=async(redirect)=>fetch('/oauth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_name:'Test ChatGPT',redirect_uris:[redirect],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'})});
  assert.equal((await register('https://attacker.example/callback')).status,400);
  const registration=await register(callback);assert.equal(registration.status,201);const client=await registration.json();
  const verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
  const params=form({client_id:client.client_id,redirect_uri:callback,response_type:'code',scope:`${READ} ${DRAFT} offline_access`,state:'test-state',code_challenge:challenge,code_challenge_method:'S256',resource:origin+'/mcp'});
  let response=await fetch('/authorize?'+params); assert.equal(response.status,200);let html=await response.text();
  assert.equal(response.headers.get('Referrer-Policy'),'same-origin');
  assert.match(html,/type="password"/); assert.doesNotMatch(html,/Niet toegestaan/); // no client names before signing in
  const loginHandle=hidden(html,'handle');
  for(const path of ['/authorize','/login','/review','/manage']) for(const value of ['null','https://attacker.example']) {
    const rejected=await fetch(path,{method:'POST',headers:{Origin:value},body:form({handle:loginHandle,decision:'login'})});
    assert.equal(rejected.status,403);assert.match(await rejected.text(),/Aanmelding opnieuw openen/);
    assert.equal(rejected.headers.get('Cache-Control'),'no-store');
  }
  response=await fetch('/authorize',{method:'POST',body:form({handle:loginHandle,decision:'login'})});assert.equal(response.status,400);
  assert.equal((await db.prepare('SELECT count(*) n FROM mcp_login_attempts').first()).n,0);
  assert.equal(documentReferrerPolicy,'same-origin');
  response=await fetch('/authorize',{method:'POST',browser:true,body:form({handle:hidden(html,'handle'),pin:'518624',decision:'login'})});
  assert.equal(response.status,200);html=await response.text();assert.match(html,/Welke administraties/);
  assert.equal(response.headers.get('Referrer-Policy'),'same-origin');
  assert.match(response.headers.get('Content-Security-Policy'),/form-action 'self' https:\/\/chatgpt\.com;/);
  response=await fetch('/authorize',{method:'POST',browser:true,body:form([['handle',hidden(html,'handle')],['decision','approve'],['administrationId','client'],['scope',READ],['scope',DRAFT],['scope','offline_access']])});
  assert.equal(response.status,303);const redirect=new URL(response.headers.get('Location'));assert.equal(redirect.origin,'https://chatgpt.com');assert.equal(redirect.searchParams.get('state'),'test-state');
  response=await fetch('/oauth/token',{method:'POST',body:form({grant_type:'authorization_code',client_id:client.client_id,redirect_uri:callback,code:redirect.searchParams.get('code'),code_verifier:verifier,resource:origin+'/mcp'})});
  assert.equal(response.status,200);const token=await response.json(); assert.ok(token.access_token);assert.ok(token.refresh_token);
  let sequence=0;
  const rpc=async(method,params={})=>fetch('/mcp',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json, text/event-stream',Authorization:'Bearer '+token.access_token},body:JSON.stringify({jsonrpc:'2.0',id:++sequence,method,params})});
  let result=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'Test',version:'1'}});assert.equal(result.status,200);
  result=await(await rpc('tools/list')).json();assert.equal(result.result.tools.length,6);assert.equal(result.result.tools.some(t=>/commit|book_invoice/.test(t.name)),false);
  result=await(await rpc('tools/call',{name:'list_administrations',arguments:{}})).json();
  assert.equal(result.result.structuredContent.administrations.length,1);assert.doesNotMatch(JSON.stringify(result),/pinHash|518624|Niet toegestaan/);
  result=await(await rpc('tools/call',{name:'list_bookings',arguments:{administrationId:'other'}})).json();assert.equal(result.result.isError,true);
  const invoice={invoiceNumber:'2026-0001',date:'2026-10-01',contactId:'customer',description:'<img src=x onerror=alert(1)>',category:'Omzet diensten',amountExVat:100,vatAmount:21,vatRate:21,amountInclVat:121};
  result=await(await rpc('tools/call',{name:'prepare_sales_invoice_batch',arguments:{administrationId:'client',idempotencyKey:'integration-0001',invoices:[invoice]}})).json();
  const batch=result.result.structuredContent; assert.equal(batch.status,'draft');assert.equal(batch.originalsLinked,0);assert.match(batch.reviewUrl,/\/review\?id=/);
  assert.equal(JSON.parse((await db.prepare("SELECT data FROM workspace_store").first()).data).administrations[0].entries.length,0);
  const review=new URL(batch.reviewUrl);response=await fetch(review.pathname+review.search);assert.equal(response.status,200);html=await response.text();assert.doesNotMatch(html,/<img src=x/);assert.match(html,/&#60;img/);
  assert.equal(response.headers.get('X-Frame-Options'),'DENY');assert.match(response.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
  assert.match(response.headers.get('Content-Security-Policy'),/form-action 'self';/);
  const approval={csrf:hidden(html,'csrf'),digest:hidden(html,'digest'),revision:hidden(html,'revision'),confirmed:'yes'};
  response=await fetch(review.pathname+review.search,{method:'POST',browser:true,body:form({...approval,csrf:'wrong'})});assert.equal(response.status,400);
  response=await fetch(review.pathname+review.search,{method:'POST',browser:true,body:form({...approval,confirmed:''})});assert.equal(response.status,400);
  response=await fetch(review.pathname+review.search,{method:'POST',browser:true,body:form(approval)});assert.equal(response.status,200);assert.match(await response.text(),/Facturen opgeslagen/);
  response=await fetch(review.pathname+review.search,{method:'POST',browser:true,body:form(approval)});assert.equal(response.status,200);
  const saved=JSON.parse((await db.prepare("SELECT data FROM workspace_store").first()).data);assert.equal(saved.administrations[0].entries.length,1);assert.deepEqual(saved.administrations[1],store.administrations[1]);
  result=await(await rpc('tools/call',{name:'get_invoice_batch',arguments:{batchId:batch.batchId}})).json();assert.equal(result.result.structuredContent.status,'booked');
  // Reauthorize with read access only: tool discovery does not grant write privileges.
  params.set('scope',READ);
  response=await fetch('/authorize?'+params);html=await response.text();assert.match(html,/Welke administraties/);
  response=await fetch('/authorize',{method:'POST',browser:true,body:form([['handle',hidden(html,'handle')],['decision','approve'],['administrationId','client'],['scope',READ]])});
  assert.equal(response.status,303);const readCode=new URL(response.headers.get('Location')).searchParams.get('code');
  response=await fetch('/oauth/token',{method:'POST',body:form({grant_type:'authorization_code',client_id:client.client_id,redirect_uri:callback,code:readCode,code_verifier:verifier,resource:origin+'/mcp'})});
  assert.equal(response.status,200);token.access_token=(await response.json()).access_token;
  result=await(await rpc('tools/call',{name:'prepare_sales_invoice_batch',arguments:{administrationId:'client',idempotencyKey:'read-only-0001',invoices:[{...invoice,invoiceNumber:'2026-0002'}]}})).json();
  assert.equal(result.result.isError,true);assert.match(result.result._meta['mcp/www_authenticate'][0],/insufficient_scope/);
  assert.equal((await db.prepare('SELECT count(*) n FROM mcp_invoice_batches').first()).n,1);
  assert.equal((await fetch(review.pathname+review.search)).status,400); // original grant was revoked by reauthorization
  response=await fetch('/manage');html=await response.text();
  response=await fetch('/manage',{method:'POST',browser:true,body:form({csrf:hidden(html,'csrf'),grantId:hidden(html,'grantId'),connectionId:hidden(html,'connectionId')})});assert.equal(response.status,200);
  assert.equal((await rpc('tools/list')).status,401);
});

test('unconfigured or disabled Worker does not expose OAuth or touch workspace storage', {timeout:30000}, async t=>{
  const built=await build({entryPoints:['src/index.ts'],bundle:true,write:false,format:'esm',platform:'node',target:'es2022',external:['cloudflare:workers','node:*']});
  const mf=new Miniflare(convertV4MiniflareOptions({name:'disabled',modules:true,script:built.outputFiles[0].text,compatibilityDate:'2026-11-28',compatibilityFlags:['nodejs_compat','global_fetch_strictly_public'],bindings:{MCP_ENABLED:'false',MCP_ORIGIN:'',CHATGPT_REDIRECT_URIS:'[]'}}));
  t.after(()=>mf.dispose());
  for(const path of ['/mcp','/authorize','/manage','/.well-known/oauth-authorization-server']) {
    const r=await mf.dispatchFetch(origin+path);assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/pinHash|Testbedrijf|authorization_endpoint/);
  }
});
