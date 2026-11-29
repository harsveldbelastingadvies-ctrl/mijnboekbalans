# BoekBalans in ChatGPT — eerste versie

Een afzonderlijke Cloudflare Worker verbindt ChatGPT met de bestaande BoekBalans-D1-database.
De gewone webapp hoeft hiervoor niet te worden vervangen. Deze map heeft eigen dependencies,
een eigen lockfile, tests en build. Publicatie van de BoekBalans-webapp publiceert deze Worker niet.

**Status:** afzonderlijke Worker gepubliceerd en geactiveerd op 29 november 2026.
Server: `https://boekbalans-chatgpt.green-butterfly-0d3d.workers.dev/mcp`.
Zonder token antwoordt de productie-server 401; OAuth-discovery en PKCE S256 zijn
publiek gecontroleerd. Er zijn hierbij geen klantgegevens opgevraagd of boekingen gemaakt.
Aansluiten in de echte ChatGPT-werkruimte en een door de eigenaar gecontroleerde
functionele test staan nog open. De bronconfiguratie blijft standaard uitgeschakeld;
publicatie gebruikt de gecontroleerde, gegenereerde productieconfiguratie.

## Wat deze versie doet

| Tool | Functie |
| --- | --- |
| `list_administrations` | Alleen de expliciet vrijgegeven administraties zoeken |
| `list_customers` | Bestaande debiteuren en hun ID's ophalen, maximaal 100 per pagina |
| `list_bookings` | Boekingen, factuurnummers en betaalstatus controleren |
| `list_documents` | Metadata en ID's van reeds opgeslagen originele documenten opvragen |
| `prepare_sales_invoice_batch` | 1–100 bestaande Nederlandse verkoopfacturen als controlevoorstel opslaan |
| `get_invoice_batch` | Controleren of het voorstel alleen concept is of werkelijk geboekt |

De gebruiker opent de teruggegeven `reviewUrl`, meldt zich zo nodig aan en ziet de gekozen
administratie, het boekjaar, iedere factuur, de btw, totalen en ontbrekende bronkoppelingen.
Pas **Facturen definitief inboeken** met de controlebevestiging maakt boekingen. Er bestaat
geen MCP-tool om deze menselijke stap over te slaan. De facturen krijgen de status **Open**.
De browser toont pas succes nadat D1 de transactie heeft bevestigd.

### Grenzen

- Bestaande gewone Nederlandse verkoopfacturen, één tarief per factuur: 21%, 9% en door de
  adviseur beoordeelde Nederlandse 0%-omzet. Bestaande creditnota's hebben negatieve bedragen.
- Geen factuuruitgifte, inkoopfacturen, bankbetalingen, loonverwerking, buitenlandse/verlegde/
  vrijgestelde omzet, gemengde btw-tarieven of nulfacturen. Zulke facturen blijven bij de
  bestaande invoerroute en vereisen aparte beoordeling.
- De MCP-koppeling leest of uploadt zelf geen bestanden. ChatGPT kan door de gebruiker
  aangeleverde factuurgegevens aanleveren. Originelen worden via **Documenten** in BoekBalans
  bewaard; de tool kan hun bestaande `documentId` aan een voorstel koppelen. Ontbrekende
  originelen zijn zichtbaar. Claim niet dat deze automatisch zijn bewaard.
- De gebruiker moet ook controleren dat alle facturen uit een bundel zijn meegenomen.
- Dit blijft de bestaande kantoorwerkruimte voor één eigenaar met de werkruimte-PIN;
  het is geen klantenportaal of autorisatiemodel voor verschillende medewerkers.

## Aanmelding en controle

OAuth 2.1, PKCE, tokenuitgifte, refresh, discovery en intrekken gebruiken
`@cloudflare/workers-oauth-provider`. De MCP-transportlaag gebruikt de officiële TypeScript-SDK.
Er wordt geen eigen OAuth-code-uitwisseling of tokencryptografie gebouwd.

De eigenaar voert de PIN uitsluitend op de beveiligde serverpagina in, kiest de administraties
en geeft apart lees- en conceptrechten. ChatGPT krijgt geen PIN. Beschikbare scopes:

- `boekbalans:read`: beperkte administratiemetadata, boekingen, debiteurnamen en documentmetadata.
- `boekbalans:drafts`: voorstellen maken; zonder dit recht faalt de voorbereidende tool.
- `offline_access`: hernieuwen binnen de vaste looptijd, indien aangevraagd en toegestaan.

Tokens zijn 15 minuten geldig; refresh-grants 7 dagen. De browsersessie duurt 15 minuten.
PIN-wijziging blokkeert oude tokens en sessies. **Koppelingen beheren** op `/manage` trekt
een koppeling in; de D1-blokkade geldt onmiddellijk, ook wanneer KV nog een oude token kent.
De controlepagina controleert bovendien of de oorspronkelijke OAuth-grant nog bestaat.
PIN-aanmelding is atomair begrensd op 5 pogingen per IP per tijdvak van 5 minuten en
30 per werkruimte per tijdvak. De vertrouwde IP-header komt van Cloudflare.

De toegestane ChatGPT-callbacks vormen een exacte allowlist. Elke OAuth-consentpagina is
aan de browser gebonden en werkt eenmalig. Formulieren hebben origin-/CSRF-controles,
framing is verboden, clientnamen en factuurtekst worden HTML-geëscaped.
Niet-vrijgegeven administraties, ontbrekende scopes en oude/introkken koppelingen worden
op de server geweigerd. De openbare statuspagina toont geen financiële gegevens.

Een batch is 24 uur geldig. Verwerkingssleutel + inhoud voorkomen herhaalde voorstellen.
Bij goedkeuring worden nummering, bedragen, debiteuren, bronverwijzingen, autorisatie en
werkruimteversie opnieuw gecontroleerd. Historie, werkruimte, batchstatus en auditregel
worden in één D1-transactie opgeslagen. Bij een fout wordt alles teruggedraaid.
Een herhaling na een verloren antwoord retourneert dezelfde verwerkingsstatus.
Een al geopende webapp kan de nieuwe gegevens niet stilzwijgend overschrijven: de
bestaande versievergelijking geeft dan een conflict. Eerst eigen onbevestigde invoer
bewaren en daarna de nieuwste werkruimte laden.

## Lokaal controleren

Node 24 of nieuwer:

```sh
cd integrations/chatgpt
npm ci
npm run check
npm test
npm run build
```

Tests gebruiken uitsluitend fictieve gegevens in lokale SQLite/Miniflare. Ze dekken
OAuth met PKCE, gerichte administratierechten, alleen-lezen-rechten, een complete
concept/goedkeuring/boekingscyclus, intrekken, escaping/CSRF, duplicaten, idempotentie,
concurrentie, opslagconflicten en atomair terugrollen bij opslagfouten.
`build` is uitsluitend een dry-run: er wordt niets gepubliceerd.

## Publicatie — pas na review en expliciete activering

### Via de bestaande GitHub-publicatietoegang

`Publish BoekBalans ChatGPT connector` gebruikt uitsluitend de al voor BoekBalans
ingestelde account-ID via `CLOUDFLARE_ACCOUNT_ID` en een eigen Actions-secret
`BOEKBALANS_MCP_CLOUDFLARE_API_TOKEN`. De bestaande webapp-secret
`CLOUDFLARE_API_TOKEN` wordt niet vervangen of voor deze connector gebruikt.
De connector-token moet beperkt zijn tot het bestaande BoekBalans-account, met
Workers Scripts Edit, Workers KV Storage Edit, D1 Read en Account Settings Read.
Maak de token in Cloudflare en bewaar de geheime waarde rechtstreeks als Actions-secret;
deel hem niet in chat, screenshots of repository-bestanden.
De eigenaar heeft de eerste publicatie expliciet toegestaan. Een gewone source-push
publiceert niets: op de voorbereidingsbranch is de exacte commitmelding
`Deploy reviewed BoekBalans ChatGPT connector` vereist, of later een handmatig
gestarte workflow. De bestaande webapp-publicatie blijft een afzonderlijke workflow.

`deploy.mjs` controleert eerst de bestaande database en account-subdomain via metadata,
weigert een gelijknamige Worker zonder eigen beheermarkering, en maakt een eigen
OAuth-KV-namespace aan als die ontbreekt. Er worden geen financiële records opgevraagd.
De Worker wordt eerst uitgeschakeld gepubliceerd, daarna geactiveerd en publiek op
401/discovery/PKCE gecontroleerd. Een mislukte activeringscontrole schakelt hem weer uit.
De werkelijke server-URL komt in het Actions-resultaat. Ontbrekende rechten worden
zichtbaar gemeld; de workflow verruimt zelf geen API-tokenrechten.

### Handmatige inrichting

1. Gebruik hetzelfde Cloudflare-account als de bestaande BoekBalans-database. Bevestig de
   bestaande `DB`-binding uit de hoofdconfiguratie. Maak geen vervangende database aan.
2. Maak een afzonderlijke KV-namespace voor OAuth. Vul het teruggegeven ID in bij `OAUTH_KV`:

   ```sh
   npx wrangler kv namespace create OAUTH_KV
   ```

3. Publiceer eerst met `MCP_ENABLED: "false"`:

   ```sh
   npm run deploy
   ```

   Gebruik de werkelijk door Cloudflare teruggegeven HTTPS-origin voor `MCP_ORIGIN`.
   Er is vooraf nog geen geverifieerd productieserveradres.

4. Vul de exacte ChatGPT OAuth-redirect in bij `CHATGPT_REDIRECT_URIS` als JSON-stringarray.
   Deze provider publiceert RFC 9207 issuer-identificatie. Volgens de huidige OpenAI-documentatie
   hoort daarbij `https://chatgpt.com/connector_platform_oauth_redirect`.
   Controleer de door de ChatGPT-koppelinterface getoonde waarde. Voeg geen wildcard,
   localhost, andere host of onbekende callback toe. Client-ID en clientgeheim worden
   via de ondersteunde dynamische clientregistratie geregeld.
5. Bevestig activering van de nieuwe server en zet `MCP_ENABLED: "true"`; publiceer opnieuw.
   Controleer de 401-challenge op `/mcp`, de daarin geadverteerde resource-metadata-URL
   en `/.well-known/oauth-authorization-server`, zonder klantgegevens te tonen.
6. Kies in ChatGPT **Toevoegen → Aangepaste MCP-server toevoegen**, naam **BoekBalans**,
   server-URL **de geverifieerde origin gevolgd door `/mcp`**, authenticatie **OAuth**.
   Meld aan via de beveiligde serverpagina en geef eerst alleen een testadministratie vrij.
7. Test met een fictieve factuur en controleer daarna vanuit een vers geopende BoekBalans-sessie
   de definitieve boeking en audit. Gebruik pas daarna echte administraties.

De koppeling kan volledig worden uitgezet met `MCP_ENABLED: "false"`. Dat verwijdert geen
boekingen, documenten of historie. Back-up de bestaande D1-database en de OAuth-KV volgens
het operationele beleid. Publiceer geen PIN, tokens of aanmeldingscookies in logs of GitHub.

## Bronnen

- [OpenAI: eigen MCP-server koppelen](https://developers.openai.com/api/docs/guides/custom-mcp-server)
- [OpenAI: authenticatie](https://developers.openai.com/plugins/build/auth)
- [Cloudflare OAuth provider](https://github.com/cloudflare/workers-oauth-provider)
- [Officiële TypeScript MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk)
