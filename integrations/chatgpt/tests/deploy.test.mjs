import test from 'node:test';
import assert from 'node:assert/strict';
import {publish} from '../deploy.mjs';
const config={name:'boekbalans-chatgpt',main:'src/index.ts',d1_databases:[{binding:'DB',database_id:'database',database_name:'boekbalans'}]};
const marker='harsveldbelastingadvies-ctrl/mijnboekbalans:chatgpt';
function harness(overrides={}) {
  let generated;const deployed=[],requests=[],logs=[];
  const request=async(url,options={})=>{
    requests.push({url,method:options.method??'GET'});
    if(overrides.rejectKv && url.includes('/storage/kv/'))return Response.json({success:false},{status:403});
    if(url.includes('/d1/database/'))return Response.json({result:{uuid:overrides.wrongDatabase?'wrong':'database',name:'boekbalans'}});
    if(url.endsWith('/settings'))return overrides.settings?Response.json({result:overrides.settings}):Response.json({success:false},{status:404});
    if(url.endsWith('/workers/subdomain'))return Response.json({result:{subdomain:'test-account'}});
    if(url.includes('/storage/kv/namespaces?'))return Response.json({result:[],result_info:{total_pages:1}});
    if(url.endsWith('/storage/kv/namespaces'))return Response.json({result:{id:'a'.repeat(32),title:'boekbalans-chatgpt-oauth'}});
    const origin='https://boekbalans-chatgpt.test-account.workers.dev';
    if(url===origin+'/mcp')return new Response('',{status:generated.vars.MCP_ENABLED==='true'?401:503,headers:{'WWW-Authenticate':`Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`}});
    if(url.endsWith('/.well-known/oauth-protected-resource/mcp'))return Response.json({resource:origin+'/mcp',authorization_servers:[origin]});
    if(url.endsWith('/.well-known/oauth-authorization-server'))return Response.json({issuer:overrides.badDiscovery?'wrong':origin,code_challenge_methods_supported:['S256']});
    if(url===origin+'/login')return new Response('Werkruimte ontgrendelen',{headers:{'Referrer-Policy':overrides.badLogin?'no-referrer':'same-origin'}});
    throw new Error('unexpected request');
  };
  return {deployed,requests,logs,options:{env:{CLOUDFLARE_ACCOUNT_ID:'fake-account',CLOUDFLARE_API_TOKEN:'synthetic-token'},request,read:async()=>JSON.stringify(config),write:async(_,v)=>{generated=JSON.parse(v);},remove:async()=>{},run:()=>{deployed.push(structuredClone(generated));return{status:0};},log:v=>logs.push(v)}};
}
test('publication uses existing account/database, starts disabled, verifies OAuth, never reads financial data',async()=>{
  const h=harness();const result=await publish(h.options);
  assert.equal(result.endpoint,'https://boekbalans-chatgpt.test-account.workers.dev/mcp');
  assert.deepEqual(h.deployed.map(c=>c.vars.MCP_ENABLED),['false','true']);assert.equal(h.deployed[1].vars.MCP_MANAGED_BY,marker);
  assert.equal(h.requests.some(r=>r.url.includes('/query')),false);assert.equal(h.requests.some(r=>r.method==='DELETE'),false);
  assert.equal(h.requests.filter(r=>r.method==='POST').length,1);assert.doesNotMatch(h.logs.join('\n'),/synthetic-token/);
});
test('unexpected worker, wrong database and insufficient KV permission stop before deployment',async()=>{
  for(const changes of [{settings:{bindings:[]}},{wrongDatabase:true},{rejectKv:true}]) {
    const h=harness(changes);await assert.rejects(()=>publish(h.options));assert.equal(h.deployed.length,0);
  }
});
test('failed activation verification redeploys disabled before reporting failure',async()=>{
  for(const changes of [{badDiscovery:true},{badLogin:true}]) {
    const h=harness(changes);await assert.rejects(()=>publish(h.options),/uitgeschakeld/);
    assert.deepEqual(h.deployed.map(c=>c.vars.MCP_ENABLED),['false','true','false']);
  }
});
