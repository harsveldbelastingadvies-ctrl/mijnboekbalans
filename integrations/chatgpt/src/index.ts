import OAuthProvider, { type OAuthResourceContext } from "@cloudflare/workers-oauth-provider";
import { READ, scopes, type GrantProps } from "./model.ts";
import { mcpHandler } from "./mcp.ts";
import { allowedRedirect, browserHandler, page, type Env } from "./web.ts";
import { ensureSchema } from "./store.ts";

export function configured(env: Env) {
  try {
    const url = new URL(env.MCP_ORIGIN);
    const callbacks = JSON.parse(env.CHATGPT_REDIRECT_URIS);
    return env.MCP_ENABLED === "true" && url.protocol === "https:" && url.origin === env.MCP_ORIGIN
      && Array.isArray(callbacks) && callbacks.length > 0 && callbacks.every(v => typeof v === "string" && allowedRedirect(env, v));
  } catch { return false; }
}
export function provider(env: Env) {
  return new OAuthProvider<Env>({
    apiRoute: "/mcp", apiHandler: { fetch: (request, env, ctx) => mcpHandler(request, env, ctx as OAuthResourceContext<GrantProps>) }, defaultHandler: { fetch: browserHandler },
    authorizeEndpoint: "/authorize", tokenEndpoint: "/oauth/token", clientRegistrationEndpoint: "/oauth/register",
    accessTokenTTL: 900, refreshTokenTTL: 7 * 86400, clientRegistrationTTL: 30 * 86400,
    scopesSupported: scopes, requiredScopes: [READ], clientIdMetadataDocumentEnabled: false,
    resourceMetadata: { resource: `${env.MCP_ORIGIN}/mcp`, authorization_servers: [env.MCP_ORIGIN] },
    allowTokenExchangeGrant: false,
    clientRegistrationCallback: ({ clientMetadata }) => {
      const redirects = clientMetadata.redirect_uris;
      if (!Array.isArray(redirects) || !redirects.length || redirects.some(uri => typeof uri !== "string" || !allowedRedirect(env, uri))) return { code: "invalid_redirect_uri", description: "Gebruik de vooraf ingestelde ChatGPT-terugkeerroute." };
    },
  });
}
const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    // Closed until both infrastructure and the owner's explicit activation are in place.
    if (!configured(env)) return new Response("BoekBalans-koppeling is nog niet geactiveerd.", { status: 503, headers: { "Cache-Control": "no-store" } });
    const url = new URL(request.url);
    if (url.origin !== env.MCP_ORIGIN) return new Response(null, { status: 421 });
    const origin = request.headers.get("Origin");
    if (origin && ![env.MCP_ORIGIN, "https://chatgpt.com"].includes(origin)) {
      if (["/authorize", "/login", "/review", "/manage"].includes(url.pathname)) return page("<h1>Aanmelding opnieuw openen</h1><p>Dit formulier kon niet veilig worden gecontroleerd. Sluit dit venster en start de verbinding opnieuw vanuit ChatGPT.</p>", new Headers(), 403);
      return new Response(null, { status: 403 });
    }
    try { await ensureSchema(env.DB); return await provider(env).fetch(request, env, ctx); }
    catch { return new Response("De koppeling is tijdelijk niet beschikbaar.", { status: 503, headers: { "Cache-Control": "no-store" } }); }
  },
};
export default worker;
