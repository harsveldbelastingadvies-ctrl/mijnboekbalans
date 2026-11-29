import { readFile, writeFile, unlink } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const marker='harsveldbelastingadvies-ctrl/mijnboekbalans:chatgpt';
const namespaceTitle='boekbalans-chatgpt-oauth';
const generated='wrangler.deploy.generated.json';
const callback='https://chatgpt.com/connector_platform_oauth_redirect';
export function parseConfig(text) { return JSON.parse(text.replace(/^\s*\/\/.*$/gm,'')); }

export async function publish({env=process.env,request=fetch,read=readFile,write=writeFile,remove=unlink,run=spawnSync,log=console.log}={}) {
  const account=env.CLOUDFLARE_ACCOUNT_ID, token=env.CLOUDFLARE_API_TOKEN;
  if(!account || !token)throw new Error('De bestaande Cloudflare-publicatiegegevens ontbreken in GitHub Actions.');
  const config=parseConfig(await read('wrangler.jsonc','utf8'));
  if(config.name!=='boekbalans-chatgpt' || config.d1_databases?.length!==1 || config.d1_databases[0].binding!=='DB')throw new Error('Onverwachte Worker- of databaseconfiguratie; publicatie gestopt.');
  const base=`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}`;
  async function api(path,options={},allowMissing=false) {
    const response=await request(base+path,{...options,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},redirect:'error'});
    if(allowMissing && response.status===404)return null;
    const data=await response.json();
    if(!response.ok || data.success===false)throw new Error(`Cloudflare weigert ${options.method??'GET'} ${path} (HTTP ${response.status}). Controleer de bestaande publicatierechten.`);
    return data;
  }
  // Requires D1 Read on the deployment token for the metadata preflight.
  // Read metadata only. Never create/replace a bookkeeping database or query client records.
  const database=(await api(`/d1/database/${encodeURIComponent(config.d1_databases[0].database_id)}`)).result;
  if(database.uuid!==config.d1_databases[0].database_id || database.name!==config.d1_databases[0].database_name)throw new Error('De bestaande BoekBalans-database kon niet worden bevestigd.');
  const settings=(await api(`/workers/scripts/${config.name}/settings`,{},true))?.result;
  if(settings && !settings.bindings?.some(b=>b.name==='MCP_MANAGED_BY' && b.text===marker))throw new Error('Er bestaat al een andere Worker met deze naam. Die wordt niet overschreven.');
  const {subdomain}=(await api('/workers/subdomain')).result;
  if(typeof subdomain!=='string' || !/^[a-z0-9-]+$/.test(subdomain))throw new Error('Geen geldige bestaande workers.dev-subdomain gevonden.');
  const origin=`https://${config.name}.${subdomain}.workers.dev`;
  let namespaces=[];
  for(let page=1;page<=100;page++) {
    const data=await api(`/storage/kv/namespaces?per_page=100&page=${page}`);
    namespaces.push(...data.result.filter(n=>n.title===namespaceTitle));
    if(page>=(data.result_info?.total_pages??1))break;
    if(page===100)throw new Error('Namespace-overzicht te groot voor een veilige selectie.');
  }
  if(namespaces.length>1)throw new Error('Meerdere OAuth-namespaces met dezelfde naam; kies handmatig de juiste.');
  let namespace=namespaces[0];
  if(!namespace)namespace=(await api('/storage/kv/namespaces',{method:'POST',body:JSON.stringify({title:namespaceTitle})})).result;
  if(!/^[a-f0-9]{32}$/i.test(namespace.id))throw new Error('Cloudflare gaf geen geldig namespace-ID terug.');
  if(settings && !settings.bindings?.some(b=>b.name==='OAUTH_KV' && b.namespace_id===namespace.id))throw new Error('De bestaande Worker gebruikt een andere OAuth-namespace. Publicatie gestopt.');
  config.kv_namespaces=[{binding:'OAUTH_KV',id:namespace.id}];config.workers_dev=true;
  config.vars={MCP_ENABLED:'false',MCP_ORIGIN:origin,CHATGPT_REDIRECT_URIS:JSON.stringify([callback]),MCP_MANAGED_BY:marker};
  async function deploy() {
    await write(generated,JSON.stringify(config,null,2));
    const result=run(process.execPath,['node_modules/wrangler/bin/wrangler.js','deploy','--config',generated],{stdio:'inherit',env:{...env,WRANGLER_SEND_METRICS:'false'},timeout:180000});
    if(result.status!==0)throw new Error('Worker-publicatie is niet geslaagd; zie de veilige Wrangler-melding.');
  }
  async function verify(path,status) {
    for(let attempt=0;attempt<6;attempt++) {
      const r=await request(origin+path,{redirect:'error'});
      if(r.status===status)return r;
      if(attempt<5)await new Promise(resolve=>setTimeout(resolve,1000));
    }
    throw new Error(`De publieke controle van ${path} is niet geslaagd.`);
  }
  try {
    await deploy(); await verify('/mcp',503);
    config.vars.MCP_ENABLED='true';
    try {
      await deploy();
      const challenge=(await verify('/mcp',401)).headers.get('WWW-Authenticate')??'';
      const metadata=challenge.match(/resource_metadata="([^"]+)"/)?.[1];
      if(metadata!==origin+'/.well-known/oauth-protected-resource/mcp')throw new Error('De server adverteert een onverwachte OAuth-metadata-URL.');
      const resource=await(await verify('/.well-known/oauth-protected-resource/mcp',200)).json();
      const auth=await(await verify('/.well-known/oauth-authorization-server',200)).json();
      if(resource.resource!==origin+'/mcp' || resource.authorization_servers?.[0]!==origin || auth.issuer!==origin || !auth.code_challenge_methods_supported?.includes('S256'))throw new Error('De OAuth-discoverycontrole is niet geslaagd.');
      const login=await verify('/login',200);
      if(login.headers.get('Referrer-Policy')!=='same-origin' || !(await login.text()).includes('Werkruimte ontgrendelen'))throw new Error('De controle van het browseraanmeldformulier is niet geslaagd.');
      log('BROWSER_LOGIN_FORM=verified; Referrer-Policy=same-origin');
      log('MCP_ENDPOINT='+origin+'/mcp');log('MCP_MANAGE='+origin+'/manage');
      const summary=`## BoekBalans ChatGPT\n\nServer: ${origin}/mcp\n\nOAuth-discovery en blokkade zonder token gecontroleerd. Er zijn geen klantgegevens opgevraagd.\n`;
      if(env.GITHUB_STEP_SUMMARY)await write(env.GITHUB_STEP_SUMMARY,summary,{flag:'a'});
      return {origin,endpoint:origin+'/mcp',namespaceId:namespace.id};
    } catch(error) {
      config.vars.MCP_ENABLED='false';await deploy();
      throw new Error('Activering of verificatie mislukte. De koppelserver is weer uitgeschakeld.',{cause:error});
    }
  } finally { await remove(generated).catch(()=>{}); }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  publish().catch(error=>{console.error(error.message);if(error.cause instanceof Error)console.error(error.cause.message);process.exitCode=1;});
}
