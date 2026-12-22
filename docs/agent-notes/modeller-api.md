# API-katalog (agentverifisert juli 2026, sist oppdatert 2026-12-22) — grunnlag for modell/tenkeinnsats-implementasjon

> Vedlikehold: kjør `npm run check:models` og følg `docs/MODEL-UPDATE.md` når
> katalogen skal fornyes. Appen henter nå modell-lister og kapabiliteter live
> fra leverandørene (src/shared/ai-model-catalog.ts) og degraderer pent på
> parameter-400 — dette dokumentet er notatene bak regex-fallbackene i
> src/shared/ai-chat.ts, ikke lenger eneste kilde.

## Anthropic

Kilde: https://platform.claude.com/docs/en/docs/about-claude/models (docs.anthropic.com
redirigerer dit nå), sjekket 2026-08-13. **Claude Opus 4.8 er forbigått av Claude
Opus 5** — Opus 4.8 (og Opus 4.7/4.6, Sonnet 4.6/4.5, Opus 4.5) ligger nå under
«Legacy models» på siden, fortsatt tilgjengelig men ikke lenger flaggskip-tieret.
Kuratert liste byttet `claude-opus-4-8` → `claude-opus-5` denne runden (samme
pris, samme tenke-egenskaper — regex-fallbacken i `anthropicTraits` skiller
ikke på Opus-generasjon, så ingen kodeendring der).

| Modell | ID | Kontekst | Pris inn/ut per MTok |
|---|---|---|---|
| Claude Fable 5.2 | `claude-fable-5-2` | 1M | $8/$40 (cache-lesing $0.20, 0,025× inn-pris — samme multiplikator som 5.1) |
| Claude Fable 5.1 (legacy fra 9.11.2026, kun lagrede valg) | `claude-fable-5-1` | 1M | $10/$50 (cache-lesing $0.25, en fjerdedel av Fable 5) |
| Claude Opus 5.6 | `claude-opus-5-6` | 1M | $4/$20 (cache-lesing $0.20) |
| Claude Opus 5.5 (ute av menyen 22.12.2026, kun lagrede valg) | `claude-opus-5-5` | 1M | $4/$20 (cache-lesing $0.20, 0,05× inn-pris) |
| Claude Opus 5 (legacy fra 22.9.2026, kun lagrede valg) | `claude-opus-5` | 1M | $5/$25 |
| Claude Sonnet 5.6 | `claude-sonnet-5-6` | 1M | $2/$10 (cache-lesing $0.10) |
| Claude Sonnet 5.5 (ute av menyen 22.12.2026, kun lagrede valg) | `claude-sonnet-5-5` | 1M | $2/$10 |
| Claude Sonnet 5 (legacy fra 28.9.2026, kun lagrede valg) | `claude-sonnet-5` | 1M | $2/$10 |
| Claude Haiku 5.5 | `claude-haiku-5-5` | 1M | From $0.10/$0.50 (tiered: $0.50/$2.50 over 100K tokens) |
| Claude Haiku 4.5 (legacy fra 7.10.2026, kun lagrede valg) | `claude-haiku-4-5-20251001` (alias `claude-haiku-4-5`) | 200K | $1/$5 |

Kontekstvinduet på 1M for Fable 5/Opus 5/Sonnet 5 sto allerede i tabellen over,
men `MODEL_CONTEXT_TOKENS` i `ai-models.ts` hadde 200_000 (provider-gulvet) for
alle fire — ute av synk med denne siden helt til denne runden. Rettet til 1M
for de tre 1M-modellene (Haiku 4.5 er fortsatt 200K, det er dens faktiske vindu).

Ukentlig review 2026-08-17 (samme kilde): ingen endring i den kuraterte listen.
Sett, men IKKE lagt til: **Claude Mythos 5** (`claude-mythos-5`) lanserte samme
dag som Fable 5, men er invitasjons-only innenfor Project Glasswing (defensive
cybersecurity, kontakt Anthropic/AWS/GCP-team for tilgang) — ingen selvbetjent
API-nøkkel gir tilgang, så den kan ikke verifiseres eller brukes av våre
brukere. Utenfor kuratert-kun-regelen inntil den blir allment tilgjengelig.

Ukentlig review 2026-08-24 (platform.claude.com/docs/en/about-claude/pricing,
sjekket samme dag): ingen endring i den kuraterte listen eller Mythos
5-status. **Prisrettelse:** Sonnet 5 sto med $3/$15 i tabellen over — det var
den planlagte prisen etter en introduksjonsperiode. Prissiden bekrefter nå at
introduksjonsprisen $2/$10 er blitt permanent («The previously scheduled
increase to $3/$15 per million input/output tokens on September 1, 2026 will
not occur»); rettet til $2/$10 over. Ingen kodeendring — pris brukes ikke i
`ai-models.ts` for kuraterte Anthropic-modeller, kun i denne tabellen. Fable
5/Opus 5/Haiku 4.5-priser bekreftet uendret samme kilde.

Ukentlig review 2026-08-31 (platform.claude.com/docs/en/models/overview,
sjekket samme dag): ingen endring i kuratert liste, pris eller kontekstvindu
— tabellen over stemmer fortsatt ord for ord. Mythos 5 fortsatt kun via
Project Glasswing (anthropic.com/news/claude-fable-5-mythos-5), ingen
selvbetjent tilgang. **Ryddet en feilkilde:** et par tredjeparts SEO-sider
(ikke Anthropic) påsto i søk denne runden at Fable 5/Mythos 5-tilgang er
suspendert av amerikansk eksportkontroll — udokumentert og feil. Anthropics
egen kunngjøring nevner kun en midlertidig driftsstans 12.6–1.7.2026 («We are
suspending access... apologize for this disruption», gjenåpnet 1.7.2026),
ingen eksportkontroll-sammenheng. Ingen relevans for dagens status, men notert
her så en fremtidig runde ikke lar seg lure av samme søketreff.

**Review 2026-09-05 (platform.claude.com/docs/en/models/overview,
anthropic.com/claude-fable-and-mythos-5-1, sjekket samme dag): Claude Fable
5.1 (`claude-fable-5-1`) lanserte 1.9.2026 og har tatt Fable 5s plass i
tabellen over.** Fable 5 (`claude-fable-5`) ligger nå under «Legacy models»
— fortsatt tilgjengelig, så den beholdes i `MODEL_CONTEXT_TOKENS` for lagrede
valg, men er ute av den kuraterte listen (samme regel som Opus 4.8 → Opus 5).
Samme tier, samme pris per token ($10/$50), samme 1M kontekst og 128K output,
samme tokenizer; cache-lesing er satt ned til $0.25/MTok (0,025× inn-pris,
mot 0,1× på resten av lineupen). Kunnskaps-cutoff juni 2026, pensjonering
tidligst 1.9.2027. Mythos 5.1 (`claude-mythos-5-1`) er samme modell for
Project Glasswing — fortsatt ikke selvbetjent, samme status som Mythos 5.

Hva 5.1 bryter i forhold til Fable 5, og hvorfor ingen av dem treffer oss
(vurdert mot `chatAnthropic` i `src/shared/ai-chat.ts`, 2026-09-05):
- **Tvunget `tool_choice` (`any`/`tool`) gir 400.** Vi sender aldri
  `tool_choice` — eneste verktøy er den server-side web-søk-tool'en under
  `auto`. Ingen endring.
- **«Preserved thinking»: thinking-blokker er bundet til modellen som laget
  dem OG til samtaleprefikset** — å redigere en tidligere tur invaliderer
  alle senere blokker, og nye kontoer (opprettet fra 31.8.2026) får 400 på
  det uten `thinking-binding-controls-2026-08-01`-headeren. Vi replayer aldri
  thinking-blokker på tvers av forespørsler: historikken bygges av
  `req.messages` som rolle + ren tekst, så assistent-turer går tilbake som
  tekst og det finnes ingen blokk å invalidere. Innenfor ÉN forespørsel
  legges `final.content` (med thinking) til kun i pause_turn-løkken, som er
  append-only. Ingen endring, og headeren trengs ikke.
- **`thinking: {type:"disabled"}` gir 400 på alle effort-nivåer** (Opus 5
  tok det på `high` og lavere) — vi sender aldri `thinking`-feltet for
  `fable|mythos` (`alwaysThinks`). Ingen endring.
- Fallbacks (`fallbacks: 'default'` + `server-side-fallback-2026-07-01`)
  virker som på Fable 5; tillatte mål er Opus 4.8 og Opus 5. Fallback-
  modellen kan ikke lese 5.1s thinking-blokker, API-et dropper dem selv.
  Refusal-kategoriene er bredere enn Opus 5s (`bio`, `reasoning_extraction`
  i tillegg til `cyber`) — vi leser bare `stop_reason === 'refusal'`, så det
  spiller ingen rolle.
- Ikke støttet på Priority Tier; krever 30 dagers dataoppbevaring (ZDR-org
  får 400 — det gjaldt Fable 5 også).
- Regex-fallbackene (`/fable|mythos/` i `anthropicTraits`,
  `anthropicWebSearchTool`, beta-klienten) matcher `claude-fable-5-1` uten
  endring; verifisert i `npm run test:ai-chat` («fable 5.1»-assertions).
  **Live spørsmål med ekte nøkkel gjenstår (Emil, MAINTENANCE.md rad 2).**

**Review 2026-09-26 (platform.claude.com/docs/en/models/overview,
/models/opus-5-5/overview og /models/opus-5-5/whats-new-opus-5-5, sjekket
samme dag): Claude Opus 5.5 (`claude-opus-5-5`) lanserte 22.9.2026 og har tatt
Opus 5s plass i tabellen over.** Opus 5 ligger nå under «Legacy models» —
fortsatt tilgjengelig, så den beholdes i `MODEL_CONTEXT_TOKENS` for lagrede
valg, men er ute av den kuraterte listen (samme regel som Fable 5 → 5.1).
Oversiktssiden anbefaler nå Opus 5.5 som startpunkt «for most workloads».
1M kontekst, 128K output, tekst + bilde inn → tekst ut (kuratert-regel #2
innfridd), billigere enn Opus 5 ($4/$20 mot $5/$25). Kunnskaps-cutoff juni
2026, pensjonering tidligst 22.9.2027. Default effort er `medium` (Opus 5:
`high`) — vi setter alltid effort eksplisitt, så det endrer ingenting her.

Bruddene mot Opus 5, vurdert mot `chatAnthropic` i `src/shared/ai-chat.ts`:
- **Thinking kan ikke slås av.** Ordrett: «a request that sets `thinking:
  {"type": "disabled"}`, or a manual budget … returns a 400». Dette traff
  oss: `anthropicTraits` regnet bare `fable|mythos` som alltid-tenkende, og
  med live capability-data (adaptive, ingen budget) ble Opus 5.5 lest som en
  explicit-off-modell som Sonnet 5 — «Av» hadde sendt `disabled`, fått 400 og
  gått via degrade-nettet. **Rettet:** `alwaysThinks` er nå
  `/fable|mythos|opus-5-5/`, på begge grener; «Av» → effort `low` uten
  thinking-felt, som Fable. Server-side fallback (`fallbacks: 'default'`)
  gjelder også Opus fra 27.9.2026 — se «Standardmodeller og fallback» under.
- **Tvunget `tool_choice` gir 400**, og **thinking-blokker er bundet til
  modell og samtaleprefiks** — samme to brudd som Fable 5.1, og av samme
  grunner uten betydning for oss (vi sender aldri `tool_choice`, og
  historikken går tilbake som ren tekst). Ingen endring.
- **`computer_20251124` avvises** — vi bruker ikke computer use.
- **Tekst mellom verktøykall kommer som thinking-blokker** (tom tekst ved
  default `display: "omitted"`). Treffer bare web-søk-svar med flere søk:
  mellomnotatene («Jeg søker etter …») vises ikke lenger; selve svaret etter
  siste søk er fortsatt tekst. Ingen endring — vi viser ikke mellomnotater
  som fremdrift.
- **Web-søk:** web-search-siden (platform.claude.com/docs/en/agents-and-tools/
  tool-use/web-search-tool) sier «Dynamic filtering is available with Claude
  4.6 and later models», og bruker `claude-opus-5-5` i eksemplene med både
  `_20250305` og `_20260318`. `anthropicWebSearchTool` kjente bare
  `opus-4-[6-9]`, så **Opus 5 har fått basis-varianten i det stille siden
  13.8.2026**; regexen har nå `opus-[5-9]`, som dekker begge.
- **Rettelse av en eldre regel:** whats-new-siden sier ordrett «On Claude Opus
  5, thinking is on by default and `thinking: {"type": "disabled"}` is
  accepted at effort `high` or below». Regelen under («Opus 5: utelatt felt
  = av») var altså feil, og regex-fallbacken fulgte den — uten live
  capability-data (førstegangskjøring/offline) lot «Av» thinking stå PÅ for
  Opus 5. `explicitOff` i fallbacken er nå `/sonnet-[5-9]|opus-[5-9]/`
  (Opus 5.5 når aldri dit, `alwaysThinks` slår inn først). Med live data
  var dette allerede riktig.
- Verifisert i `npm run test:ai-chat` («opus 5.5»- og «opus 5»-assertions,
  både regex- og live-caps-grenen). **Live spørsmål med ekte nøkkel
  gjenstår (Emil, MAINTENANCE.md rad 2).**

**Ukentlig review 2026-10-05 (platform.claude.com/docs/en/docs/about-claude/models
→ platform.claude.com/docs/en/models/overview, /models/sonnet-5-5/overview og
/models/sonnet-5-5/whats-new-sonnet-5-5, sjekket samme dag): Claude Sonnet 5.5
(`claude-sonnet-5-5`) lanserte 28.9.2026 og har tatt Sonnet 5s plass i
tabellen over.** Sonnet 5 ligger nå under «Legacy models» — fortsatt
tilgjengelig, så den beholdes i `MODEL_CONTEXT_TOKENS` for lagrede valg, men
er ute av den kuraterte listen (samme regel som de tre foregående byttene).
1M kontekst, 128K output, samme pris som Sonnet 5 ($2/$10), tekst + bilde inn
→ tekst ut (kuratert-regel #2 innfridd). Kunnskaps-cutoff juni 2026,
pensjonering tidligst 28.9.2027. Default effort `high` (som Fable 5.1, ulikt
Opus 5.5s `medium`) — vi setter alltid effort eksplisitt, så det endrer
ingenting her.

Sonnet 5.5s thinking er **Adaptiv, IKKE alltid-på** (oversiktstabellen sier
«Adaptive», ikke «Adaptive (always on)» som Fable/Opus 5.5) — den tilhører
altså Sonnet 5s familie av eksplisitt-av-modeller, ikke Fable/Opus 5.5s. Men
selve AV-mekanismen er ny og brøt oss (vurdert mot `chatAnthropic`/
`anthropicThinking` i `src/shared/ai-chat.ts`, 2026-10-05):

- **`thinking: {"type":"disabled"}` er nå en 400 på Sonnet 5.5** — ordrett:
  «a request that sends `thinking: {"type": "disabled"}` returns a 400
  `invalid_request_error` whose message points to `between_tools`». Laveste
  tenkenivå er i stedet `thinking: {"type":"between_tools"}` — godtatt på
  `low`/`medium`/`high` effort (400 på `xhigh`/`max`, som UI-et vårt uansett
  ikke tilbyr), tar ingen andre felt (`display`/`budget_tokens`/
  `block_binding` → 400). Uten denne rettelsen hadde «Av» sendt `disabled`,
  fått 400, og degrade-nettet hadde strippet HELE thinking-feltet — nøyaktig
  samme regresjonsklasse som Opus 5.5-hendelsen 26.9.2026 (thinking hadde
  blitt stående PÅ etter at brukeren ba om «Av»). **Rettet:** ny
  `betweenToolsOff`-egenskap i `AnthropicTraits`, lest av modell-id-en
  (`/sonnet-5-5/i`) uavhengig av caps-grenen, akkurat som `alwaysThinks` —
  API-ets capability-tre skiller ikke på dette. `anthropicThinking` sender nå
  `{type:"between_tools"}` i stedet for `{type:"disabled"}` når flagget er
  satt.
- **Sonnet 5.5 har klassifikatorer, Sonnet 5 hadde ikke.** «Behavior
  differences»-seksjonen lister fem `stop_details`-kategorier (`cyber`,
  `bio`, `frontier_llm`, `reasoning_extraction`, `general_harms»), og
  server-side fallback «retries "cyber" and "frontier_llm" declines on Claude
  Sonnet 5» — altså samme mønster som Opus 5.5 (fallback-mål navngitt, ingen
  pinnet id å vedlikeholde siden vi bruker `fallbacks:"default"`). **Rettet:**
  `hasClassifiers`-regexen i `chatAnthropic` er nå
  `/fable|mythos|opus-5|sonnet-5-5/i` — Sonnet 5.5 spør nå om
  server-side-fallback-beta og bruker beta-klienten, Sonnet 5 fortsatt ikke.
- **Tvunget `tool_choice` gir 400** (samme som Fable/Opus 5.5) — vi sender
  aldri `tool_choice`. Ingen endring.
- **Thinking-blokker bundet til modell OG samtale** — Sonnet 5.5 leser bare
  Sonnet 5/Opus 4.8/Haiku 4.5/eldre sine blokker, ikke Opus 5/5.5 eller
  Fable/Mythos. Vi replayer aldri thinking-blokker (historikken går tilbake
  som ren tekst), så dette rammer oss ikke — samme konklusjon som for Fable
  5.1 og Opus 5.5.
- **`computer_20251124` avvises på Claude API/Google Cloud** — vi bruker ikke
  computer use. Ingen endring.
- **«Text between tool calls» kommer nå som thinking-blokker** ved default
  `display:"omitted"` — samme mekanisme som Opus 5.5s web-søk-mellomnotater;
  vi viser ikke mellomnotater som fremdrift uansett. Ingen endring.
- Web-søk: `anthropicWebSearchTool`s `sonnet-[5-9]`-gren dekker allerede
  `claude-sonnet-5-5` (understreng-match) — ingen kodeendring nødvendig.
- Verifisert i `npm run test:ai-chat` («sonnet 5.5»-assertions: between_tools
  av, adaptive på, fallbacks default, moderne web-søk-verktøy). **Live
  spørsmål med ekte nøkkel gjenstår (Emil, MAINTENANCE.md rad 2).**

**Ukentlig review 2026-10-12 (platform.claude.com/docs/en/models/overview,
/models/haiku-5-5/overview og /models/haiku-5-5/whats-new-haiku-5-5, sjekket
samme dag): Claude Haiku 5.5 (`claude-haiku-5-5`) lanserte 7.10.2026 og har
tatt Haiku 4.5s plass i tabellen over.** Haiku 4.5 ligger nå under «Legacy
models» — fortsatt tilgjengelig, så den beholdes i `MODEL_CONTEXT_TOKENS` for
lagrede valg, men er ute av den kuraterte listen (samme regel som de fire
foregående byttene). 1M kontekst (opp fra 200K), 128K output (opp fra 64K),
tekst + bilde inn → tekst ut (kuratert-regel #2 innfridd). Samme tokenizer som
Claude 4.7+ — samme tekst teller ca. 30 % flere tokens enn på Haiku 4.5, rent
måleforhold, ingen kodeendring. Kunnskaps-cutoff juni 2026, pensjonering
tidligst 7.10.2027. Default effort `medium`.

Haiku 5.5 bryter helt med Haiku 4.5s tenkeform (vurdert mot `anthropicTraits`/
`anthropicThinking` i `src/shared/ai-chat.ts`, 2026-10-12) — Haiku 4.5 tok
ALDRI `effort` og brukte `budget_tokens` (min 1024) eller utelatelse; Haiku 5.5
er adaptiv med `effort`-parameteren som resten av 5.x-lineupen:

- **Adaptiv tenking, PÅ som default, styrt av `effort`.** Whats-new-siden:
  «Adaptive thinking is on by default... the better way to trade response
  quality against speed and cost is to use the effort parameter.» Ulikt
  Fable/Opus 5.5 kan den slås av: **«you can still turn thinking off with
  `thinking: {"type": "disabled"}` at `high` effort or below»** — rett fram
  `disabled`, verken umulig (Fable/Opus 5.5) eller `between_tools`
  (Sonnet 5.5). **Rettet:** regex-fallbacken (ingen live caps-data) skilte
  tidligere ALL `haiku` fra resten; `isLegacyHaiku` er nå
  `/haiku/i` OG IKKE `/haiku-[5-9]/i`, og `explicitOff` har fått
  `|haiku-[5-9]` lagt til. Caps-grenen trengte ingen endring — den leser
  `adaptiveThinking`/`budgetThinking` fra API-ets eget capability-tre, som
  allerede ville svart riktig for en live Haiku 5.5-respons.
- **`budget_tokens` (manuell extended thinking) er nå en 400** — «Replace
  `budget_tokens` with adaptive thinking.» Vi sender aldri `budget_tokens`,
  kun `thinking:{type:'adaptive'}` eller `{type:'disabled'}`. Ingen endring.
- **Sampling-parametre (`temperature`/`top_p`/`top_k`) kan nå gi feil** — vi
  sender ingen av dem for Anthropic i det hele tatt (grep bekreftet,
  2026-10-12). Ingen endring.
- **Safety-klassifikatorer er NYE for Haiku 5.5** («Safety classifiers can
  decline a request... Server-side fallback isn't available»). Samme
  `stop_reason === 'refusal'`-håndtering som alle andre modeller (generisk,
  ingen modellsjekk) dekker avslaget; `hasClassifiers`
  (`/fable|mythos|opus-5|sonnet-5-5/i`) var og er fortsatt UTEN haiku — riktig,
  siden Anthropic selv sier fallback ikke er tilgjengelig for den. Et avslag
  ender altså i den vanlige refusal-feilen, ikke en fallback-retry. Ingen
  kodeendring, kommentaren ved `hasClassifiers` er utvidet til å nevne hvorfor
  Haiku 5.5 ikke er med.
- **Tvunget `tool_choice`/assistant-prefill/eldre `computer_20250124` gir
  feil** — vi sender ingen av dem. Ingen endring.
- **Thinking-blokker bundet til KONTOEN som laget dem** (ikke bare modell og
  samtale) — «work only in the account that produced them, or in an account
  linked to it.» Vi replayer aldri thinking-blokker uansett (historikken går
  tilbake som ren tekst). Ingen endring.
- **Moderne web-søk-verktøy (`web_search_20260209`), UVERIFISERT.**
  `anthropicWebSearchTool`s `modern`-regex kjenner ikke `haiku` i det hele
  tatt — web-search-tool-siden sier «Dynamic filtering is available with
  Claude 4.6 and later models» uten en per-modell-tabell, og tool-reference-
  siden peker bare tilbake til samme setning. Ikke tilstrekkelig til å safely
  legge Haiku 5.5 til regexen uten å gjette — **åpent spørsmål, se under.**
  Haiku 5.5 får fortsatt den eldre `web_search_20250305`, som alltid virker,
  bare uten dynamisk filtrering.
- Verifisert i `npm run test:ai-chat` («haiku 5.5»-assertions: disabled av,
  adaptive medium, ingen fallback). **Live spørsmål med ekte nøkkel gjenstår
  (Emil, MAINTENANCE.md rad 2).**

Thinking-regler:
- `budget_tokens` gir **400** på Fable/Opus 5/Sonnet 5. Bruk `thinking: {type:"adaptive"}` + `output_config: {effort: "low|medium|high|xhigh|max"}`.
- Fable 5 og 5.1: thinking alltid på (disabled/budget → 400); `temperature` → 400; krever `client.beta.messages.stream` med `betas: ['server-side-fallback-2026-07-01']`, `fallbacks: 'default'` (Anthropic velger fallback per avslagskategori — ingen pinnet modell-id å vedlikeholde; den eldre array-formen bruker `-2026-06-01`-headeren); sjekk `stop_reason === 'refusal'` før content leses.
- Sonnet 5: thinking er PÅ som default når feltet utelates — «Av» krever `{type:"disabled"}`.
- Sonnet 5.5: thinking er PÅ som default (adaptiv, IKKE alltid-på) — men `{type:"disabled"}` er selv en 400 her. «Av» krever `{type:"between_tools"}` i stedet (godtatt på effort `high` og lavere); default effort `high`. Har klassifikatorer (ulikt Sonnet 5) → `fallbacks:'default'` + beta-klient.
- Opus 5.5: thinking alltid på (disabled/budget → 400, ingen beta-header involvert); default effort `medium`.
- Opus 5: thinking PÅ som default når feltet utelates — «Av» krever `{type:"disabled"}` (godtatt på effort `high` og lavere). Notatet sa «utelatt felt = av» fram til 26.9.2026; det var feil (se review 2026-09-26 over). Opus 4.8 er ikke gjensjekket.
- Haiku 4.5 (legacy fra 7.10.2026, kun lagrede valg): `effort` feiler; thinking via `budget_tokens` (min 1024) eller utelat.
- Haiku 5.5: thinking er PÅ som default (adaptiv) — «Av» krever `{type:"disabled"}` (godtatt på effort `high` og lavere), rett fram som Opus 5/Sonnet 5, ikke `between_tools` som Sonnet 5.5 og ikke umulig som Fable/Opus 5.5. Default effort `medium`. Har klassifikatorer, men INGEN fallback-mål («Server-side fallback isn't available») → ingen `fallbacks:'default'`, en avslått forespørsel ender i den vanlige refusal-feilen.
- `effort` i `output_config`, GA. Hev `max_tokens` til 8–16K når thinking er på (dagens 4096 er for lite).
- Nytt 2026-08-13: på Opus 5 og Sonnet 5 defaulter `effort` til `"high"` på Claude API/Claude Code når feltet utelates (Opus 4.8 defaulter til `high` på ALLE surfaces, inkl. claude.ai). Vi setter alltid `effort` explisitt fra tenkeinnsats-valget, så dette endrer ikke request-shapingen — bare verdt å vite hvis en fremtidig degrade-net-treff ser rar ut.
- Å endre `thinking`-feltet invaliderer messages-cachen (dokumentblokken) → lås tenkeinnsats per samtale.
- Citations upåvirket av thinking.

## OpenAI gpt-6 Astra (lansert 3.9.2026), gpt-6 Sol/Luna (22.9.2026) og gpt-5.6 (9.7.2026)

**Review 2026-09-05 (developers.openai.com/api/docs/models,
/api/docs/models/gpt-6-astra og /api/docs/guides/reasoning, sjekket samme
dag; lanseringsdato fra techcrunch.com/2026/09/03 og cnbc.com/2026/09/03):
GPT-6 Astra (`gpt-6-astra`) er lagt til øverst i den kuraterte listen.**
Det er et nytt topp-tier over 5.6-trioen, ikke en erstatning — Sol/Terra/Luna
står uendret på modellsiden, så listen har nå fire. Tekst + bilde inn, tekst
ut (kuratert-regel #2 innfridd), Chat Completions og Responses støttet,
streaming, web-søk og prompt caching støttet. Kunnskaps-cutoff 30.4.2026.
Eneste snapshot-id er `gpt-6-astra` selv.

- **`reasoning.effort` tar `low|medium|high|xhigh|max` — IKKE `none`.**
  Reasoning-guiden sier ordrett: «GPT-6 Astra does not support `none`
  reasoning effort. Setting `reasoning.effort` … to `none` returns HTTP 400.»
  Vår «Av» sendte `none` for alle OpenAI-modeller; for Astra hadde det gitt
  én 400 + degrade-retry uten reasoning per spørsmål. Kodet som
  `OPENAI_ALWAYS_REASONS_RE` (`/gpt-6/`, `ai-provider-profile.ts`): «Av» →
  `low`, samme ærlige mapping som Fable-familien på Anthropic-siden.
  gpt-5.6 beholder `none` (dokumentert der, og billigere). Default-effort
  for Astra er ikke oppgitt — vi setter alltid effort eksplisitt, så det
  spiller ingen rolle.
- **`OPENAI_REASONING_RE` utvidet fra `/gpt-5/` til `/gpt-[5-9]/`** — uten
  det hadde Astra fått ingen tenkeinnsats-styring i stillhet (ingen 400,
  bare default-effort). Dette er nøyaktig drift-typen MODEL-UPDATE.md rad
  «Capability summary contradicts the heuristics» beskriver.
- `isOpenAiChatModel` (`ai-model-catalog.ts`) og filteret i
  `check-models.mjs` matcher `gpt-6-astra` allerede (`/^(gpt-[0-9]|o[0-9])/`);
  `lineageOf` leser generasjon 6 → sorterer over 5.6 i live-lister.
- Kontekst: 1,05M totalt, **922K input**, 128K output — identisk med 5.6,
  så `MODEL_CONTEXT_TOKENS` får 900_000 som de tre andre. 272K-pristerskelen
  gjelder Astra også (samme ordlyd: >272K input → 2× inn/cache og 1,5× ut).
- Pris $10/$50 per MTok, cached inn $1, batch halv pris, «Fast mode» 2×.
- Presseomtale (TechCrunch/CNBC 3.9.2026) beskriver trinnvis utrulling
  («a limited set of organizations on day one, then … the OpenAI API and AWS
  over the coming days»); modellsiden selv nevner ingen tilgangsbegrensning.
  Om en konto ikke har fått den ennå, viser ⚠-markøren i menyen det (live
  `/v1/models`-diff), og valget står. **Live spørsmål med ekte nøkkel
  gjenstår (Emil).**

| Modell | ID | Kontekst (input) | Pris inn/ut | Cached inn |
|---|---|---|---|---|
| Astra (GPT-6, tyngst) | `gpt-6-astra` | 922K (1,05M totalt inkl. 128K output) | $10/$50 | $1 |

**Review 2026-09-26 (developers.openai.com/api/docs/models,
/api/docs/models/all, /api/docs/models/gpt-6-sol og /gpt-6-luna, sjekket
samme dag; lanseringsdato fra techcrunch.com/2026/09/22/openai-launches-gpt-6-sol-and-luna):
GPT-6 Sol (`gpt-6-sol`) og GPT-6 Luna (`gpt-6-luna`) har erstattet
`gpt-5.6-sol` og `gpt-5.6-luna` i den kuraterte listen.** Modellsiden viser
nå Astra/Sol/Luna som de tre flaggskipene; 5.6-modellene står fortsatt i
«all models» uten deprecated-merke, så de beholdes i `MODEL_CONTEXT_TOKENS`
for lagrede valg. **Det finnes ingen GPT-6 Terra** — `gpt-5.6-terra` beholder
sin plass denne runden. **Oppdatert 27.9.2026:** GPT-6 Sol er ny standard
(Emil), og `gpt-5.6-terra` gikk ut av menyen samtidig — den er både eldre og
dyrere enn 6 Sol ($2/$12 mot $2/$10), så den hadde ingen rolle igjen. Listen
er Astra, 6 Sol, 6 Luna, sterkest først; et lagret Terra-valg står.

- Begge: tekst + bilde inn, kun tekst ut (kuratert-regel #2 innfridd);
  1,05M totalt / **922K input** / 128K output, som resten av familien →
  900_000 i `MODEL_CONTEXT_TOKENS`. Samme 272K-pristerskel (2× inn/cache,
  1,5× ut for hele forespørselen).
- **`reasoning.effort` tar `none|low|medium|high|xhigh|max` (default medium)
  på begge** — altså MED `none`, i motsetning til Astra.
  `OPENAI_ALWAYS_REASONS_RE` var `/gpt-6/` og ville sendt `low` for «Av» til
  hele 6-serien; snevret inn til `gpt-6-astra` (se også xAI-raden i
  § Hostede kompat-tjenester, som deler regexen nå).
- Sol-siden: «Chat Completions supports function calling only with
  `reasoning_effort` set to `none`». Treffer ikke oss: OpenAI-stien bruker
  Responses API med den hostede `web_search`-tool'en, ikke function calling;
  Azure-stien (Chat Completions) sender ingen tools.
- Pris: Sol $2/$10 (cached $0.20), Luna $0.10/$0.50 (cached $0.01) — halve
  5.6-prisene. Kunnskaps-cutoff: Sol 20.4.2026, Luna 18.5.2026.
- **Live spørsmål med ekte nøkkel gjenstår (Emil).**

| Modell | ID | Kontekst (input) | Pris inn/ut | Cached inn |
|---|---|---|---|---|
| Sol (GPT-6) | `gpt-6-sol` | 922K (1,05M totalt inkl. 128K output) | $2/$10 | $0.20 |
| Luna (GPT-6, rask) | `gpt-6-luna` | 922K (som Sol) | $0.10/$0.50 | $0.01 |

Kontekst-kolonnen er kontrakten mot `MODEL_CONTEXT_TOKENS` (`npm run
check:models` sammenligner dem): den oppgir **input**-kapasiteten, ikke en
total som inkluderer output. Verifisert mot developers.openai.com/api/docs/models
13.8.2026 — 1,05M er totalen, og med 128K output blir input ~922K. Notatene
oppgav tidligere 1.05M i denne kolonnen, altså totalen, som er feil kontrakt.

**272K-pristerskelen er bekreftet reell** (åpent spørsmål fra 13.8.2026, lukket
17.8.2026): developers.openai.com/api/docs/models/gpt-5.6-terra sier ordrett
«Prompts with >272K input tokens are priced at 2x input and 1.5x output for
the full request» — HELE forespørselen repris, ikke bare overskytende tokens
(Sol $5/$30 → $10/$45, Terra $2/$12 → $4/$18, Luna $0.20/$1.20 → $0.40/$1.80
over terskelen). Dette er en PRISendring, ikke en kapasitetsendring — modellen
tar fortsatt 922K input, terskelen endrer bare hva det koster. Ingen
kodeendring i `MODEL_CONTEXT_TOKENS` (som styrer når et dokument MÅ kuttes til
utdrag for å unngå en hard feil, ikke kostnad). Om appen bør kutte til utdrag
tidligere enn 922K av kostnadshensyn — altså senke gulvet av rene
sparegrunner, ikke korrekthet — er en produktbeslutning (brukerens egen nøkkel
betaler); flagget til Emil i PR-en, ikke gjort her.

| Modell | ID | Kontekst (input) | Pris inn/ut | Cached inn |
|---|---|---|---|---|
| Sol (5.6, ute av menyen 26.9.2026, kun lagrede valg) | `gpt-5.6-sol` | 922K (1,05M totalt inkl. 128K output) | $4/$20 (ned fra $5/$30, se nedenfor) | $0.40 |
| Terra (5.6, ute av menyen 27.9.2026, kun lagrede valg) | `gpt-5.6-terra` | 922K (som Sol) | $2/$12 (ned fra $2.50/$15 i juli) | $0.25 |
| Luna (5.6, ute av menyen 26.9.2026, kun lagrede valg) | `gpt-5.6-luna` | 922K (som Sol) | $0.20/$1.20 (ned fra $1/$6 i juli) | $0.10 — SVAK på long-context (41 %), unngå som dokument-default |

- `reasoning_effort: none|low|medium|high|xhigh|max` (default medium) — gyldig toppnivåfelt på `/v1/chat/completions`, dagens SSE-kode fungerer uendret.
- Azure: dagens `api-version=2024-12-01-preview` er for gammel for 5.6 — oppgrader ved behov.
- **Prisrettelse 2026-08-24** (developers.openai.com/api/docs/models/gpt-5.6-sol):
  Sol falt fra $5/$30 (cached $0.50) til $4/$20 (cached $0.40) per MTok inn/ut.
  Terra og Luna uendret samme kilde. Ren prisendring, ingen kodeendring —
  `MODEL_CONTEXT_TOKENS` styres av kontekst, ikke pris, og pris for kuraterte
  ids brukes ikke i UI-rangeringen (den gjelder kun live/OpenRouter-lister).
  272K-terskelteksten fortsatt ordrett som notert 17.8.2026, samme side.
- Ukentlig review 2026-08-31 (developers.openai.com/api/docs/models, sjekket
  samme dag): ingen endring i modeller, id-er, kontekst eller pris for Sol/
  Terra/Luna. Ingen nye eller pensjonerte modeller i familien.

**Ukentlig review 2026-10-05 (developers.openai.com/api/docs/models,
/api/docs/models/all og /api/docs/models/gpt-6.1-sol, sjekket samme dag;
lanseringsdato og «nearly matches Astra»-sitat fra
techcrunch.com/2026/09/29/openai-launches-gpt-6-1-sol-says-it-nearly-matches-gpt-6-astra-and-costs-less):
GPT-6.1 Sol (`gpt-6.1-sol`) lagt til i den kuraterte listen, som et NYTT
mellomsjikt — ikke en erstatning.** `/api/docs/models/all` lister fortsatt
`gpt-6-sol` som gjeldende og ikke pensjonert ved siden av 6.1 Sol, så
«samme-slot-bytte»-regelen (Fable 5→5.1, Opus 5→5.5, Sonnet 5→5.5) passer
ikke her — begge blir stående, `gpt-6-sol` beholder plassen sin OG
standard-rollen (`DEFAULT_MODELS.openai`, urørt). Lansert 29.9.2026 på DevDay;
TechCrunch siterer OpenAI: nesten på nivå med GPT-6 Astra til en femtedel av
Astras pris — som også er nøyaktig samme pris som GPT-6 Sol allerede hadde
($2/$10). Plassert over GPT-6 Sol i den kuraterte rekkefølgen (nest sterkest,
under Astra), med `ai.modelHintCapable` — «Anbefalt»-hinten følger fortsatt
standarden på `gpt-6-sol` (Emils valg, urørt).

- Modellsiden (developers.openai.com/api/docs/models/gpt-6.1-sol, sjekket
  5.10.2026): tekst + bilde inn → kun tekst ut (kuratert-regel #2 innfridd),
  1,05M totalt / **922K input** / 128K output — identisk med resten av
  6-familien → 900_000 i `MODEL_CONTEXT_TOKENS`. Pris $2/$10 (cached inn
  $0.10). Kunnskaps-cutoff 30.4.2026.
- **`reasoning.effort` tar `low|medium|high|xhigh|max` — verken `none` eller
  `minimal`.** Samme brudd som Astra (se review 2026-09-05 over). **Rettet:**
  `OPENAI_ALWAYS_REASONS_RE` (`src/shared/ai-provider-profile.ts`) er nå
  `/gpt-6-astra|gpt-6\.1-sol|grok-4\.[5-7]|gpt-oss/i` — «Av» sender `low` i
  stedet for `none`, i ÉN forespørsel. `OPENAI_REASONING_RE` dekker den
  allerede (`gpt-[5-9]` matcher «gpt-6» i «gpt-6.1-sol»).
- `isOpenAiChatModel`/`check-models.mjs`-filteret (`/^(gpt-[0-9]|o[0-9])/`)
  matcher `gpt-6.1-sol` allerede; `lineageOf` leser generasjon 6 (punktummet
  parses ikke videre, men det endrer ingenting for curated-only-menyen).
- Live `/v1/models`-tilgjengelighet ikke sjekket denne runden (ingen nøkkel i
  miljøet) — en konto som ikke har fått modellen ennå ville vist ⚠ i menyen.
  **Live spørsmål med ekte nøkkel gjenstår (Emil).**
- Verifisert i `npm run test:ai-chat` («gpt-6.1-sol off → effort low i ÉN
  forespørsel»-assertion).

| Modell | ID | Kontekst (input) | Pris inn/ut | Cached inn |
|---|---|---|---|---|
| 6.1 Sol (nær-Astra, billigere) | `gpt-6.1-sol` | 922K (1,05M totalt inkl. 128K output) | $2/$10 | $0.10 |
| 6.1 Terra (mellom Sol og Luna) | `gpt-6.1-terra` | 922K (1,05M totalt inkl. 128K output) | $1/$5 | $0.05 |

**GPT-6.1 Terra lagt til 2.11.2026** (developers.openai.com/api/docs/models/
gpt-6.1-terra, sjekket samme dag): tekst+bilde inn, kun tekst ut,
`reasoning.effort` none/low/medium/high/xhigh/max (tar `none`, så den står
UTENFOR `OPENAI_ALWAYS_REASONS_RE` — «Av» sender `none`, pinnet i
`test:ai-chat`). Verken Sol ($2/$10) eller Luna ($0.10/$0.50) dominerer den,
så den får sete (Emils regel). Verifisert 9/9 i `test:live` gjennom
ChatGPT-abonnementets Codex-backend (samme Responses-forming); API-kontoen
hadde ingen kreditt for en egen live-kjøring. Lagt i begge listene (openai og
chatgpt).

**GPT-6.2 Astra og GPT-6.2 Sol inn 19.11.2026, erstatter GPT-6 Astra og
GPT-6.1 Sol** (lansert 17.11.2026 — winbuzzer.com/2026/11/17/gpt-6-2-scores-
higher-at-lower-cost-in-ai-tests-xcxwbn; modellsidene developers.openai.com/
api/docs/models/gpt-6.2-astra og /gpt-6.2-sol, reasoning-guiden
/api/docs/guides/reasoning og /api/docs/models/all, sjekket 19.11.2026).
`/models/all` viser nå flaggskipene 6.2 Astra, 6.2 Sol, 6.1 Terra og 6 Luna;
6 Astra, 6.1 Sol og 6 Sol står under «More models», ingen av dem pensjonert.

- Begge: tekst + bilde inn → kun tekst ut (kuratert-regel #2 innfridd),
  1,05M totalt / **922K input** / 128K output → 900_000 i
  `MODEL_CONTEXT_TOKENS`. Responses og Chat Completions, web search som
  Responses-verktøy. Ingen snapshot-id-er.
- **Begge avviser `reasoning.effort: "none"`** — reasoning-guiden ordrett:
  «GPT-6.2 Astra and GPT-6.2 Sol reject requests that set `reasoning.effort`
  … to `none`». Lagt til `OPENAI_ALWAYS_REASONS_RE` som
  `gpt-6\.2-(astra|sol)` — «Av» sender `low` i ÉN forespørsel, pinnet i
  `test:ai-chat`. Om `minimal` godtas er ikke dokumentert; vi sender den aldri.
- **Dominans (Emils regel):** 6.2 Astra er sterkere og billigere enn 6 Astra
  ($8/$40 mot $10/$50) → 6 Astra ut. 6.2 Sol koster det samme som 6.1 Sol og
  6 Sol ($2/$10) → begge ut. **Standarden flyttet fra `gpt-6-sol` til
  `gpt-6.2-sol` (Emil, 19.11.2026)** for både `openai` og `chatgpt`, med
  «Anbefalt»-hinten. Lagrede valg av 6 Astra / 6.1 Sol / 6 Sol står fortsatt
  (stored-id-regelen); kontekstgulvene og regexene beholdes for dem. Ingen
  migrering: en bruker som har lagret innstillingene beholder 6 Sol til hen
  velger noe annet, som ved forrige standardbytte (27.9.2026).
- **Live-verifisert 19.11.2026, 9/9 hver:** `test:live --provider=openai` og
  `--provider=chatgpt` for begge id-ene (sitat, dokumentbruk, bildelesing,
  spansk svar, ingen degrade-retry).

| Modell | ID | Kontekst (input) | Pris inn/ut | Cached inn |
|---|---|---|---|---|
| 6.2 Astra (tyngst) | `gpt-6.2-astra` | 922K (1,05M totalt inkl. 128K output) | $8/$40 | $0.40 |
| 6.2 Sol | `gpt-6.2-sol` | 922K (1,05M totalt inkl. 128K output) | $2/$10 | $0.10 |

**GPT-6.3 Astra inn 15.12.2026, erstatter GPT-6.2 Astra** (lansert 11.12.2026
— openai.com/index/introducing-gpt-6-3-astra, techcrunch/venturebeat/sdtimes/
9to5mac-dekning samme dag; modellsiden developers.openai.com/api/docs/models/
gpt-6.3-astra, sjekket 15.12.2026, ingen leverandørnøkkel). «Less than a month
after GPT-6.2 Astra, which wasn't received all that well by some developers»
(The New Stack) — Plus/Pro/Business-abonnenter får tre ganger så mye
Astra-bruk som under 6.2, og API-serveringen er 25 % raskere i både standard-
og Fast-modus. Artificial Analysis rangerer den #2 på sin Intelligence Index,
ett poeng bak Claude Fable 5.2.

- Modellsiden: **1,05M totalt / 922K input / 128K output** — identisk med
  6.2 Astra → samme 900_000-gulv i `MODEL_CONTEXT_TOKENS`. Inn: tekst, bilde
  OG lyd (6.2 Astra hadde ikke dokumentert lyd-input); ut: kun tekst —
  kuratert-regel #2 fortsatt innfridd. Pris **identisk med 6.2 Astra**: $8/$40,
  cached inn $0.40, samme 272K-langkontekst-terskel (2× inn/cache, 1,5× ut for
  hele forespørselen). Kunnskaps-cutoff 18.5.2026.
- **`reasoning.effort` tar `low, medium, high, xhigh, max` — IKKE `none`**,
  ordrett som 6.2 Astra («omit reasoning effort when you use persistent
  reasoning» i stedet). Lagt til `OPENAI_ALWAYS_REASONS_RE` og
  `OPENAI_XHIGH_MAX_RE` (`ai-provider-profile.ts`) som literal id, testet i
  `test:ai-chat`. `OPENAI_REASONING_RE` (`/gpt-[5-9]/`) dekket id-en allerede
  uten kodeendring.
- **Dominans (Emils regel):** samme pris som 6.2 Astra, sterkere modell (7/9
  offentliggjorte benchmarks, #2 på Artificial Analysis mot 6.2 Astras
  dårligere mottakelse) → 6.2 Astra ut av den kuraterte `openai`-listen i
  samme slot, ingen pensjonering (6.2 Astras egen modellside viser fortsatt
  ingen pensjonerings- eller etterfølger-merknad, sjekket samme dag) — en
  lagret 6.2 Astra-velgelse står (kontekstgulv og begge regex beholdt).
  **Standarden IKKE endret** — `gpt-6.2-sol` er fortsatt standard for både
  `openai` og `chatgpt` (Emils avgjørelse 19.11.2026, utenfor denne rundens
  mandat); flagg til Emil om Astra-byttet bør gi en ny standardvurdering.
- **IKKE lagt til den kuraterte `chatgpt`-listen denne runden.** Pressedekningen
  sier modellen ruller ut «in ChatGPT and Codex», men det er
  forbrukerproduktet ChatGPT/Codex, ikke nødvendigvis det samme som appens
  `chatgpt`-leverandør (et abonnements Codex-API-backend — se kommentaren i
  `MODELS.chatgpt` i `ai-models.ts`). Den listen har hver gang krevd sin EGEN
  live-sjekk før en ny id listes der — GPT-6.1 Sol ble avvist på en
  ChatGPT-konto rett etter egen lansering, og `gpt-5.4-mini` ble avvist helt.
  Ingen signert plan tilgjengelig denne runden til å kjøre en.
  **Oppdatert 16.12.2026:** 9/9 live på Emils ChatGPT-plan (svar, sitat, bilde,
  ingen degrade-retry, spansk) → inn også i `MODELS.chatgpt` (PR #209,
  phyjswang). API-kontoen manglet kreditt, så API-siden er fortsatt bare
  verifisert mot modellsiden. Opprinnelig status 15.12.: **Live spørsmål
  med ekte nøkkel gjenstår på BEGGE overflater (Emil)** — API-nøkkelen for en
  fullstendig verifisering utover modellsidens dokumenterte parametre, og
  ChatGPT-planen for om id-en i det hele tatt svarer der ennå.

| Modell | ID | Kontekst (input) | Pris inn/ut | Cached inn |
|---|---|---|---|---|
| 6.3 Astra (tyngst) | `gpt-6.3-astra` | 922K (1,05M totalt inkl. 128K output) | $8/$40 | $0.40 |

## Hostede kompat-tjenester (agentverifisert 12.8.2026, oppdatert 17.8.2026 og 31.8.2026 mot leverandørdocs)

Kuratert i `ai-models.ts` etter kuratert-kun-regelen (færre modeller som
beviselig virker > alle modeller). Kilder: ai.google.dev/gemini-api/docs
(models + pricing) og ai.google.dev/gemini-api/docs/openai (reasoning-mapping),
docs.x.ai/developers/grok-4-6 og docs.x.ai/developers/model-capabilities/text/reasoning,
docs.mistral.ai/getting-started/models og docs.mistral.ai/models/model-cards/*,
console.groq.com/docs/models, /docs/reasoning og /docs/deprecations.

| Leverandør | Kuratert id | Kontekst | Notat |
|---|---|---|---|
| Gemini | `gemini-4-carbon` | 900K (DELT inn+ut-budsjett, som Argon) | **Inn 16.11.2026** øverst, NY toppmodell — Google kaller den «most capable reasoning model» (aistudio.google.com/docs/models/gemini-4-carbon, sjekket 16.11.2026), rettet mot «complex software engineering, math and science, factual accuracy, multi-step agents, and long outputs». Argons egen side nevner Carbon flere ganger og posisjonerer seg som raskere/billigere «compared to Gemini 4 Carbon», uten pensjonerings-merknad — altså et NYTT toppsjikt, ikke et bytte (samme mønster som GPT-6 Astra over Sol/Terra/Luna-trioen). Samme DELTE 1 048 576-budsjett som Argon → 900K gulv, samme begrunnelse. Tekst/bilde/video/lyd/PDF inn, KUN tekst ut (kuratert-regel #2 innfridd). Pris identisk med Argon i lanseringsvinduet: $2/$10 per MTok ut t.o.m. 30.11.2026, $4/$20 fra 1.12.2026 (aistudio.google.com/docs/pricing, sjekket 16.11.2026) — ingen Free-tier. **`reasoning_effort` IKKE verifisert**: OpenAI-kompat-mappingtabellen (aistudio.google.com/docs/openai) har INGEN egen kolonne for Carbon (kun en generisk «Gemini 4»-kolonne som dekker Argon og Hydrogen, se Hydrogen-raden), så ingen reasoning-parameter sendes for denne id-en — `OPENAI_REASONING_RE`/`OPENAI_ALWAYS_REASONS_RE` i `ai-provider-profile.ts` utelater den bevisst. Modellsiden nevner thinking low/medium/high via den NATIVE Gemini-APIens `thinkingLevel`-felt, men det svarer ikke på OpenAI-kompat-spørsmålet — se åpent spørsmål under. **Live spørsmål med ekte nøkkel gjenstår (Emil).** |
| Gemini | `gemini-4-neon` | 900K (DELT inn+ut-budsjett, som Carbon/Argon/Hydrogen) | **Inn 23.11.2026**, ved siden av Carbon og Hydrogen. Googles egen side (aistudio.google.com/docs/models/gemini-4-neon, sjekket 23.11.2026) kaller den «frontier-level intelligence with fast end-to-end task completion» — ingen «most capable»-superlativ som Carbons egen side bruker om seg selv, så rangert UNDER Carbon i den kuraterte listen. Pris $3/$15 per MTok FLAT (ingen 1.12.2026-økning nevnt), «Ikke tilgjengelig på gratis-nivå»; mellom Hydrogens $1.50/$7.50 og Carbons $2/$10 (→$4/$20 fra 1.12.2026) — verken dominert av Carbon (billigere enn Neon fra 1.12.2026) eller av Hydrogen (antatt sterkere, basert på «frontier-level»-ordlyden) på pris alene, samme mønster som GPT-6.1 Terra mellom Sol og Luna. Samme delte 1 048 576-budsjett som Carbon/Argon/Hydrogen → 900K gulv. Tekst/bilde/video/lyd/PDF inn, KUN tekst ut (kuratert-regel #2 innfridd). **`reasoning_effort` VERIFISERT samme vei som Hydrogen**: OpenAI-kompat-mappingtabellen (aistudio.google.com/docs/openai, sjekket 23.11.2026) har fortsatt en generisk «Gemini 4»-kolonne (low/low/medium/high), og `xhigh`-cellen navngir nå BÅDE `gemini-4-neon` og `gemini-4-hydrogen` — samme bevisstandard som felte Hydrogen inn 16.11.2026. Lagt til `OPENAI_REASONING_RE` og `OPENAI_ALWAYS_REASONS_RE` (`src/shared/ai-provider-profile.ts`) som literal id, ingen `none` (siden: reasoning «cannot be turned off for ... Gemini 4 models»), testet i `test:ai-chat`. **Live spørsmål med ekte nøkkel gjenstår (Emil).** |
| Gemini | `gemini-4-argon` | 900K (DELT inn+ut-budsjett, se merknad) | **Inn 19.10.2026** som NY toppmodell, ikke erstatning — `gemini-3.1-pro-preview` står fortsatt som Preview uten pensjonerings-merknad (ai.google.dev/gemini-api/docs/models/gemini-3.1-pro-preview, sjekket 19.10.2026). Google kaller den «our flagship reasoning model» (ai.google.dev/gemini-api/docs/models/gemini-4-argon, sjekket 19.10.2026): tekst/bilde/video/lyd/PDF inn, KUN tekst ut (bilde- og lydgenerering eksplisitt «not supported») — kuratert-regel #2 innfridd. Kontekst er OPPGITT som «unified input and output token limit»: 1 048 576 totalt, synkron ut 65 536 som standard, inntil 1 048 576 med «long decode» — ANNERLEDES enn resten av Gemini-lineupen, der tallet er ren inn-kapasitet atskilt fra ut. Siden budsjettet er DELT (mer ut spiser av det som er igjen til inn), gulvet til 900K i stedet for å bruke hele 1 048 576 — samme sikkerhetsmargin som GPT-6-familiens inn/ut-situasjon, for å unngå den farlige retningen (kode-verdi OVER reell inn-kapasitet). Pris $2/$10 per MTok ut 30.11.2026, stiger til $4/$20 fra 1.12.2026 (ai.google.dev/gemini-api/docs/pricing, sjekket 19.10.2026); ingen gratis-tier. **`reasoning_effort` VERIFISERT** for akkurat denne id-en: OpenAI-kompat-siden (ai.google.dev/gemini-api/docs/openai, sjekket 19.10.2026) har en mappingtabell med egen kolonne «thinking\_level (Gemini 4 Argon)» — minimal/low→low, medium→medium, high→high, toppnivå-felt i request-body. Ingen `none`-rad for denne kolonnen, og siden sier reasoning «cannot be turned off for Gemini 2.5 Pro or 3 models» — lest som at Argon (en nyere reasoning-modell i samme familie) heller ikke kan slå av. Lagt til i `OPENAI_REASONING_RE` og `OPENAI_ALWAYS_REASONS_RE` (`src/shared/ai-provider-profile.ts`), testet i `test:ai-chat`. De tre andre kolonnene i mappingtabellen («Gemini 3.1 Flash-Lite», «Gemini 3 Flash», «Gemini 2.5») svarer FORTSATT ikke på spørsmålet for `gemini-3.1-pro-preview`/`gemini-3.8-flash`/`gemini-3.5-flash-lite` — ingen av radene er en eksakt match, se åpne spørsmål under. **16.11.2026:** demotert ett hakk av Carbon (se raden over), men FORTSATT aktuell, ingen pensjonering — egen side (aistudio.google.com/docs/models/gemini-4-argon) kaller seg nå «faster responses and lower token spend per turn compared to» Carbon; hint i `ai-models.ts` endret fra «Tyngst» til «Verdi» for å matche. Mappingtabellens Argon-spesifikke kolonne er samtidig BYTTET UT med en generisk «Gemini 4»-kolonne som dekker Argon OG Hydrogen (se Hydrogen-raden) — ingen funksjonell endring for Argon selv (samme low/low/medium/high-mapping, fortsatt intet `none`), kun en kildeombygging; regex-dekningen i koden er uendret for Argon. **Live spørsmål med ekte nøkkel gjenstår (Emil).** |
| Gemini | `gemini-4-hydrogen` | 900K (DELT inn+ut-budsjett, som Argon) | **Inn 16.11.2026** sammen med Carbon — «a stable-version model for everyday coding and agentic workflows» (aistudio.google.com/docs/models/gemini-4-hydrogen, sjekket 16.11.2026). Samme delte 1 048 576-budsjett som Argon/Carbon → 900K gulv. Tekst/bilde/video/lyd/PDF inn, KUN tekst ut (kuratert-regel #2 innfridd). Pris $1.50/$7.50 per MTok inn/ut, FLAT (ingen prisøkning 1.12.2026 nevnt) — billigere enn Argon/Carbons lanseringspris, og med en Free-tier (Argon/Carbon har ingen). **`reasoning_effort` VERIFISERT:** OpenAI-kompat-mappingtabellen (aistudio.google.com/docs/openai, sjekket 16.11.2026) har byttet Argons gamle egen-kolonne ut med en generisk «Gemini 4»-kolonne som dekker BÅDE Argon og Hydrogen — minimal/low→low, medium→medium, high→high, og `xhigh` eksplisitt merket «gemini-4-hydrogen only» (Argon har altså ikke xhigh, men det endrer ikke Argons eksisterende on/off-kode). Ingen `none`-rad, samme «cannot be turned off»-tekst som før → lagt til `OPENAI_REASONING_RE` OG `OPENAI_ALWAYS_REASONS_RE` (`ai-provider-profile.ts`, literal id som Argon, ikke et `gemini-4`-familiemønster — Carbon har ingen kolonne i det hele tatt, se raden over), testet i `test:ai-chat`. **Ute av menyen 21.12.2026** (erstattet av Gemini Helium, se raden under) — bærer selv INGEN pensjonerings-merknad («Stable», sjekket samme dag), beholdt i `MODEL_CONTEXT_TOKENS` og begge regex for et lagret valg. **Live spørsmål med ekte nøkkel gjenstår (Emil).** |
| Gemini | `gemini-helium` | 900K (DELT inn+ut-budsjett, som Carbon/Argon/Neon) | **Inn 21.12.2026, erstatter `gemini-4-hydrogen` i samme slot** — Googles migreringsside sier rett ut «Gemini Helium succeeds Gemini Hydrogen for high-volume workloads, parallel subagents, computer use, coding» (aistudio.google.com/docs/whats-new-gemini-helium, sjekket 21.12.2026). Modellens egen side (aistudio.google.com/docs/models/gemini-helium) kaller den «best-in-class intelligence with speed and efficiency for high-volume workloads» — ingen «most capable»-superlativ (det er fortsatt Carbons), rangert som Hydrogens direkte etterfølger. Samme delte 1 048 576-budsjett som Carbon/Argon/Neon → 900K gulv. Tekst/bilde/video/lyd/PDF inn, KUN tekst ut (kuratert-regel #2 innfridd). Pris IDENTISK med Hydrogen: $1.50/$7.50 per MTok inn/ut, med samme gratis-tier (aistudio.google.com/docs/pricing, sjekket 21.12.2026) — ingen prisendring ved byttet. **`reasoning_effort` VERIFISERT, STERKERE enn Hydrogen/Neon:** mappingtabellen (aistudio.google.com/docs/openai, sjekket 21.12.2026) har fått en ny `minimal`-rad der `gemini-helium` er den ENESTE Gemini 4-modellen som ikke 400'er på den («Not supported» ellers), og `xhigh`-cellen navngir nå Helium sammen med Neon og Hydrogen. Ingen `none`-rad, samme «cannot be turned off for ... Gemini 4 models»-ordlyd. Lagt til `OPENAI_REASONING_RE`, `OPENAI_ALWAYS_REASONS_RE` og `XHIGH_AT.gemini` (`ai-provider-profile.ts`) som literal id, testet i `test:ai-chat`. Vårt nivå-skjema har ingen egen «minimal»-knapp, så den nye raden endrer ikke hvilke nivåer menyen tilbyr. **Live spørsmål med ekte nøkkel gjenstår (Emil, MAINTENANCE.md rad 2).** |
| Gemini | `gemini-3.1-pro-preview` | 1M | Flaggskip (Preview — id-en KAN rotere ved GA, sjekk ved neste review; fortsatt Preview 31.8.2026 (ai.google.dev/gemini-api/docs/models/gemini-3.1-pro-preview: 1 048 576 inn / 65 536 ut, text+image+video+audio+PDF → text), «Gemini 3.5 Pro»-lansering fortsatt forsinket ifølge presseomtale 13.8.2026) |
| Gemini | `gemini-3.8-flash` | 1M (1 048 576 dokumentert, gulvet på 1_000_000 som ellers i katalogen) | **Byttet inn 7.9.2026, erstatter `gemini-3.7-flash`** — lansert rundt 4.9.2026, tre uker etter 3.7 Flash (ai.google.dev/gemini-api/docs/models, /gemini-3.8-flash). Modellkortet bekrefter input tekst/bilde/video/lyd/PDF, output kun tekst — kuratert-regel #2 innfridd. Samme pris som 3.7 hadde: $0.75/$3.75 per MTok inn/ut ut 2026, stiger til $1.50/$7.50 fra 1.1.2027 (ai.google.dev/gemini-api/docs/pricing, sjekket 7.9.2026). Modellsiden nevner egen `thinkingLevel: low/medium/high`, men det er den native Gemini-APIens felt, ikke `reasoning_effort` på OpenAI-kompat-laget vi faktisk bruker — svarer ikke på det åpne reasoning-mapping-spørsmålet under. `gemini-3.7-flash` fortsatt tilgjengelig som «previous-generation», ikke pensjonert |
| Gemini | `gemini-3.5-flash-lite` | ukjent → gulv | GA, billigst ($0.30/$2.50) |
| xAI | `grok-4.7` | 500K | **Byttet inn 26.9.2026, erstatter `grok-4.6`** — lansert 21.9.2026 (marktechpost.com/2026/09/21/spacexai-releases-grok-4-7; docs.x.ai/developers/models kaller den «the most capable model we've built»). docs.x.ai/developers/models/grok-4.7: «text, image → text», 500K kontekst, samme pris som 4.6 ($2/$6, $4/$12 over 200K prompt). `reasoning_effort` low/medium/high (default)/xhigh DOKUMENTERT → med i OPENAI_REASONING_RE. **«Reasoning cannot be disabled»** (docs.x.ai/developers/model-capabilities/text/reasoning, gjelder 4.5/4.6/4.7) → med i OPENAI_ALWAYS_REASONS_RE, «Av» sender `low` |
| xAI | `grok-4.6` | 500K | Ute av menyen 26.9.2026 (erstattet av 4.7); beholdt i `MODEL_CONTEXT_TOKENS` og begge regexene for lagrede valg. Det åpne spørsmålet om 4.5/4.6s av-verdi er LUKKET samme dag: reasoning kan ikke slås av, så `none` var aldri en gyldig verdi |
| xAI | `grok-4.3` | 1M | Standard-tier ($1.25/$2.50). **`reasoning_effort` VERIFISERT 9.11.2026** (docs.x.ai/developers/models/grok-4.3, egen modellside): «Reasoning efforts (supported): none, low, medium, high, xhigh», default `low` — lukker et åpent spørsmål fra 17.8.2026. Den generelle reasoning-kapabilitetssiden (/developers/model-capabilities/text/reasoning) nevner fortsatt ikke 4.3 i det hele tatt (kun 4.5/4.6/4.7 og multi-agent-varianten), som er hvorfor dette sto åpent så lenge — modellens egen side, samme mal som grok-4.7s (kryssjekket samme dag: 4.7 viser «low, medium, high, xhigh» UTEN `none`, stemmer med alt annet vi vet om 4.7), avgjør det. I motsetning til 4.5–4.7 tar 4.3 `none` → lagt til `OPENAI_REASONING_RE` (`ai-provider-profile.ts`), IKKE i `OPENAI_ALWAYS_REASONS_RE` — «Av» sender `none` i ÉN forespørsel. Testet i `test:ai-chat`. **Live spørsmål med ekte nøkkel gjenstår (Emil).** |
| Mistral | `mistral-large-4` | 500K (GULV: model-card docs.mistral.ai/models/mistral-large-4-0.md oppgir 1M, OpenRouter 524 288 — ingen av dem /v1/models eller changelog, så gulvet ligger under begge) | **Inn 2.11.2026** øverst (Public Preview siden 6.10.2026, versjon 26.10). API-id-tvetydigheten lukket: eierens /v1/models lister BÅDE `mistral-large-4` og `mistral-large-4-0`, og `mistral-large-4` svarte — test:live 9/9 (svar 5,4 s, sitat, dokumentet brukt, bildet lest «Rød», spansk på spansk, tenkedeltaer etter 0,7 s). Bildesjekken som felte Large 3 er altså bestått. Tekst+bilde inn, «reasoning and text» ut. $0.70/$2.10, cached $0.07. `reasoning_effort` fortsatt udokumentert → IKKE i `MISTRAL_REASONING_RE`, ingen parameter sendes (Large 3 avviste den med 400); den resonnerer selv, «Av» slår det ikke av. **Gjensjekket 7.12.2026:** docs.mistral.ai/models/mistral-large-4-0.md bærer nå badge «GA», ikke lenger «Public Preview». Siden navngir fortsatt kun `mistral-large-4-0`, ikke `mistral-large-4` — samme kilde-tvetydighet som 19.10/2.11-rundene — men test:live 2.11.2026s direkte sonde mot eierens /v1/models (som listet BEGGE id-er og fikk svar fra `mistral-large-4`) er en sterkere kilde enn ordlyden på denne siden, så id-en i koden er uendret. `reasoning_effort` fortsatt udokumentert på modellkortet |
| Mistral | `mistral-5-flash` | 500K (GULV: modellkortet sier 1M) | **Inn 22.12.2026** (Public Preview), mellomsjiktet. $0.21/$0.60. Tekst+bilde inn, test:live 9/9. Ingen `reasoning_effort` dokumentert → ingen parameter sendes |
| Mistral | `mistral-5-nano` | 500K (GULV: modellkortet sier 1M) | **Inn 22.12.2026** (Public Preview), tok den raske plassen fra `ministral-14b-2512` (lagrede valg består). $0.105/$0.30. test:live 9/9. Ingen `reasoning_effort` dokumentert |
| Mistral | ~~`mistral-medium-2604`~~ | 256K (model-card docs.mistral.ai/models/model-cards/mistral-medium-3-5-26-04, verifisert 13.8.2026; **id-en rettet 5.10.2026**, se review) | **UT av menyen 2.11.2026** — docs.mistral.ai/models/mistral-medium-3-5-26-04 har fått en pensjonerings-merknad ordrett «This model is deprecated. Use Mistral Large 4 for new integrations.», deprecation-dato 31.10.2026 (allerede passert), retirement 30.4.2027 (datoene fra den samlede oversikten, docs.mistral.ai/getting-started/models). docs.mistral.ai/inference/model-lifecycle bekrefter at en deprecated modell fortsatt svarer fram til retirement — samme mønster som Anthropics «Legacy models». Beholdt i `MODEL_CONTEXT_TOKENS` og `MISTRAL_REASONING_RE`/`MISTRAL_BLIND_WHEN_REASONING_RE` for et lagret valg. `reasoning_effort` high/none fortsatt dokumentert (docs.mistral.ai/capabilities/reasoning). Alias `mistral-medium-latest`/`mistral-medium-3-5` |
| Mistral | `ministral-14b-2512` | 256K (model-card docs.mistral.ai/models/model-cards/ministral-3-14b-25-12, lest 5.10.2026) | **Inn 5.10.2026** som rask modell: test:live 7/7 (svar 1,1 s, sitat, bildet lest «Rød.»), ingen reasoning_effort (ikke dokumentert, ikke sendt). $0.2/$0.2. Alias `ministral-14b-latest`. Apache 2.0 |
| Mistral | ~~`mistral-small-2603`~~ | — (utenfor koden; vinduet står i model-card) | **IKKE kuratert** fra 5.10.2026 (var inne noen timer samme dag): blind for bilder under `reasoning_effort: "high"`, og under `none` kalte den et rødt kvadrat «et blankt dokument» med assistentens systemprompt — test:live 6/7 to ganger. `MISTRAL_REASONING_RE`/`MISTRAL_BLIND_WHEN_REASONING_RE` dekker den fortsatt for et lagret/skrevet valg. $0.15/$0.6 |
| Mistral | ~~`mistral-large-2512`~~ | — (utenfor koden; vinduet står i model-card) | **IKKE kuratert** fra 5.10.2026: finnes (changelog 12.2025). Først 403 `tier_not_allowed` på eierens gratisnivå; etter at pay-as-you-go ble aktivert samme dag svarer den, men **blind for bilder**: test:live 6/7, og direkte sonder kalte et rødt kvadrat «Hvitt» i fem av seks forsøk (også uten tenkeparametre; assistentens prompt ga i tillegg «ingen farge, dokumentet har ingen visuelle elementer»). Sitat og dokumentbruk fungerer (1,5 s). Avviser `reasoning_effort` med 400 «not enabled for this model» (kode 3051) — riktig at vi ikke sender den. $0.5/$1.5, 256k. Domineres av Medium 3.5 på bildelesing, så den er ute etter Emils regel om state of the art (5.10.2026) |
| Groq | `openai/gpt-oss-120b` | 131K | Production-tier; Llama-parene (`llama-3.1-8b-instant`, `llama-3.3-70b-versatile`) deprecated **16.8.2026, bekreftet på nytt 24.8.2026** (console.groq.com/docs/deprecations — datoen fra 17.8-runden holder, forrige notat om 17.6.2026 var feil kilde/lesing; begge Llama-idene er uansett utenfor vår kuraterte liste, så ingen kodeendring). `reasoning_effort` low/medium/high **bekreftet 17.8.2026** (console.groq.com/docs/reasoning: «only supported by GPT-OSS 20B and GPT-OSS 120B») → lagt til i OPENAI_REASONING_RE. «Av»: kun low/medium/high er gyldig (lukket 31.8.2026, se åpne spørsmål) → med i OPENAI_ALWAYS_REASONS_RE fra 26.9.2026, «Av» sender `low` |
| Groq | `openai/gpt-oss-20b` | 131K | Production-tier, rask — samme reasoning_effort-bekreftelse som 120b |

Grok 4.5 (`grok-4.5`) er ikke lenger i den kuraterte listen, men står fortsatt
i `MODEL_CONTEXT_TOKENS` og `OPENAI_REASONING_RE` (ai-provider-profile.ts) slik
at brukere som allerede har den valgt ikke mister kontekstestimat eller
tenkeinnsats-styring. Det samme gjelder nå `gemini-3.6-flash` OG
`gemini-3.7-flash` i `MODEL_CONTEXT_TOKENS` etter byttene til hhv. 3.7 og 3.8
Flash.

Åpne spørsmål til neste review (svar med kilde + dato når de lukkes):
- **Mistral 5 Nano og Mistral 5 Flash, sett 21.12.2026, IKKE vurdert.**
  docs.mistral.ai/getting-started/models lister dem øverst i
  generalist-gruppen («open-weight MoE for high-volume, low-latency reasoning
  and agents» / «for agentic and coding workloads»), ved siden av Large 4 og
  Ministral 3 14B. Siden gir verken en API-id, et kontekstvindu, pris eller
  bilde-input-status for noen av de to — ikke nok til å vurdere dem mot
  kuratert-regel #2 (bilde inn, kun tekst ut) uten å gjette, samme disiplin
  som felte Mistral Large 4 utenfor menyen i 12.8–2.11-rundene til en
  bekreftet id fantes. Sjekk hver sin model-card-side ved neste anledning
  (docs.mistral.ai/models/mistral-5-nano*/mistral-5-flash*, eller den
  tilsvarende slug-en) eller en direkte `/v1/models`-sonde med nøkkel, før
  noen av dem legges til.
- ~~Finnes det et prishopp over 272K input-tokens hos OpenAI?~~ **Lukket
  17.8.2026** — bekreftet førstepartskilde, se § OpenAI gpt-5.6 over. Det er
  en PRIS-terskel, ikke en kapasitetsterskel, så `MODEL_CONTEXT_TOKENS` er
  uendret; om appen bør kutte til utdrag tidligere enn 922K av rene
  kostnadshensyn er en produktbeslutning, ikke en korrekthetsrettelse — flagg
  til Emil, gjør det ikke selv.
- ~~Gemini: ai.google.dev/gemini-api/docs/openai har en reasoning_effort→
  thinking_level/-budget-tabell, men radene er ikke våre eksakte kuraterte
  id-er~~ **Delvis lukket 19.10.2026, videre delvis lukket 16.11.2026** —
  tabellen (sjekket 13.8.2026, gjensjekket 17.8.2026, 24.8.2026, 7.9.2026,
  12.10.2026, 19.10.2026 og 16.11.2026, nå på aistudio.google.com/docs/openai
  etter at ai.google.dev/gemini-api/docs/openai begynte å redirigere dit
  9.11.2026) hadde fram til 19.10-runden fire kolonner «Gemini 3.1 Pro / 3.1
  Flash-Lite / 3 Flash / 2.5», ingen eksakt match for noen kuratert id; 19.10
  byttet «Gemini 3.1 Pro»-kolonnen ut med «Gemini 4 Argon», en eksakt match.
  **16.11.2026:** den Argon-spesifikke kolonnen er nå SELV byttet ut med en
  generisk «Gemini 4»-kolonne som dekker BÅDE `gemini-4-argon` og den nylig
  kuraterte `gemini-4-hydrogen` (med `xhigh` eksplisitt merket kun for
  Hydrogen) — begge lagt til `OPENAI_REASONING_RE`/`OPENAI_ALWAYS_REASONS_RE`
  som literal-id-er (se § Hostede kompat-tjenester). `gemini-4-carbon`,
  lagt til kuratert liste samme dag, har INGEN kolonne i det hele tatt — ny,
  egen åpen linje under. **Fortsatt ÅPENT** for de tre eldre kuraterte
  id-ene: `gemini-3.1-pro-preview` (ikke i tabellen i det hele tatt, selv om
  selve modellen fortsatt er Preview og ikke pensjonert), `gemini-3.8-flash`
  (nærmeste kolonne «Gemini 3 Flash», siden sier ikke de er samme familie) og
  `gemini-3.5-flash-lite` (nærmeste kolonne «Gemini 3.1 Flash-Lite», samme
  forbehold). Ingen av de tre er lagt til regexen — for tynn/uverifisert
  dekning til å stole på for hele effort-spekteret vi trenger, og «Av» ville
  vært et gjett uansett id.
- **Gemini 4 Argon, formelt pensjonert 7.12.2026.**
  aistudio.google.com/docs/models/gemini-4-argon (sjekket 7.12.2026) har fått
  en pensjoneringsmerknad: «Gemini 4 Argon (`gemini-4-argon`) is deprecated…
  Effective December 15, 2026, it will no longer be available to select in
  Google AI Studio… API requests to `gemini-4-argon` will automatically
  route to» Carbon — bekreftet likelydende på prissiden
  (aistudio.google.com/docs/pricing: «Effective December 15, 2026, requests
  to gemini-4-argon route to Carbon and bill at Carbon rates»). Argon var
  allerede ute av den kuraterte listen (fjernet 17.11.2026, se raden over);
  ingen kodeendring — `gemini-4-argon`s 900K-gulv i `MODEL_CONTEXT_TOKENS`
  holder uansett, siden Carbon deler akkurat samme budsjett/gulv, og et
  lagret Argon-valg fortsetter å virke, bare svart av Carbon bak kulissene
  fra og med 15.12.2026. Notert her i tilfelle en fremtidig degrade-net-logg
  eller test:live-kjøring nevner Carbon for noen som faktisk valgte Argon.
- **Gemini 4 Carbon, nytt 16.11.2026, `reasoning_effort` UVERIFISERT.**
  Modellen selv (aistudio.google.com/docs/models/gemini-4-carbon) nevner
  thinking low/medium/high, men gjennom den NATIVE Gemini-APIens
  `thinkingLevel`-felt — ikke OpenAI-kompat-laget vi faktisk bruker.
  Mappingtabellen på aistudio.google.com/docs/openai har ingen kolonne for
  Carbon i det hele tatt (kun den generiske «Gemini 4»-kolonnen, som
  teksten selv sier dekker Argon og Hydrogen — ikke Carbon ved navn). Lagt
  til kuratert liste UTEN reasoning-parameter sendt (samme mønster som
  `mistral-large-4`: modellen reasonerer på egen hånd, «Av» endrer ingenting)
  — sjekk mappingtabellen på nytt ved neste review, og legg til en literal
  `gemini-4-carbon`-oppføring i begge regex-ene i `ai-provider-profile.ts`
  først når den får sin egen kolonne eller et eksplisitt navngitt avsnitt.
  **Gjensjekket 23.11.2026** (aistudio.google.com/docs/openai, samme dag som
  Gemini 4 Neon ble lagt til — se tabellen over): FORTSATT ingen kolonne eller
  navngitt avsnitt for `gemini-4-carbon` noe sted på siden; prosaen rundt
  tabellen navngir ingen modell-id-er i det hele tatt (kun kolonneoverskrifter
  og tabellcellene selv), og `xhigh`-cellen navngir nå to id-er
  (`gemini-4-neon`, `gemini-4-hydrogen`) men fortsatt ikke Carbon. Ingen
  fremgang; fortsatt utenfor `OPENAI_REASONING_RE`/`OPENAI_ALWAYS_REASONS_RE`.
  **Gjensjekket 7.12.2026** (aistudio.google.com/docs/openai): samme status
  — fortsatt bare den generiske «Gemini 4»-kolonnen, `xhigh`-cellen navngir
  fortsatt kun Neon og Hydrogen, ingen prosa andre steder på siden navngir
  noen modell-id i det hele tatt. Ingen fremgang.
- **Gemini 3.1 Pro Preview, fortjener den fortsatt plassen ved siden av tre
  Gemini 4-modeller? Prisen er nå på bordet (etterspurt av Emil 17.11.2026).**
  aistudio.google.com/docs/pricing (sjekket 23.11.2026): `gemini-3.1-pro-preview`
  koster $2/$12 per MTok inn/ut for prompter opptil 200K, $4/$18 over — dyrere
  enn Carbons $2/$10 (→$4/$20 fra 1.12.2026) på UTGANG ved enhver promptlengde,
  og Carbons egen side kaller seg «most capable reasoning model» uten at
  3.1 Pro Previews side (aistudio.google.com/docs/models/gemini-3.1-pro-preview,
  sjekket samme dag) hevder noe tilsvarende om seg selv («Built to refine the
  performance and reliability of the Gemini 3 Pro series») — på pris og
  markedsført styrke alene ser den ut til å være dominert av Carbon, samme
  mønster som felte Argon 17.11.2026. **Men:** 3.1 Pro Preview har et
  ATSKILT inn/ut-budsjett (1 048 576 inn / 65 536 ut hver for seg, bekreftet på
  modellsiden) der Carbon/Neon/Hydrogen deler ett 1 048 576-budsjett mellom inn
  og ut — en reell forskjell for et langt dokument med et langt svar, der
  Carbons DELTE budsjett (900K-gulvet) kan bli trangere enn 3.1 Pro Previews
  rendyrkede 1M inn-kapasitet. Det er ikke en akse «state of the art»-regelen
  («slått eller tangert på HVER akse») uten videre kan avgjøre uten å gjette på
  hvor mye den atskilte budsjett-strukturen faktisk er verdt i praksis — en
  produktavveining, ikke en korrekthetsrettelse. **Ikke fjernet denne runden;
  lagt fram for Emil med tallene over** i stedet for å gjette, slik
  kuratert-kun-regelen krever for judgment-kall av denne typen (samme
  tilbakeholdenhet som Mistral Large 4s manglende «Anbefalt»-hint 2.11.2026).
  **Gjensjekket 7.12.2026** (aistudio.google.com/docs/models/gemini-3.1-pro-preview):
  fortsatt badge «Preview», ingen GA-merknad eller omdøping — grunnlaget for
  Emils avveining er uendret, fortsatt ikke avgjort her.
- ~~Groq: nevner reasoning_effort for gpt-oss-120b/20b i det hele tatt?~~
  **Lukket 31.8.2026** (delvis lukket 17.8.2026) — console.groq.com/docs/reasoning
  bekrefter low/medium/high for begge (se tabellen over); lagt til
  OPENAI_REASONING_RE. Samme side svarer nå også på «none»-spørsmålet
  eksplisitt: GPT-OSS 120B/20B støtter **kun** low/medium/high — «none» er
  reservert for Qwen 3.6/3.8-modellene Groq også hoster, ikke for gpt-oss.
  Det er altså en bekreftet FEILVERDI, ikke lenger en udokumentert gjetning:
  når tenkeinnsats settes til «Av» sender `openAiEffort()`
  (`src/shared/ai-chat.ts`) i dag `reasoning_effort: "none"` for gpt-oss
  (samme heuristikk som grok-4.5/4.6), Groq avviser den, og
  degrade-on-400-nettet fanger den og prøver på nytt uten parameteren —
  samme oppførsel brukeren ser i dag, ingen regresjon. Ingen kodeendring
  gjort her (retten til å hoppe over å sende reasoning_effort i det hele
  tatt når nivå=Av for gpt-oss er en heuristikk-finpuss, ikke en
  korrekthetsrettelse — flagg til Emil om ønskelig, ikke gjort i denne
  runden).
  **Rettet 26.9.2026:** gpt-oss står nå i `OPENAI_ALWAYS_REASONS_RE`, så
  «Av» sender `low` i stedet for `none` — samme ærlige mapping som Astra og
  grok 4.5–4.7, og én forespørsel i stedet for 400 + retry.
- ~~Opus 5.5 og server-side fallback?~~ **Lukket 27.9.2026** — se
  «Standardmodeller og fallback» under.
- ~~Mistral: ingen `-latest`-alias funnet for medium-3-5/large-3/small-4~~
  **Lukket 5.10.2026** — aliasene finnes (`mistral-medium-latest`,
  `mistral-small-latest` i /v1/models), og det vi hadde lest som id-er var
  dokumentasjonens URL-slugs; se review 2026-10-05. Historikk: sjekket
  13.8.2026, gjensjekket 17.8.2026 og 24.8.2026 — uendret. Kontekstvinduene er nå verifisert (se tabellen), så denne delen av
  spørsmålet er lukket; alias-delen forblir åpen i den forstand at et
  fremtidig alias ikke er utelukket, bare ikke observert. Sett på samme side
  24.8.2026, men IKKE relevant for vår liste: en Ministral 3-serie (14B/8B/3B)
  og Zhipus «Z.ai GLM 5.2» (tredjeparts open-weight, hostet i Mistrals
  katalog, oppgitt 1M kontekst) — ingen av dem er Mistrals eget
  flaggskip-spor, og verken bilde-input eller chat-kvalitet er vurdert for
  dem; utenfor kuratert-kun-regelen inntil noen faktisk trenger dem.
- **xAI Grok 4.20, fortsatt IKKE lagt til.** Nytt 24.8.2026, oppdatert
  31.8.2026 (docs.x.ai/developers/models,
  docs.x.ai/developers/models/grok-4.20-0309-reasoning,
  docs.x.ai/developers/model-capabilities/text/reasoning). De tre id-ene
  (`grok-4.20-0309-reasoning`/`-non-reasoning`/`-multi-agent-0309`, 1M
  kontekst hver) har nå egne dokumenterte modellsider uten beta-suffiks i
  selve id-en, og `grok-4.20-0309-reasoning`s side bekrefter bilde-input
  («text, image → text», output kun tekst — kuratert-regel #2 ville vært
  innfridd) og posisjonerer familien som «industry-leading speed and
  agentic tool calling», ikke generell chat. Om alias som `grok-4.20-beta`
  fortsatt eksisterer ved siden av kunne ikke bekreftes entydig denne
  runden (sprikende svar); sjekk igjen neste review.

  **Viktig funn 31.8.2026:** reasoning-siden dokumenterer INGEN
  `reasoning_effort` for `grok-4.20-0309-reasoning` selv — kun for
  `grok-4.20-multi-agent`, og der betyr `reasoning.effort` noe helt annet
  enn på resten av lineupen: den styrer **hvor mange agenter samarbeider**
  om forespørselen, ikke tenkedybde. Å legge `grok-4.20-multi-agent` inn med
  vår vanlige effort-heuristikk ville altså sendt riktig parameternavn med
  fullstendig feil betydning — nøyaktig den typen gjetning
  kuratert-kun-regelen finnes for å hindre. Fortsatt et åpent spørsmål:
  sjekk ved neste review om id-ene har rotet helt ut av beta, om
  `-0309-reasoning` får en dokumentert reasoning_effort, og om
  multi-agent-varianten i det hele tatt hører hjemme i en chat-modell-meny
  (svaret er trolig nei, den er et agentisk verktøy). Samtidig sett:
  `grok-build-0.1` (kodingsspesifikt agent-verktøy, 256K kontekst, samme
  pristerskel-mønster) — ikke et generelt chat-produkt og bilde-input er
  udokumentert, så den er utenfor scope uavhengig av beta-status.

  **Gjensjekket 7.9.2026** (docs.x.ai/developers/models,
  docs.x.ai/developers/models/grok-4.20-0309-reasoning): samme status som
  31.8.2026 — konteksten (1M) og modaliteten (bilde inn, kun tekst ut) er
  uendret, siden nevner fortsatt ingen `reasoning_effort` for
  `-0309-reasoning` selv, og beta-alias (`grok-4.20-beta-*`) ser fortsatt ut
  til å eksistere ved siden av de «rene» id-ene uten at kilden er entydig om
  hvorvidt de er synonyme eller et eget spor. Fortsatt utenfor kuratert-kun-
  regelen; ingen fremgang siden forrige runde utover at statusen holder seg
  stabil.

  **Gjensjekket 12.10.2026** (docs.x.ai/developers/models/grok-4.20-0309-reasoning,
  docs.x.ai/developers/model-capabilities/text/reasoning): fortsatt samme
  status — 1M kontekst, «text, image → text» bekreftet, ingen
  `reasoning_effort` dokumentert for `-0309-reasoning` selv. Reasoning-siden
  nevner nå eksplisitt grok-4.7/4.6/4.5 (low/medium/high/xhigh, «reasoning
  cannot be disabled», default `high`) men sier ingenting om `grok-4.3` eller
  noen `grok-4.20`-id utover multi-agent-tolkningen fra 31.8.2026. Ingen
  fremgang; fortsatt utenfor kuratert-kun-regelen.

  **Gjensjekket 19.10.2026** (docs.x.ai/developers/models,
  /developers/model-capabilities/text/reasoning): docs.x.ai/developers/models'
  PRISTABELL lister nå `grok-4.20-0309-reasoning`, `grok-4.20-0309-non-reasoning`
  og `grok-4.20-multi-agent-0309` UTEN beta-merke eller -suffiks (samt
  `grok-build-0.1`) — et mulig tegn på at de har forlatt beta, men siden gir
  ingen dato og reasoning-siden dekker FORTSATT ikke `-0309-reasoning` eller
  `-0309-non-reasoning` med en `reasoning_effort`-verdiliste; kun
  multi-agent-tolkningen (agent-antall, ikke tenkedybde) er dokumentert. Ingen
  fremgang på selve spørsmålet; fortsatt utenfor kuratert-kun-regelen.

  **Gjensjekket 7.12.2026 — kildene har flyttet.** docs.x.ai/developers/…
  301-redirecter nå til docs.grok.com/developers/… (samme sti, nytt
  vertsdomene; kildelisten i `docs/MODEL-UPDATE.md` er oppdatert til
  docs.grok.com i samme endring som denne). Innholdet selv er uendret:
  `grok-4.20-0309-reasoning`s egen side (docs.grok.com/developers/models/…)
  bekrefter fortsatt bilde-input («text, image → text») og dokumenterer
  fortsatt INGEN `reasoning_effort`-verdiliste (kun «Reasoning: Yes»);
  beta-aliaser (`grok-4.20-beta-0309-reasoning`,
  `grok-4.20-experimental-beta-0304`) eksisterer fortsatt ved siden av de
  «rene» id-ene. Ingen fremgang; fortsatt utenfor kuratert-kun-regelen.

  **Gjensjekket 15.12.2026** (docs.grok.com/developers/models/grok-4.20-0309-reasoning):
  samme status igjen — bilde-input bekreftet, fortsatt INGEN
  `reasoning_effort`-verdiliste (kun «Reasoning: Yes»), beta-aliaser fortsatt
  ved siden av de rene id-ene. Ingen fremgang; fortsatt utenfor
  kuratert-kun-regelen.
- ~~xAI Grok 4.3, effort-støtte UVERIFISERT~~ **Lukket 9.11.2026** — se §
  Hostede kompat-tjenester-tabellen over. Den generelle reasoning-siden
  (docs.x.ai/developers/model-capabilities/text/reasoning) sjekket 12.10/
  19.10/9.11.2026 nevner fortsatt aldri 4.3 — modellens EGEN side
  (docs.x.ai/developers/models/grok-4.3) er det som svarer. Lærdom for neste
  review: xAI dokumenterer reasoning per modell på to steder som ikke alltid
  er i synk; sjekk begge før en id går i «uverifisert»-bøtta.

  **7.12.2026: lærdommen traff igjen, motsatt vei.** Den generelle
  reasoning-siden (nå docs.grok.com/developers/model-capabilities/text/reasoning)
  nevner `grok-4.3` ved navn for FØRSTE gang, men med en TRANGERE verdiliste
  enn det vi har kodet: `none`, `low` (default), `medium` — ingen `high`
  eller `xhigh`. Modellens EGEN side (docs.grok.com/developers/models/grok-4.3,
  sjekket samme dag) sier fortsatt ordrett «none, low, medium, high, xhigh»,
  default `low`, uendret fra 9.11.2026. Lest som samme kilde-uoverensstemmelse
  som før — den mer spesifikke, nyere egen-modellsiden vinner, så
  `grok-4.3` er uendret i `OPENAI_REASONING_RE` med hele verdilisten. Ingen
  kodeendring; notert i tilfelle den generelle sidens trangere liste er en
  forvarsel om en reell innstramming som ikke har nådd modellsiden ennå —
  sjekk begge igjen neste review.

  **Gjensjekket 15.12.2026:** samme uoverensstemmelse, uendret på begge sider
  — generell reasoning-side fortsatt `none, low, medium` uten `high`/`xhigh`,
  modellens egen side fortsatt hele verdilisten med default `low`. Ingen
  fremgang i noen retning; ingen kodeendring.
- **Haiku 5.5: moderne web-søk-verktøy (`web_search_20260209`), nytt
  2026-10-12.** web-search-tool-siden sier bare «Dynamic filtering is
  available with Claude 4.6 and later models» uten en per-modell-liste, og
  tool-reference-siden («For model support, see each tool's page») sender
  tilbake til akkurat den setningen — ingen av dem bekrefter eller avkrefter
  Haiku-familien spesifikt. `anthropicWebSearchTool`s `modern`-regex
  (`src/shared/ai-chat.ts`) kjenner ikke `haiku` fra før (begrunnelse i koden:
  «Haiku and older models only accept the basic variant», aldri sjekket mot en
  kilde som nevner Haiku 5.5 ved navn). Haiku 5.5 bruker derfor fortsatt
  `web_search_20250305` her — virker, bare uten dynamisk filtrering. Sjekk
  Models API-feltet `capabilities.server_tools.web_search.supported` mot en
  ekte Haiku 5.5-respons ved neste anledning (Emil, med nøkkel) i stedet for å
  gjette fra en generisk policy-setning.

  **Gjensjekket 16.11.2026:** web-search-tool-siden dokumenterer nå SELV
  nøyaktig dette feltet («To check whether a model accepts web search before
  you send a request, read its `capabilities.server_tools.web_search.supported`
  value from the Models API») — tidligere var dette bare en antakelse i denne
  notatfilen, nå er det en dokumentert, konkret verifiseringsvei. Sidens egen
  `supportedModels`-frontmatter (en maskinlesbar liste, trolig til noe annet
  enn akkurat denne versjons-distinksjonen) nevner verken `claude-haiku-5-5`
  eller den udaterte `claude-haiku-4-5` (kun `claude-haiku-4-5-20251001`) —
  for tvetydig til å telle som et svar på dynamisk filtrering spesifikt.
  Fortsatt åpent; Emils keyed sjekk er fortsatt det som lukker det, nå mot et
  felt dokumentasjonen selv peker til.
- **Mistral Large 4, nytt 6.10.2026, IKKE kuratert.** docs.mistral.ai/
  getting-started/models (sjekket 12.10.2026) lister `mistral-large-4-0`
  øverst i generalist-gruppen, «Public Preview»; en egen model-card-side
  (slug `mistral-large-4-0` i noen lenker, «mistral-large-4+1» i selve
  sideteksten — API-ID-en er altså TVETYDIG på denne kilden alene, nøyaktig
  den fellen 12.8-runden gikk i med URL-slugs vs. ekte `/v1/models`-id-er, se
  review 2026-10-05 over) oppgir 1M kontekst og en «1.6B vision encoder» —
  altså trolig bilde-input, men siden sier ikke eksplisitt at output er KUN
  tekst, og `reasoning_effort` er udokumentert (et reasoning-ikon uten
  verdiliste). Mistral Large 3 ble dominert av Medium 3.5 og endte utenfor
  kuratert-kun-regelen fordi den var blind for bilder (se review 2026-10-05)
  — samme bildesjekk MÅ gjøres for Large 4 før den kan vurderes, og det
  krever enten en bekreftet API-id fra `/v1/models` eller en direkte sonde med
  nøkkel. Ikke gjort her (ingen nøkkel i miljøet). La den stå som åpent
  spørsmål; ikke gjett API-id-en og ikke anta bilde-støtte fra «vision
  encoder»-ordlyden alene.

  **Gjensjekket 19.10.2026** (docs.mistral.ai/models/mistral-large-4-0.md):
  siden navngir modellen BÅDE `mistral-large-4` og `mistral-large-4-0` uten å
  si hvilken en chat completion-forespørsel skal bruke — API-ID-en er altså
  FORTSATT tvetydig på denne kilden alene, samme felle som før. Fortsatt
  Public Preview (lansert 6.10.2026). Nytt denne runden: siden bekrefter bilde
  som input-modalitet eksplisitt (ikke bare «vision encoder»-ordlyden), og at
  output er «Reasoning and text» — altså ikke bilde/lyd, kuratert-regel #2
  ville trolig vært innfridd på MODALITET alene. `reasoning_effort` fortsatt
  udokumentert på denne siden. Kontekst sprikende mellom kilder: Mistrals
  egen side oppgir 1M, en tredjepartskilde (OpenRouter) oppgir 524 288 — ingen
  av dem er `/v1/models` eller en changelog, så ingen er den typen kilde
  2026-10-05-runden lærte å kreve. Pris (salgspris) $0.68/$2.09 per MTok
  inn/ut. Fortsatt ikke kuratert: verken API-id, kontekst eller
  reasoning_effort-oppførsel er verifisert godt nok til å legge den inn uten
  å gjette, og bildesjekken (Large 3s fall) er ikke gjort for Large 4. Krever
  en bekreftet `/v1/models`-id eller en direkte sonde med nøkkel ved neste
  anledning.

Ukentlig review 2026-09-07 (platform.claude.com/docs/en/models/overview,
developers.openai.com/api/docs/models, ai.google.dev/gemini-api/docs/models,
docs.x.ai/developers/models, docs.mistral.ai/getting-started/models,
console.groq.com/docs/models og /docs/deprecations, alle sjekket samme dag):

- **Anthropic:** tabellen over stemmer ord for ord (Fable 5.1/Opus 5/Sonnet
  5/Haiku 4.5, samme priser, samme kontekst, samme «Legacy models»-liste).
  Ingen endring.
- **OpenAI:** GPT-6 Astra + 5.6-trioen uendret — samme id-er, kontekst
  (1,05M/922K input) og reasoning-verdier (Astra low..max uten `none`; Sol/
  Terra/Luna low..max MED `none`) som notert 5.9.2026. Ingen nytt lansert.
  Ingen endring.
- **Gemini — DRIFT:** **Gemini 3.8 Flash** erstatter `gemini-3.7-flash` i den
  kuraterte listen denne runden — se § Hostede kompat-tjenester-tabellen over
  for full verifisering (kontekst, modaliteter, pris, reasoning-forbehold).
  `gemini-3.1-pro-preview` (fortsatt Preview) og `gemini-3.5-flash-lite`
  uendret. Ingen «Gemini 3.5 Pro»-GA observert.
- **xAI:** `grok-4.6`/`grok-4.3` uendret. Grok 4.20 fortsatt IKKE lagt til —
  se oppdatert åpent spørsmål nedenfor.
- **Mistral:** alle tre kuraterte id-er, kontekstvinduer og priser uendret;
  fortsatt ingen `-latest`-alias observert.
- **Groq:** `openai/gpt-oss-120b`/`-20b` uendret; Llama-paret fortsatt
  deprecated 16.8.2026 (console.groq.com/docs/deprecations, sjekket samme
  dag — ingen nye pensjoneringer siden). Ingen endring.
- `npm run check:models` (keyless): ingen statisk drift; OpenRouter-probe
  fortsatt 430 modeller, alle tre felt (`input_modalities`/`output_modalities`/
  `created`) og `pricing.completion` intakte.

Review 2026-09-26 (manuell, på Emils spørsmål; kildene er de samme som
7.9.2026, alle sjekket samme dag). De ukentlige agentkjøringene 14.9 og 21.9
fant ingen drift; alle tre lanseringene under kom 21.–22.9:

- **Anthropic — DRIFT:** Opus 5.5 erstatter Opus 5 (se § Anthropic, review
  2026-09-26). Fable 5.1/Sonnet 5/Haiku 4.5 uendret.
- **OpenAI — DRIFT:** GPT-6 Sol og Luna erstatter 5.6 Sol og Luna; Astra og
  5.6 Terra uendret (se § OpenAI, review 2026-09-26).
- **xAI — DRIFT:** Grok 4.7 erstatter Grok 4.6; `grok-4.3` uendret. Grok
  4.20-id-ene står fortsatt i listen, ikke gjensjekket i dybden denne
  runden.
- **Gemini:** `gemini-3.1-pro-preview` (fortsatt Preview), `gemini-3.8-flash`
  og `gemini-3.5-flash-lite` uendret. Ny `gemini-3.8-live` er en
  tale-/Live API-modell, ikke relevant.
- **Mistral:** de tre kuraterte id-ene står fortsatt på
  docs.mistral.ai/getting-started/models (id-ene grepet ut av siden
  ordrett), ingen nyere generasjon.
- **Groq:** `openai/gpt-oss-120b`/`-20b` fortsatt Production-tier.
- `npm run check:models` (keyless): ingen statisk drift; OpenRouter-probe
  458 modeller, alle felt intakte.

Review 2026-10-05 (manuell, på Emils melding om at Mistral-modellene måtte
oppdateres; kilder: appens egen cache av Mistrals /v1/models hentet med hans
nøkkel samme morgen (`modelCatalog.mistral` i pdfx-state.json, 46 id-er),
docs.mistral.ai/getting-started/models, /resources/changelogs,
/capabilities/reasoning og model-cards, pluss `npm run test:live --
--provider=mistral --model=…` mot tre kandidat-id-er):

- **Mistral — FEIL ID-FORMAT siden 12.8.2026, rettet.** De tre kuraterte
  id-ene (`mistral-medium-3-5-26-04`, `mistral-large-3-25-12`,
  `mistral-small-4-0-26-03`) var model-card-sidenes URL-slugs, ikke API-id-er.
  Mistrals API bruker navn + ÅÅMM: /v1/models lister `mistral-medium-2604`
  (+ `mistral-medium-latest`, `mistral-medium-3-5`, `mistral-medium-3.5`),
  `mistral-small-2603` (+ `mistral-small-latest`), `ministral-{3b,8b,14b}-2512`
  (+ `-latest`), `magistral-{small,medium}-latest` osv. Changelogen bekrefter
  formatet («We released Mistral Large 3 (mistral-large-2512) and Ministral 3
  (ministral-3b-2512, …)»). Alle tidligere reviews «grep'et id-ene ordrett
  ut av siden» — og fikk slugs; menyen hadde dermed aldri en Mistral-modell
  som svarte. Lærdom for neste review: en id er verifisert når den står i
  leverandørens /v1/models eller i en changelog/kodesnutt, ikke når den står
  i en URL.
- **Large 3 ut av menyen.** `mistral-large-2512` finnes, men live-testen
  svarte 403 `tier_not_allowed` («This model is not available in your
  subscription tier»), og den mangler i eierens /v1/models — listen er altså
  filtrert per abonnementsnivå, og ⚠-markøren vår («trolig pensjonert») ville
  vært misvisende for den. Mistrals egen deprecation-tabell peker dessuten
  Large 2.1-brukere til Medium 3.5 som etterfølger. Medium 3.5 får
  «Anbefalt»-hinten (ingen standardmodell for Mistral, `DEFAULT_AI_MODELS`
  urørt).
- **Large 3 testet på nytt etter pay-as-you-go, fortsatt UT.** Tilgangen var
  problemet i første runde (kontoens nivå), ikke modellen: etter aktivering
  svarte den på dokumentspørsmål med sitat. Men bildesjekken feilet: den
  kaller et ensfarget rødt 64×64-kvadrat «Hvitt» (5 av 6 direkte kall, to
  forskjellige prompter, uten `reasoning_effort` som den avviser med 400
  kode 3051). Medium 3.5 og Ministral 3 14B svarer «Rød» hver gang. Siden
  bilder er førsteklasses input i assistenten og Medium 3.5 slår den på
  akkurat det, er Large 3 dominert og kommer ikke inn; Mistrals chatbot
  sier alle modeller er åpne på pay-as-you-go, men det er en påstand, ikke
  en verifisering. Sjekk bildelesing på nytt hvis Mistral ruller ut en ny
  Large-versjon.
- **Reasoning:** docs.mistral.ai/capabilities/reasoning dokumenterer
  `reasoning_effort` med NØYAKTIG to verdier for Mistral-modellene, `high` og
  `none` (low/medium/max finnes bare for GLM 5.3), og at reasoning er AV som
  standard. Ny `MISTRAL_REASONING_RE` i ai-provider-profile.ts: Lav/Middels/
  Høy → `high`, Av → `none`; Large 3 og alt annet uten parameter som før.
  Med reasoning på kommer `delta.content` som en LISTE av chunks
  (`{type:"thinking", thinking:[{type:"text",text}]}` → `{type:"text",text}`
  → vanlige strenger); parseren i `chatOpenAiCompatible` skilte ikke på det
  og ville ha vist «[object Object]». Rettet (tekst-chunks → svar,
  thinking-chunks → liveness), testet i `test:ai-chat`.
- **Live-verifisert samme dag** (`npm run test:live -- --provider=mistral
  --record`, etter at nøkkelen ble «Live» i Mistrals konsoll — de to første
  forsøkene fikk 429 «Rate limit exceeded» på en nøkkel som ennå ikke var
  aktivert, og appen navnga det riktig som `ai-rate-limited`): Medium 3.5
  7/7 (svar på 2,6 s, sitat, dokument brukt, én forespørsel, thinking som
  liveness, bildet lest: «Rød. (Bildet er ensfarget rødt.)»). Small 4 6/7 —
  alt likt, men bildet IKKE sett under `high`. En direkte sonde (to
  forespørsler, nøytral systemprompt) viste at Small 4 svarer «Rød.» med
  `reasoning_effort: "none"` og «Jeg kan ikke se bildet» med `"high"`:
  reasoning-modus gjør den blind. Kodet inn som
  `MISTRAL_BLIND_WHEN_REASONING_RE` (ai-provider-profile.ts): en forespørsel
  med bilde går til Small 4 med `none` uansett tenkenivå; Medium 3.5 er
  upåvirket. Udokumentert hos Mistral — sondér på nytt ved neste review.
- **Small 4 likevel UT, Ministral 3 14B INN.** Med `none` tvunget på
  bildeforespørsler svarte Small 4 fortsatt feil i test:live («Dokumentet er
  blankt, så det er umulig å avgjøre fargen») — sonden med samme systemprompt
  gir det samme, så det er modellen som leser et rødt kvadrat som «blankt
  dokument» når prompten handler om et vedlagt dokument. En kuratert modell
  som feiler release-porten hver kjøring er støy vi ikke vil ha; ut etter
  kuratert-kun-regelen. Rask-setet gikk til `ministral-14b-2512` (Ministral 3
  14B, Apache 2.0, «text & vision» på docs-oversikten): test:live 7/7, svar på
  1,1 s, bildet lest «Rød.», ingen reasoning-parameter sendt (ikke
  dokumentert for Ministral). Kortet oppgir 256k kontekst og $0.2/$0.2 per
  MTok (lest 5.10.2026) → `MODEL_CONTEXT_TOKENS`. Seks opptak ligger nå i
  `scripts/fixtures/streams/mistral-*` og replayes av `test:streams`.
- Funn utenfor denne runden: 403 `tier_not_allowed` kommer i dag som en
  unavngitt feil (rå HTTP-tekst); en egen kode à la `ai-no-credit` ville vært
  mer i tråd med named-failures-regelen. Ikke gjort her.
- Anthropic, OpenAI, Gemini, xAI og Groq: ikke gjennomgått denne runden
  (utenfor spørsmålet).

Ukentlig review 2026-10-05 (platform.claude.com/docs/en/models/overview,
developers.openai.com/api/docs/models, ai.google.dev/gemini-api/docs/models,
docs.x.ai/developers/models og /developers/models/grok-4.20-0309-reasoning,
console.groq.com/docs/models og /docs/deprecations, alle sjekket samme dag —
dekker Anthropic/OpenAI/Gemini/xAI/Groq, som Mistral-runden over hoppet over):

- **Anthropic — DRIFT:** Sonnet 5.5 erstatter Sonnet 5 (se § Anthropic,
  review 2026-10-05, over). Fable 5.1/Opus 5.5/Haiku 4.5 uendret.
- **OpenAI — DRIFT:** GPT-6.1 Sol lagt til som NYTT mellomsjikt, ikke en
  erstatning (se § OpenAI, review 2026-10-05, over). Astra, 6 Sol, 6 Luna og
  5.6 Terra uendret.
- **Gemini:** `gemini-3.1-pro-preview` (fortsatt Preview), `gemini-3.8-flash`
  og `gemini-3.5-flash-lite` uendret — modellsiden bekrefter 3.8 Flash nå
  eksplisitt «stable» (ikke lenger nylig byttet inn). Nytt sett, ikke
  relevant: Gemini 3.8 Live (tale), Gemini 3.8 Flash TTS og Gemini 3.5
  Transcribe (alle tale/lyd-modeller, svarer ikke i tekst — utenfor
  kuratert-regel #2). Ingen «Gemini 3.5 Pro»-GA observert fortsatt.
- **xAI:** `grok-4.7`/`grok-4.3` uendret. Grok 4.20 fortsatt IKKE lagt til.
  **Gjensjekket 5.10.2026** (docs.x.ai/developers/models/grok-4.20-0309-reasoning):
  siden bekrefter nå eksplisitt «Modalities: text, image → text» for
  `-0309-reasoning` selv (kuratert-regel #2 ville vært innfridd), men
  dokumenterer fortsatt INGEN `reasoning_effort` for akkurat den id-en — og
  modell-aliaslisten viser fortsatt beta/experimental-varianter
  (`grok-4.20-beta-0309-reasoning`, `grok-4.20-experimental-beta-0304-reasoning`,
  `grok-4.20-experimental-beta-latest`) ved siden av de «rene» id-ene, samme
  tvetydighet som 31.8/7.9-rundene. Ingen fremgang på det åpne spørsmålet;
  fortsatt utenfor kuratert-kun-regelen av samme grunn som før.
- **Groq:** `openai/gpt-oss-120b`/`-20b` uendret, fortsatt Production-tier,
  `reasoning_effort` low/medium/high fortsatt bekreftet. Llama-paret
  (`llama-3.1-8b-instant`, `llama-3.3-70b-versatile`) står fortsatt oppført
  som «deprecated 16.8.2026» på /docs/deprecations — en separat
  modell-oversikt-side viste dem kortvarig uten det merket i denne runden,
  men deprecations-siden (den autoritative kilden for pensjonering) er
  uendret, og ingen av dem er i vår kuraterte liste uansett. Ingen
  kodeendring.
- `npm run check:models` (keyless): ingen statisk drift; OpenRouter-probe
  465–466 modeller (to kjøringer samme dag), alle felt
  (`input_modalities`/`output_modalities`/`created`/`pricing.completion`)
  intakte.

Ukentlig review 2026-10-12 (platform.claude.com/docs/en/models/overview,
/models/haiku-5-5/overview, /models/haiku-5-5/whats-new-haiku-5-5,
developers.openai.com/api/docs/models, /api/docs/models/gpt-6-sol,
/api/docs/deprecations, ai.google.dev/gemini-api/docs/models,
ai.google.dev/gemini-api/docs/openai, docs.x.ai/developers/models,
/developers/model-capabilities/text/reasoning,
/developers/models/grok-4.20-0309-reasoning, docs.mistral.ai/getting-started/
models, /models/model-cards/mistral-large-4-0, console.groq.com/docs/models,
alle sjekket samme dag):

- **Anthropic — DRIFT:** Haiku 5.5 erstatter Haiku 4.5 (se § Anthropic, review
  2026-10-12, over — ny request-form, ikke bare et bytte av id: adaptiv
  thinking + effort i stedet for Haiku 4.5s `budget_tokens`/utelatt felt).
  Fable 5.1/Opus 5.5/Sonnet 5.5 uendret.
- **OpenAI:** `gpt-6-sol` fryktet pensjonert da den falt ut av modellsidens
  «flagship»-tabell (som nå bare viser Astra/6.1 Sol/Luna) — **falsk alarm**:
  modellsiden for `gpt-6-sol` selv svarer 200 og er uendret (samme kontekst,
  pris, reasoning-verdier som 29.9-runden), og `/api/docs/deprecations`
  nevner den bare som ANNENS erstatning (`gpt-5.3-codex`, `gpt-5.1`), ikke som
  pensjonert selv. Ingen endring — notert fordi «forsvant fra en tabell» og
  «pensjonert» ikke er det samme, og neste review bør sjekke modellsiden
  direkte, ikke bare flaggskip-oversikten, før den konkluderer. Astra, 6.1
  Sol, Luna og 5.6 Terra uendret.
- **Gemini:** `gemini-3.1-pro-preview` (fortsatt Preview), `gemini-3.8-flash`
  og `gemini-3.5-flash-lite` uendret. Ingen «Gemini 3.5 Pro»-GA observert
  fortsatt. reasoning_effort-mappingen (åpent spørsmål) fortsatt uendret, se
  under.
- **xAI:** `grok-4.7`/`grok-4.3` uendret (reasoning-siden bekrefter nå
  eksplisitt 4.5/4.6/4.7s low/medium/high/xhigh og «reasoning cannot be
  disabled», men nevner aldri 4.3 — se nytt åpent spørsmål under). Grok 4.20
  fortsatt IKKE lagt til, gjensjekket, ingen fremgang (se under).
- **Mistral — nytt funn, IKKE kuratert:** Mistral Large 4
  (`mistral-large-4-0`, Public Preview, lansert 6.10.2026) dukket opp øverst
  på modell-oversikten. API-id tvetydig på kilden alene, bilde-input
  sannsynlig («1.6B vision encoder») men ikke bekreftet, `reasoning_effort`
  udokumentert — se nytt åpent spørsmål under. De tre kuraterte id-ene
  (`mistral-medium-2604`, `ministral-14b-2512`) uendret.
- **Groq:** `openai/gpt-oss-120b`/`-20b` uendret, fortsatt Production-tier,
  131K kontekst som i koden. Ingen nye lanseringer eller pensjoneringer utover
  det `/docs/deprecations` allerede viste.
- `npm run check:models` (keyless): ingen statisk drift; OpenRouter-probe 458
  modeller, alle felt (`input_modalities`/`output_modalities`/`created`/
  `pricing.completion`) intakte.

Ukentlig review 2026-10-19 (platform.claude.com/docs/en/models/overview,
developers.openai.com/api/docs/models, /api/docs/models/gpt-6-sol,
ai.google.dev/gemini-api/docs/models, /gemini-api/docs/models/gemini-4-argon,
/gemini-api/docs/models/gemini-3.1-pro-preview, /gemini-api/docs/pricing,
/gemini-api/docs/openai, docs.x.ai/developers/models,
/developers/model-capabilities/text/reasoning, docs.mistral.ai/
getting-started/models, /models/mistral-large-4-0.md, console.groq.com/
docs/models, /docs/deprecations, alle sjekket samme dag):

- **Anthropic:** tabellen (platform.claude.com/docs/en/models/overview) stemmer
  ord for ord — Fable 5.1/Opus 5.5/Sonnet 5.5/Haiku 5.5, samme priser, samme
  1M kontekst/128K output, samme «Legacy models»-liste (nå også med Opus 5 og
  Haiku 4.5 der de hører hjemme). Ingen endring.
- **OpenAI:** `gpt-6-sol`s EGEN modellside svarer 200, uendret kontekst
  (1,05M/922K input), pris og `reasoning.effort`-verdier (none..max) — enda en
  bekreftelse av 12.10-rundens «falsk alarm»-konklusjon (den forsvinner fra
  enkelte oversiktstabeller uten å være pensjonert). Astra, 6.1 Sol, 6 Luna og
  5.6 Terra uendret. Ingen endring.
- **Gemini — DRIFT: Gemini 4 Argon (`gemini-4-argon`) lagt til som NY
  toppmodell** (se tabellen i § Hostede kompat-tjenester over for full
  verifisering — modaliteter, kontekst, pris, reasoning_effort-mapping,
  kildene). `gemini-3.1-pro-preview`/`gemini-3.8-flash`/`gemini-3.5-flash-lite`
  uendret. OpenAI-kompat-siden sin reasoning_effort-tabell byttet samtidig ut
  sin «Gemini 3.1 Pro»-kolonne med «Gemini 4 Argon» — delvis lukker det
  stående åpne spørsmålet (se § Åpne spørsmål).
- **xAI:** `grok-4.7`/`grok-4.3` uendret. Grok 4.20-idene mistet beta-merket i
  PRISTABELLEN (ny observasjon), men reasoning-siden dokumenterer fortsatt
  ingen `reasoning_effort` for `-0309-reasoning`/`-non-reasoning` selv — se
  oppdatert åpent spørsmål under. Grok 4.3 fortsatt uverifisert.
- **Mistral:** de to kuraterte id-ene (`mistral-medium-2604`,
  `ministral-14b-2512`) uendret. Mistral Large 4 (`mistral-large-4-0`/
  `mistral-large-4-0.md`) fortsatt Public Preview, API-id fortsatt tvetydig på
  kilden alene (`mistral-large-4` vs. `mistral-large-4-0`), bilde-input nå
  eksplisitt bekreftet men output beskrevet som «Reasoning and text» —
  `reasoning_effort` fortsatt udokumentert, kontekst sprikende mellom kilder
  (se oppdatert åpent spørsmål under). Fortsatt ikke kuratert.
- **Groq:** `openai/gpt-oss-120b`/`-20b` uendret, Production-tier, 131K
  kontekst. `console.groq.com/docs/models` lister fortsatt
  `llama-3.1-8b-instant`/`llama-3.3-70b-versatile` som production-modeller UTEN
  et synlig deprecated-merke, mens `/docs/deprecations` sier begge ble
  avviklet 16.8.2026 — samme kildemotsigelse som tidligere runder bemerket,
  ingen av dem er i vår kuraterte liste uansett, så ingen kodeendring.
- `npm run check:models` (keyless): ingen statisk drift (inkl. den nye
  `gemini-4-argon`-raden i kontekst-krysskoblingen); OpenRouter-probe 469
  modeller, alle felt (`input_modalities`/`output_modalities`/`created`/
  `pricing.completion`) intakte.

Review 2026-11-02 (manuell, på Emils melding; `npm run check:models` kjørt med
appens egne nøkler dekryptert i Electron — anthropic, openai, openrouter,
gemini, mistral; xAI svarte 403 på /v1/models, groq uten nøkkel — pluss
`test:live` per kandidat og modellsidene sjekket samme dag):

- **Anthropic:** Fable 5.1/Opus 5.5/Sonnet 5.5/Haiku 5.5 er fortsatt de
  nyeste i den levende listen (resten er eldre generasjoner). Ingen endring.
- **OpenAI — DRIFT: GPT-6.1 Terra (`gpt-6.1-terra`) lagt til** i API-lista og
  abonnementslista (se tabellen i § GPT-6.1 over). Samme dag kom også
  `gpt-6.1-sol` og `gpt-6.1-terra` inn i ChatGPT-abonnementets liste etter
  9/9 hver mot Emils innloggede plan. De 35 andre «nye» id-ene er eldre
  generasjoner (gpt-5.x, gpt-4.x, o-serien) eller chat-latest-aliaser.
- **Gemini:** ingen nyere chat-modell enn de fire kuraterte; listen er ellers
  TTS/bilde/lyd/embedding/robotics/deep-research-varianter. Ingen endring.
- **xAI:** live-sjekken svarte HTTP 403 (kontoen uten kreditt, jf. test:live
  som hopper over den med ai-no-credit). Ingen endring, ingenting verifisert.
- **Mistral — DRIFT: Mistral Large 4 (`mistral-large-4`) lagt til** øverst
  (se kompat-tabellen over) — det åpne spørsmålet fra 12.10/19.10 er lukket
  med /v1/models-id og en bestått bildesjekk. Ellers er listen kode/OCR/
  embed/voxtral/TTS/moderation og aliaser (`mistral-medium-3-5`,
  `mistral-large-latest` osv.).
- **Groq:** ingen nøkkel, ikke sjekket.
- OpenRouter-probe 452 modeller, alle felt intakte.
- Standardene (`gpt-6-sol`, `claude-opus-5-5`) urørt.

Ukentlig review 2026-11-02 (scheduled agent, ingen leverandørnøkler —
platform.claude.com/docs/en/models/overview, developers.openai.com/api/docs/
models/all, ai.google.dev/gemini-api/docs/models, docs.x.ai/developers/models,
docs.mistral.ai/getting-started/models, /models/mistral-medium-3-5-26-04,
/inference/model-lifecycle, console.groq.com/docs/models, alle sjekket samme
dag; `npm run check:models` keyless):

- **Anthropic:** modellsiden stemmer ord for ord med tabellen i § Anthropic —
  Fable 5.1/Opus 5.5/Sonnet 5.5/Haiku 5.5 current, samme priser/kontekst;
  «Legacy models» nå eksplisitt Fable 5, Opus 5, Opus 4.8/4.7/4.6/4.5, Sonnet
  5, Sonnet 4.6, Haiku 4.5 — alle allerede speilet i `MODEL_CONTEXT_TOKENS`.
  Ingen endring.
- **OpenAI:** `/api/docs/models/all` lister Astra/6.1 Sol/6.1 Terra/6 Luna som
  flaggskip og 6 Sol under «More models», ingen av de fem merket pensjonert —
  stemmer med gårsdagens GPT-6.1 Terra-tillegg. Ingen endring.
- **Gemini:** ingen chat-modell nyere enn Gemini 4 Argon; `gemini-3.6-flash`
  (eldre enn vår kuraterte `gemini-3.8-flash`, allerede kun i
  `MODEL_CONTEXT_TOKENS` for lagrede valg) fortsatt listet, ikke pensjonert.
  Ingen retirement-merknad for de fire kuraterte. Ingen endring.
- **xAI:** `grok-4.7` fortsatt «the most capable model we've built»,
  `grok-4.3` fortsatt uten reasoning_effort-omtale noe sted, grok-4.20-idene
  fortsatt uten dokumentert reasoning_effort for `-0309-reasoning`/
  `-non-reasoning` selv — ingen fremgang på noen av de to åpne spørsmålene.
  Ingen endring.
- **Mistral — DRIFT, funnet i denne runden: Mistral Medium 3.5
  (`mistral-medium-2604`) deprecated.** Gårsdagens gjennomgang la til Large 4
  via /v1/models, men sjekket ikke dokumentasjonssiden for Medium 3.5 selv —
  den bærer nå ordrett «This model is deprecated. Use Mistral Large 4 for new
  integrations.» (docs.mistral.ai/models/mistral-medium-3-5-26-04), med
  deprecation-dato 31.10.2026 (allerede passert) og retirement 30.4.2027
  (docs.mistral.ai/getting-started/models). docs.mistral.ai/inference/
  model-lifecycle bekrefter at en deprecated modell fortsatt svarer fram til
  retirement, så den var ikke brutt i dag, bare ute av kuratert-kun-vinduet.
  **Rettet:** fjernet fra `MODELS.mistral` i `ai-models.ts` (samme mønster som
  Fable 5→5.1, Opus 5→5.5, Sonnet 5→5.5, Haiku 4.5→5.5 — beholdt i
  `MODEL_CONTEXT_TOKENS` og begge Mistral-regexene i `ai-provider-profile.ts`
  for et lagret valg; ingen kodeendring i selve regexene, de dekket den
  allerede som «eldre valg»-tilfelle). Mistral-listen har nå to modeller
  (Large 4, Ministral 3 14B) i stedet for tre — ingen «Anbefalt»-hint
  tildelt Large 4 i samme slag; det er en redaksjonell avgjørelse (hvilken
  modell «anbefales» uten en produktdefault for Mistral) som er flagget til
  Emil i stedet for gjettet her. `mistral-large-4` og `ministral-14b-2512`
  for øvrig uendret.
- **Groq:** ingen nøkkel; `console.groq.com/docs/models` uendret for
  `openai/gpt-oss-120b`/`-20b` (Production-tier, 131K, ingen
  deprecation-merknad for noen av de to). Ingen endring.
- `npm run check:models` (keyless): ingen statisk drift; OpenRouter-probe 451
  modeller, alle fire felt (`input_modalities`/`output_modalities`/`created`/
  `pricing.completion`) intakte.

Ukentlig review 2026-11-09 (scheduled agent, ingen leverandørnøkler —
platform.claude.com/docs/en/models/overview, /agents-and-tools/tool-use/
web-search-tool, developers.openai.com/api/docs/models/all,
/api/docs/models/gpt-6.1-terra, ai.google.dev/gemini-api/docs/models
(→ redirigerer nå til aistudio.google.com/docs/models) og /gemini-api/docs/
openai (→ aistudio.google.com/docs/openai), aistudio.google.com/docs/models/
gemini-3.1-pro-preview, docs.x.ai/developers/models, /developers/models/
grok-4.3, /developers/models/grok-4.7, /developers/models/grok-4.20-0309-reasoning,
/developers/model-capabilities/text/reasoning, docs.mistral.ai/
getting-started/models, /models/mistral-large-4-0, console.groq.com/
docs/models, /docs/deprecations, alle sjekket samme dag; `npm run
check:models` keyless):

- **Anthropic:** modelloversikten stemmer ord for ord med tabellen i §
  Anthropic — Fable 5.1/Opus 5.5/Sonnet 5.5/Haiku 5.5 current, samme
  priser/kontekst/retirement-datoer, «Legacy models» uendret. Ingen endring.
- **xAI — DRIFT, åpent spørsmål LUKKET: Grok 4.3s `reasoning_effort` nå
  verifisert.** Se § Hostede kompat-tjenester-tabellen over for kilde og
  kode-rettelsen (`OPENAI_REASONING_RE` i `ai-provider-profile.ts`, testet i
  `test:ai-chat`). `grok-4.7` uendret (kryssjekket samme mal på dens egen
  modellside som en kontroll: «low, medium, high, xhigh» uten `none`, stemmer
  med alt vi visste). Grok 4.20 fortsatt IKKE lagt til — dens egen
  `-0309-reasoning`-side (sjekket på nytt) viser fortsatt kun «Reasoning: Yes»
  uten en «Reasoning efforts»-linje (i motsetning til 4.3/4.7s sider), og
  siden lister fortsatt beta-aliaser (`grok-4.20-beta`,
  `grok-4.20-experimental-beta-0304`) ved siden av de «rene» id-ene — samme
  tvetydighet som alle tidligere runder, ingen fremgang.
- **OpenAI:** `/api/docs/models/all` lister Astra/6.1 Sol/6 Sol/6.1 Terra/6
  Luna uendret, ingen av de fem merket pensjonert eller shut down. GPT-6.1
  Terras egen modellside bekrefter kontekst (1,05M/922K input/128K output),
  pris ($1/$5) og `reasoning.effort` none..max uendret siden 2.11.2026. Ingen
  endring.
- **Gemini:** `ai.google.dev/gemini-api/docs/models` og `/docs/openai`
  redirigerer nå permanent (301) til `aistudio.google.com/docs/models` og
  `/docs/openai` — samme innhold, bare ny vert; ingen kodeendring, men neste
  review bør bruke aistudio.google.com-adressene direkte. Ingen ny
  chat-modell nyere enn Gemini 4 Argon; `gemini-3.1-pro-preview` fortsatt
  Preview (samme id, ingen GA), `gemini-3.8-flash`/`gemini-3.5-flash-lite`
  uendret. `gemini-2.5-flash`/`gemini-2.5-pro` nå formelt deprecated med
  omruting til hhv. `gemini-3.5-flash-lite`/`gemini-3.8-flash` fra 1.12.2026 —
  ingen av de to er i vår kuraterte liste, ingen kodeendring. Reasoning_effort-
  mappingtabellen har fortsatt nøyaktig fire kolonner (4 Argon, 3.1
  Flash-Lite, 3 Flash, 2.5) og FORTSATT ingen eksakt match for
  `gemini-3.8-flash` eller `gemini-3.5-flash-lite` — uendret, se § Åpne
  spørsmål.
- **Mistral:** de to kuraterte id-ene (`mistral-large-4`,
  `ministral-14b-2512`) uendret, ingen Large 4.1 eller nyere generasjon
  observert. Nytt sett, uten kodekonsekvens: `docs.mistral.ai/
  getting-started/models` viser nå **Mistral Large 3**
  (`mistral-large-2512`, aldri kuratert — dominert av Medium 3.5/Large 4 på
  bildelesing, se review 2026-10-05) formelt deprecated (31.10.2026,
  retirement 30.4.2027) — ren bekreftelse, ingen lagret-valg-risiko siden den
  aldri var i `MODEL_CONTEXT_TOKENS` eller noen regex. Mistral Large 4s
  API-id er FORTSATT tvetydig på model-card-siden alene (`mistral-large-4`
  vs. `mistral-large-4-0`), som før — koden bruker `mistral-large-4`, lest
  fra /v1/models 2.11.2026, uendret kilde for den delen av spørsmålet.
- **Groq:** `console.groq.com/docs/models` og `/docs/deprecations` uendret
  for `openai/gpt-oss-120b`/`-20b` (Production-tier, 131K kontekst, ingen
  deprecation-merknad for noen av de to); Llama-paret fortsatt 16.8.2026.
  Ingen endring.
- **Sidenotat, ingen kodekonsekvens:** web-search-tool-siden har fått en
  maskinlesbar `supportedModels`-liste i sideloggen (frontmatter) som nevner
  `claude-mythos-preview` — bekreftet via anthropic.com/glasswing (sjekket
  samme dag) at Mythos Preview/5/5.1 fortsatt KUN er tilgjengelig gjennom
  Project Glasswing (invitasjon), ingen selvbetjent nøkkel gir tilgang —
  samme status som alle tidligere runder, fortsatt utenfor
  kuratert-kun-regelen. Samme side bekrefter fortsatt bare den generiske
  «Dynamic filtering is available with Claude 4.6 and later models»-setningen
  for Haiku 5.5s moderne web-søk-verktøy — ingen fremgang på det åpne
  spørsmålet, se under.
- `npm run check:models` (keyless): ingen statisk drift (kontekstvindu-
  kryssjekk 26 dokumenterte mot 30 i kode — differansen er utelukkende
  legacy-id-er beholdt for lagrede valg, forventet, ingen avvik flagget);
  OpenRouter-probe 461 modeller, alle fire felt
  (`input_modalities`/`output_modalities`/`created`/`pricing.completion`)
  intakte.

Ukentlig review 2026-11-16 (scheduled agent, ingen leverandørnøkler —
platform.claude.com/docs/en/about-claude/models (→ /docs/en/models/overview),
/docs/en/models/fable-5-2/overview, /docs/en/models/fable-5-2/whats-new-fable-5-2,
/docs/en/agents-and-tools/tool-use/web-search-tool, developers.openai.com/api/docs/models,
aistudio.google.com/docs/models, /docs/models/gemini-4-carbon, /docs/models/gemini-4-hydrogen,
/docs/models/gemini-4-argon, /docs/pricing, /docs/openai, docs.x.ai/developers/models,
/developers/models/grok-4.20-0309-reasoning, docs.mistral.ai/getting-started/models,
/models/mistral-large-4-0.md, console.groq.com/docs/models, alle sjekket samme dag;
`npm run check:models` keyless):

- **Anthropic — DRIFT: Claude Fable 5.2 (`claude-fable-5-2`) erstatter Fable
  5.1 i den kuraterte listen**, lansert 9.11.2026. Billigere enn 5.1 ($8/$40
  mot $10/$50), samme 1M kontekst/128K output, samme alltid-på adaptive
  thinking og default effort `high`. `alwaysThinks`/`hasClassifiers`/
  `anthropicWebSearchTool`s «modern»-regex i `src/shared/ai-chat.ts` matcher
  alle på det bare substrenget `fable` — ingen av dem er bundet til
  versjonsnummeret — så INGEN regex-endring var nødvendig for selve byttet,
  kun en kuratert-liste- og kontekst-tabell-oppdatering (`ai-models.ts`).
  What's new-siden (whats-new-fable-5-2) lister fire brudd mot 5.1 (prefix-
  sjekk på redigert historikk, thinking-blokker bundet til modell OG konto,
  `computer_20251124` fjernet utenfor Bedrock, et advisor-verktøy-par-krav) —
  ingen treffer oss: vi redigerer aldri meldingshistorikk, replayer aldri
  thinking-blokker, bruker ikke computer use og ikke advisor-verktøyet.
  Fallback-mål uendret (Opus 4.8 og Opus 5), server-side-fallback-beta
  uendret. Fable 5.1 ligger nå under «Legacy models», fortsatt tilgjengelig —
  beholdt i `MODEL_CONTEXT_TOKENS` for lagrede valg (samme mønster som alle
  tidligere Fable/Opus/Sonnet/Haiku-bytter). Claude Mythos 5.2 samme status
  som alle tidligere Mythos-versjoner: kun Project Glasswing/Cyber
  Verification Program, ingen selvbetjent nøkkel — fortsatt utenfor
  kuratert-kun-regelen. Opus 5.5/Sonnet 5.5/Haiku 5.5 uendret.
- **Anthropic, sidenotat uten kodekonsekvens: web-search-tool-siden har fått
  en dokumentert Models API-sjekk.** Siden peker nå eksplisitt til
  `capabilities.server_tools.web_search.supported` (Models API) som den
  RIKTIGE måten å sjekke per-modell-støtte på, i stedet for bare den generiske
  «Claude 4.6 and later»-setningen. Sidens egen `supportedModels`-frontmatter
  (en maskinlesbar liste brukt av dokumentasjonsverktøyet, ikke en
  per-tool-versjon-tabell) nevner fortsatt ikke Haiku 5.5 — hverken i eller
  utenfor listen er det en direkte bekreftelse på dynamisk filtrering
  (`web_search_20260209`) for Haiku 5.5, så det åpne spørsmålet fra
  12.10.2026 er FORTSATT åpent, men nå med en konkret, dokumentert vei til å
  lukke det: les feltet fra en ekte Haiku 5.5-respons (Emil, med nøkkel) i
  stedet for å lete etter en ny prosa-setning.
- **Gemini — DRIFT: Gemini 4 Carbon (`gemini-4-carbon`) og Gemini 4 Hydrogen
  (`gemini-4-hydrogen`) lagt til.** Se tabellen i § Hostede kompat-tjenester
  over for full verifisering (modaliteter, kontekst, pris, kilder). Kort
  versjon: Carbon er en NY toppmodell over Argon (ikke en erstatning — Argons
  egen side lever videre, uten pensjonering, og omtaler seg selv som
  raskere/billigere enn Carbon), `reasoning_effort` IKKE verifisert for Carbon
  (ingen kolonne i OpenAI-kompat-mappingtabellen) → lagt til kuratert liste
  UTEN reasoning-parameter, åpent spørsmål notert under. Hydrogen er en ny,
  billigere modell ved siden av, og DENS `reasoning_effort` ER verifisert (den
  gamle Argon-spesifikke mappingtabell-kolonnen er bytten ut med en generisk
  «Gemini 4»-kolonne som dekker begge, med `xhigh` kun for Hydrogen) → lagt
  til `OPENAI_REASONING_RE`/`OPENAI_ALWAYS_REASONS_RE`
  (`src/shared/ai-provider-profile.ts`), testet i `test:ai-chat`. Gemini-listen
  har nå seks id-er (Carbon, Argon, Hydrogen, 3.1 Pro Preview, 3.8 Flash, 3.5
  Flash-Lite) — under 7-taket, og ingen av de tre eldre er pensjonert, så
  ingen ble fjernet (samme «ny-toppsjikt, ikke erstatning»-begrunnelse som
  GPT-6 Astra). `gemini-3.1-pro-preview` fortsatt Preview, uendret for øvrig.
- **OpenAI:** `/api/docs/models` lister Astra/6.1 Sol/6 Sol/6.1 Terra/6 Luna
  uendret — samme kontekst (1,05M/922K input), pris og `reasoning.effort`-
  verdier som 9.11-runden. Siden nevner et separat `gpt-6-cyber` under
  «Specialized models» (autorisert sårbarhetsforskning) — utenfor scope, som
  Mythos på Anthropic-siden. Ingen endring i den kuraterte listen.
- **xAI:** `grok-4.7`/`grok-4.3` uendret (egen prisside bekrefter samme
  kontekst/pris som før). Grok 4.20 fortsatt IKKE lagt til —
  `-0309-reasoning`s egen side dokumenterer fortsatt ingen `reasoning_effort`-
  verdiliste (kun «Reasoning: Yes»), og beta/experimental-aliaslisten har nå
  vokst til ti varianter (opp fra tre-fire tidligere runder) ved siden av de
  «rene» id-ene — om noe, MER tvetydighet enn før, ikke mindre. Ingen
  fremgang; fortsatt utenfor kuratert-kun-regelen.
- **Mistral:** de to kuraterte id-ene (`mistral-large-4`, `ministral-14b-2512`)
  uendret. Model-card-siden for Large 4 er FORTSATT tvetydig på API-id alene
  (lister `mistral-large-4`, `mistral-large-4-0` og `mistral-large-latest`
  uten å si hvilken en chat completion-forespørsel skal bruke) — ingen
  kodekonsekvens, siden koden bruker `mistral-large-4`, verifisert direkte mot
  /v1/models og en bestått bildesjekk 2.11.2026, uavhengig av denne
  dokumentasjonssidens ordlyd. `reasoning_effort` fortsatt udokumentert for
  Large 4 på denne siden. Mistral Medium 3.5 og Large 3 fortsatt deprecated
  (uendret datoer), ingen av dem kuratert.
- **Groq:** ingen nøkkel; `console.groq.com/docs/models` uendret for
  `openai/gpt-oss-120b`/`-20b` (Production-tier, 131 072 kontekst, 65 536 maks
  fullføring — matcher koden). Ingen nye lanseringer eller pensjoneringer i
  Production-tier; Preview-seksjonen (Muse Spark Open, MiniMax M2.7, Qwen3.8-
  27B) er ikke produksjonsklar og ikke relevant.
- `npm run check:models` (keyless): ingen statisk drift før rettelsen under —
  se eget avsnitt. Etter rettelsen: 33 id-er i kode mot 26 dokumenterte (differansen er utelukkende legacy-id-er beholdt for lagrede valg, forventet). OpenRouter-probe 469 modeller, alle fire felt
  (`input_modalities`/`output_modalities`/`created`/`pricing.completion`)
  intakte.
- **Verktøyfunn uten produktkonsekvens:** `npm run check:models` sin
  `MODEL_CONTEXT_TOKENS`-parser (`scripts/check-models.mjs`) er en
  tekst-regex (`MODEL_CONTEXT_TOKENS[^{]*\{([\s\S]*?)\n\}`), ikke en ekte
  TS-parser — et kommentar-avsnitt i `ai-models.ts` som nevner identifikatoren
  «MODEL\_CONTEXT\_TOKENS» FØR den virkelige `const`-definisjonen fikk
  parseren til å lese 0 id-er i kode denne runden (fanget opp av selve
  rapporten: «26 documented, 0 in code» i stedet for det forventede «33»).
  Rettet ved å omskrive kommentaren til ikke å gjenta identifikatoren
  ordrett før definisjonen. Lærdom for neste review som legger en kommentar
  tidlig i `MODELS`-objektet: ikke skriv ut `MODEL_CONTEXT_TOKENS` som
  ordrett tekst der, vis til «kontekst-gulvet lenger ned i filen» i stedet.

**Rettelse 17.11.2026 (Emil, ved gjennomgang av PR #117) — erstatter det som
står over om Argon og om seks id-er:** `gemini-4-argon` er TATT UT av den
kuraterte listen. Den koster nøyaktig det samme som Carbon ($2/$10, $4/$20
fra 1.12.2026), og Carbon er den sterkeste av de to — da er det ingen akse
igjen der Argon fortjener plassen («state of the art»-regelen: en modell som
en annen listet modell slår eller tangerer på hver akse, står ikke i menyen;
«raskere, færre tokens per tur» på Argons egen side er ikke nok når
tokenprisen er lik). Hintet «Verdi» er flyttet til `gemini-4-hydrogen`, som
faktisk er billigere ($1.50/$7.50 flatt, med Free-tier). Argon er ikke
pensjonert hos Google: id-en står igjen i kontekst-tabellen i `ai-models.ts`
og i begge reasoning-regexene, så et lagret valg virker som før.
Gemini-listen er dermed fem id-er (Carbon, Hydrogen, 3.1 Pro Preview, 3.8
Flash, 3.5 Flash-Lite). **Lærdom for neste review:** et nytt toppsjikt til
SAMME pris som det forrige er et bytte, ikke et tillegg. Om
`gemini-3.1-pro-preview` fortsatt fortjener plassen ved siden av to Gemini
4-modeller er ikke vurdert — ta det ved neste review, med prisen på bordet.

Ukentlig review 2026-11-23 (scheduled agent, ingen leverandørnøkler —
platform.claude.com/docs/en/docs/about-claude/models (→ /docs/en/models/overview),
developers.openai.com/api/docs/models, aistudio.google.com/docs/models,
/docs/models/gemini-4-neon, /docs/models/gemini-3.1-pro-preview, /docs/openai,
/docs/pricing, docs.x.ai/developers/models, /developers/models/grok-4.20-0309-reasoning,
docs.mistral.ai/getting-started/models, console.groq.com/docs/models, alle sjekket
samme dag; `npm run check:models` keyless):

- **Anthropic:** modelloversikten stemmer ord for ord med tabellen i §
  Anthropic — Fable 5.2/Opus 5.5/Sonnet 5.5/Haiku 5.5 current, samme
  priser/kontekst/retirement-datoer. «All models»-listen bekrefter Fable
  5.1/5/Mythos 5/5.1/5.2/Opus 5/4.8/4.7/4.6/4.5/Sonnet 5/4.6/4.5/Haiku 4.5
  alle fortsatt tilgjengelige (ingen hard pensjonering), som forventet for
  lagrede valg. Mythos 5.2 fortsatt kun «limited availability» (Cyber
  Verification Program) — samme status som alle tidligere runder, fortsatt
  utenfor kuratert-kun-regelen. Ingen endring i den kuraterte listen.
- **OpenAI:** modellsiden lister nøyaktig de fire kuraterte id-ene (Astra,
  Sol, Terra, Luna) med samme kontekst (1,05M), pris og `reasoning.effort`-
  verdiliste som forrige runde; ingen retirement-merknad for noen av de fire,
  ingen femte flaggskip-modell. Ingen endring.
- **Gemini — DRIFT: Gemini 4 Neon (`gemini-4-neon`) lagt til.** Se tabellen i
  § Hostede kompat-tjenester over for full verifisering (modaliteter,
  kontekst, pris, `reasoning_effort`-kilde). Kort versjon: ny modell ved siden
  av Carbon og Hydrogen (ikke en erstatning — ingen av de to andre fikk en
  pensjonerings-merknad), priset mellom dem ($3/$15 flatt), samme delte
  1 048 576-budsjett → 900K gulv, `reasoning_effort` verifisert samme vei som
  Hydrogen (navngitt i mappingtabellens `xhigh`-celle) → lagt til
  `OPENAI_REASONING_RE`/`OPENAI_ALWAYS_REASONS_RE`
  (`src/shared/ai-provider-profile.ts`), testet i `test:ai-chat`. Gemini-
  listen har nå seks id-er (Carbon, Neon, Hydrogen, 3.1 Pro Preview, 3.8
  Flash, 3.5 Flash-Lite) — under 7-taket. `gemini-4-carbon` fortsatt UTEN
  egen kolonne i mappingtabellen (gjensjekket samme dag) — åpent spørsmål
  uendret, se under. **Gemini 3.1 Pro Preview-spørsmålet fra 17.11.2026
  (fortjener den plassen ved siden av Gemini 4-modellene?) er undersøkt med
  prisen på bordet, men IKKE avgjort denne runden** — se eget åpent spørsmål
  under for tallene og hvorfor den ikke er fjernet uten videre.
- **xAI:** `grok-4.7`/`grok-4.3` uendret (samme kontekst/pris/`reasoning_effort`-
  verdier). Grok 4.20 fortsatt IKKE lagt til — `-0309-reasoning`s egen side
  dokumenterer fortsatt ingen `reasoning_effort`-verdiliste (kun
  «Reasoning: Yes»), fortsatt ingen eksplisitt beta-merking av selve id-en
  (kun beta/experimental-alias-varianter ved siden av). Ingen fremgang;
  fortsatt utenfor kuratert-kun-regelen.
- **Mistral:** de to kuraterte id-ene (`mistral-large-4`, `ministral-14b-2512`)
  uendret, ingen Large 4.1 eller nyere generasjon observert (siden lister
  Large 4 v26.10 som nyeste). Medium 3.5 og Large 3 fortsatt deprecated,
  ingen av dem kuratert. Nytt sett på siden, uten kodekonsekvens: Z.ai GLM 5.3/
  5.3 Flash og DeepSeek V4.1 Flash 1017 er nå også hostet i Mistrals katalog
  (tredjeparts open-weight, som GLM 5.2 forrige runde) — utenfor
  kuratert-kun-regelen, ingen av dem Mistrals eget flaggskip-spor.
- **Groq:** `console.groq.com/docs/models` uendret for
  `openai/gpt-oss-120b`/`-20b` (Production-tier, 131 072 kontekst, ingen
  deprecation-merknad). Preview-seksjonen har samme tre ikke-produksjonsklare
  modeller som forrige runde (Qwen3.8-27B, MiniMax M2.7, Muse Spark Open).
  Ingen endring.
- `npm run check:models` (keyless): ingen statisk drift før Neon-tillegget;
  OpenRouter-probe 477 modeller, alle fire felt
  (`input_modalities`/`output_modalities`/`created`/`pricing.completion`)
  intakte.

Ukentlig review 2026-12-07 (scheduled agent, ingen leverandørnøkler —
platform.claude.com/docs/en/models/overview, developers.openai.com/api/docs/models,
aistudio.google.com/docs/models/gemini-4-carbon, /docs/models/gemini-4-argon,
/docs/models/gemini-3.1-pro-preview, /docs/openai, /docs/pricing,
docs.grok.com/developers/models (docs.x.ai redirigerer hit nå, 301, sjekket
samme dag), /developers/models/grok-4.3, /developers/models/grok-4.20-0309-reasoning,
/developers/model-capabilities/text/reasoning, docs.mistral.ai/getting-started/models,
/models/mistral-large-4-0, /models/mistral-medium-3-5-26-04, console.groq.com/docs/models,
alle sjekket samme dag; `npm run check:models` keyless):

- **Anthropic:** modelloversikten stemmer ord for ord med tabellen i §
  Anthropic — Fable 5.2/Opus 5.5/Sonnet 5.5/Haiku 5.5 current, samme
  priser/kontekst/retirement-datoer. «All models»-listen bekrefter Mythos
  5/5.1/5.2 fortsatt kun «limited availability» (Cyber Verification Program).
  Ingen endring.
- **OpenAI:** modellsiden lister nøyaktig de fire kuraterte id-ene (Astra,
  Sol, Terra, Luna) med samme kontekst (1,05M totalt), pris og
  `reasoning.effort`-verdiliste (Terra/Luna har `none`, Astra/Sol ikke) som
  forrige runde. **Nytt sett, ingen kodekonsekvens: GPT-6 Cyber**, lansert
  5.11.2026 (cyberscoop.com, thehackernews.com, sjekket samme dag) — en
  spesialisert sikkerhets-variant av GPT-6 Astra for sårbarhetssøk, kun
  tilgjengelig for utvalgte kunder i OpenAIs søknadsbaserte
  «Daybreak Red»-program. Samme status som Anthropics Mythos-spor: ingen
  selvbetjent API-nøkkel gir tilgang, så den kan ikke verifiseres eller
  brukes av våre brukere — utenfor kuratert-kun-regelen av samme grunn.
  Ingen endring i den kuraterte listen.
- **Gemini:** ingen ny modell ved siden av Carbon/Neon/Hydrogen/3.1 Pro
  Preview/3.8 Flash/3.5 Flash-Lite. Mappingtabellen uendret (se §
  Hostede kompat-tjenester for detaljene): fortsatt ingen kolonne for
  `gemini-4-carbon`, fortsatt ingen navngitt rad for de tre eldre kuraterte
  id-ene. Carbons varslede prisøkning er nå i effekt ($4/$20, opp fra
  lanseringsvinduets $2/$10) — ingen kodekonsekvens, prisen brukes ikke i
  `ai-models.ts`. Gemini 3.1 Pro Preview fortsatt badge «Preview», Emils åpne
  avveining uendret. **DRIFT (dokumentasjon, ingen kodekonsekvens): Gemini 4
  Argon er nå formelt pensjonert** med automatisk ruting til Carbon fra og
  med 15.12.2026 — se egen oppføring i § Hostede kompat-tjenester. Argon var
  allerede ute av den kuraterte listen; `MODEL_CONTEXT_TOKENS`s gulv for den
  holder uansett siden Carbon deler samme budsjett.
- **xAI: kildene har flyttet, DRIFT (dokumentasjon, ingen kodekonsekvens).**
  docs.x.ai/developers/… 301-redirecter nå til docs.grok.com/developers/…
  (samme innhold, nytt vertsdomene) — kildelisten i `docs/MODEL-UPDATE.md` er
  oppdatert til docs.grok.com i samme endring som denne. `grok-4.7`/`grok-4.3`
  uendret (samme kontekst/pris/`reasoning_effort`-verdier). Grok 4.20 fortsatt
  IKKE lagt til — egen side dokumenterer fortsatt ingen `reasoning_effort`
  for `-0309-reasoning`, beta-aliaser finnes fortsatt ved siden av de rene
  id-ene. Den generelle reasoning-kapabilitetssiden nevner nå `grok-4.3` for
  første gang, men med en trangere verdiliste enn modellens egen side —
  løst til fordel for den mer spesifikke egen-siden, ingen kodeendring (se
  åpne spørsmål for detaljene).
- **Mistral:** de to kuraterte id-ene (`mistral-large-4`, `ministral-14b-2512`)
  uendret. `mistral-large-4-0`s modellkort er nå merket GA (ikke lenger
  Public Preview) — id-en i koden er uendret, test:live 2.11.2026s direkte
  sonde mot /v1/models er fortsatt den sterkere kilden for selve id-en.
  Mistral Medium 3.5s pensjoneringsdato (31.10.2026) bekreftet uendret. Ingen
  Large 4.1 eller nyere generasjon observert.
- **Groq:** `console.groq.com/docs/models` uendret for
  `openai/gpt-oss-120b`/`-20b` (Production-tier, 131 072 kontekst, ingen
  deprecation-merknad). Ingen ny produksjonsklar multimodal chat-modell
  (kun `qwen/qwen3.8-27b` i Preview-seksjonen, «intended for evaluation
  purposes only»). Ingen endring.
- `npm run check:models` (keyless): ingen statisk drift; OpenRouter-probe 470
  modeller, alle fire felt (`input_modalities`/`output_modalities`/`created`/
  `pricing.completion`) intakte.

Ingen endring i `MODELS`, `MODEL_CONTEXT_TOKENS` eller regex-fallbackene denne
runden — funnene over er dokumentasjon og kildehygiene (Argons formelle
pensjonering, xAIs domeneflytting, Mistral Large 4s GA-status), ikke
kuratert-liste-drift.

Ukentlig review 2026-12-15 (scheduled agent, ingen leverandørnøkler —
platform.claude.com/docs/en/docs/about-claude/models, developers.openai.com/
api/docs/models, /api/docs/models/gpt-6.3-astra, /api/docs/models/gpt-6.2-astra,
aistudio.google.com/docs/models/gemini-4-carbon, /docs/openai,
docs.grok.com/developers/models, /developers/models/grok-4.3,
/developers/models/grok-4.20-0309-reasoning,
/developers/model-capabilities/text/reasoning, docs.mistral.ai/getting-started/models,
console.groq.com/docs/models, /docs/deprecations, alle sjekket samme dag;
`npm run check:models` keyless):

- **OpenAI — DRIFT, kuratert liste endret.** GPT-6.3 Astra lanserte 11.12.2026
  (openai.com/index/introducing-gpt-6-3-astra; techcrunch/venturebeat/
  sdtimes/9to5mac samme dag) og erstattet GPT-6.2 Astra i samme slot — se den
  nye seksjonen i § OpenAI over for alle detaljer (kontekst, pris,
  `reasoning.effort`-verdiliste, dominans-vurderingen). Lagt til `MODELS.openai`
  og `MODEL_CONTEXT_TOKENS`, og som literal id i `OPENAI_ALWAYS_REASONS_RE` og
  `OPENAI_XHIGH_MAX_RE` (`ai-provider-profile.ts`); `OPENAI_REASONING_RE` og
  `isOpenAiChatModel` dekket den allerede. GPT-6.2 Astra ute av `MODELS.openai`,
  beholdt i kontekstgulv og begge regex for lagrede valg. **Bevisst IKKE lagt
  til `MODELS.chatgpt`** — den listen har hver gang krevd sin egen live-sjekk
  før en ny id listes (se egen forklaring i § OpenAI). Sol/Terra/Luna uendret
  (samme kontekst, pris og `reasoning.effort`-verdilister som forrige runde).
  `npm run typecheck`, `test:ai-chat` og `test:model-curation` kjørt grønt
  etter endringen.
- **Anthropic:** modelloversikten stemmer ord for ord med tabellen i §
  Anthropic (Fable 5.2/Opus 5.5/Sonnet 5.5/Haiku 5.5 current, samme
  priser/kontekst/retirement). Mythos 5/5.1/5.2 fortsatt kun «limited
  availability» (Cyber Verification Program). Ingen endring.
- **Gemini:** ingen ny modell; mappingtabellen uendret (fortsatt ingen kolonne
  for `gemini-4-carbon`, fortsatt ingen navngitt rad for de tre eldre kuraterte
  id-ene). Carbons pris ($4/$20) og Argons formelle pensjonering (ruting til
  Carbon fra og med i dag, 15.12.2026 — se forrige runde) begge som varslet.
  Ingen endring.
- **xAI:** `grok-4.7`/`grok-4.3` uendret (samme kontekst/pris/`reasoning_effort`).
  Grok 4.20 fortsatt IKKE lagt til (se oppdatert åpent spørsmål). Den
  generelle reasoning-sidens trangere liste for `grok-4.3` (fra 7.12.2026)
  uendret på begge kilder denne runden — se oppdatert åpent spørsmål. Ingen
  endring.
- **Mistral:** `mistral-large-4`/`ministral-14b-2512` uendret.
  getting-started/models lister nå flere tredjeparts-modeller i
  generalist-gruppen (GLM 5.3/5.3 Flash/5.4, DeepSeek V4.1 Flash) — samme
  status som tidligere sett Z.ai/GLM-oppføringer (24.8.2026): ikke Mistrals
  eget flaggskip-spor, utenfor kuratert-kun-regelen. Mistral Large 3/Medium
  3.5/Small 3.2/Magistral Small 1.2/GLM 5.2 bekreftet fortsatt i
  pensjonerings-tabellen med uendrede datoer. Ingen endring.
- **Groq:** `console.groq.com/docs/models` uendret for `openai/gpt-oss-120b`/
  `-20b` (Production-tier, 131 072 kontekst). `/docs/deprecations` bekrefter
  Llama-paret (`llama-3.1-8b-instant`, `llama-3.3-70b-versatile`) avviklet
  16.8.2026 med migreringsmål `openai/gpt-oss-20b`/`-120b` (og
  `qwen/qwen3.6-27b` for det siste) — samme dato som tidligere notert, ingen
  av dem i vår kuraterte liste uansett. Ingen ny produksjonsklar multimodal
  chat-modell. Ingen endring.
- `npm run check:models` (keyless): ingen statisk drift; OpenRouter-probe 469
  modeller, alle fire felt (`input_modalities`/`output_modalities`/`created`/
  `pricing.completion`) intakte.

Ukentlig review 2026-12-21 (scheduled agent, ingen leverandørnøkler —
platform.claude.com/docs/en/docs/about-claude/models, developers.openai.com/
api/docs/models, aistudio.google.com/docs/models, /docs/models/gemini-helium,
/docs/models/gemini-4-hydrogen, /docs/openai, /docs/pricing,
/docs/whats-new-gemini-helium, docs.grok.com/developers/models,
/developers/models/grok-4.3, /developers/model-capabilities/text/reasoning,
docs.mistral.ai/getting-started/models, /models/mistral-large-4-0.md,
console.groq.com/docs/models, alle sjekket samme dag; `npm run check:models`
keyless):

- **Gemini — DRIFT, kuratert liste endret.** **Gemini Helium**
  (`gemini-helium`) erstattet Gemini 4 Hydrogen i samme slot. Googles egen
  migreringsside sier det rett ut: «Gemini Helium succeeds Gemini Hydrogen for
  high-volume workloads, parallel subagents, computer use, coding»
  (aistudio.google.com/docs/whats-new-gemini-helium, sjekket 21.12.2026) —
  samme pris ($1.50/$7.50, samme gratis-tier, aistudio.google.com/docs/pricing),
  samme delte 1 048 576 inn+ut-budsjett som Carbon/Argon/Neon → samme 900K-gulv.
  Tekst/bilde/video/lyd/PDF inn, kun tekst ut (kuratert-regel #2 innfridd).
  Hydrogen selv bærer INGEN pensjonerings-merknad (aistudio.google.com/docs/
  models/gemini-4-hydrogen, fortsatt «Stable») — beholdt i
  `MODEL_CONTEXT_TOKENS` og begge regex for et lagret valg, som ved hvert
  tidligere samme-slot-bytte i dette dokumentet.
  **`reasoning_effort` VERIFISERT, sterkere enn Hydrogen/Neon fikk:**
  mappingtabellen (aistudio.google.com/docs/openai, sjekket 21.12.2026) har
  fått en ny `minimal`-rad — `gemini-helium` er navngitt BY ID som den ENESTE
  Gemini 4-modellen den ikke gir 400 på («Not supported» for de andre), og
  `xhigh`-cellen navngir nå Helium i tillegg til Neon og Hydrogen. Ingen
  `none`-rad, samme «cannot be turned off for Gemini 3 or Gemini 4
  models»-ordlyd som resten av familien. **Rettet:** `gemini-helium` lagt til
  `OPENAI_REASONING_RE`, `OPENAI_ALWAYS_REASONS_RE` og `XHIGH_AT.gemini`
  (`src/shared/ai-provider-profile.ts`) som literal id, samme mønster som
  Argon/Hydrogen/Neon. Vårt nivå-skjema har ingen egen «minimal»-knapp (vi
  sender `low` for laveste PÅ-nivå), så den nye raden endrer ikke hvilke nivåer
  menyen tilbyr — bare bekrefter at ingen av våre sendte verdier 400'er.
  Verifisert i `npm run test:ai-chat` («gemini-helium»-assertions: low→xhigh i
  `thinkingLevels`, reasoning_effort medium/low i request-forming). **Live
  spørsmål med ekte nøkkel gjenstår (Emil, MAINTENANCE.md rad 2).**
- **Anthropic:** modelloversikten stemmer ord for ord med tabellen i §
  Anthropic (Fable 5.2/Opus 5.5/Sonnet 5.5/Haiku 5.5 current, samme
  priser/kontekst/retirement). Mythos 5.2 fortsatt kun «limited availability»
  (nå lenket til en «Cyber Verification Program»-artikkel i stedet for navngitt
  prosa — samme ikke-selvbetjente status). Ingen endring.
- **OpenAI:** GPT-6.3 Astra/6.2 Sol/6.1 Terra/6 Luna uendret — samme id-er,
  kontekst (1,05M totalt/922K input/128K output) og `reasoning.effort`-
  verdilister som forrige runde (Astra/Sol low..max uten `none`; Terra/Luna
  none..max). Ingen nytt lansert. Ingen endring.
- **xAI:** `grok-4.7`/`grok-4.3` uendret (samme kontekst/pris). Grok 4.20
  fortsatt IKKE lagt til. Kilde-uoverensstemmelsen for `grok-4.3` fra
  7.12.2026 UENDRET: den generelle reasoning-siden sier fortsatt bare `none,
  low, medium` (ingen `high`/`xhigh`), modellens egen side sier fortsatt hele
  listen `none, low, medium, high, xhigh` med default `low` — begge sjekket
  21.12.2026, ingen bevegelse i noen retning siden forrige runde. Ingen
  kodeendring; fortsatt den nyere, mer spesifikke egen-modellsiden som avgjør.
- **Mistral:** `mistral-large-4`/`ministral-14b-2512` uendret — samme
  id-tvetydighet på model-card-siden som før (siden viser «mistral-large-4-0»,
  ikke «mistral-large-4»; test:live 2.11.2026s direkte `/v1/models`-sonde er
  fortsatt den sterkere kilden, se review 2026-12-07). **Nytt sett, IKKE
  kuratert:** `getting-started/models` lister nå **Mistral 5 Nano** og
  **Mistral 5 Flash** (open-weight MoE, v5.0) øverst i generalist-gruppen, ved
  siden av Large 4/Medium 3.5/Ministral 3 14B — siden gir verken API-id,
  kontekst, pris eller bilde-input for noen av de to, så det er ikke nok til å
  vurdere dem mot kuratert-regel #2 uten å gjette. **Nytt åpent spørsmål, se
  under** — ikke gjort her uten en model-card-side eller en direkte sonde.
- **Groq:** `console.groq.com/docs/models` uendret for `openai/gpt-oss-120b`/
  `-20b` (Production-tier, 131 072 kontekst, samme pris). Ingen ny
  produksjonsklar multimodal chat-modell. Ingen endring.
- `npm run check:models` (keyless): ingen statisk drift; OpenRouter-probe 484
  modeller, alle fire felt intakte. `npm run typecheck`, `test:ai-chat` og
  `test:model-curation` kjørt grønt etter Helium-endringen.

## Claude Opus 5.6 og Sonnet 5.6 (22.12.2026)

Lansert 21.12.2026, samme pris og 1M-vindu som 5.5-paret, som de erstatter i
menyen. Opus 5.6 er også ny standard (Emil, 22.12.2026). Den ukentlige
reviewen 21.12 så dem ikke. Kilder, alle lest 22.12.2026:
platform.claude.com/docs/en/models/{opus,sonnet}-5-6/{overview,whats-new-*},
/build-with-claude/effort, /thinking/reference/configuration og
/refusals-and-fallback.

- Thinking kan ikke slås av på noen av dem: `disabled` og `between_tools` er
  begge 400. Begge står derfor i `ANTHROPIC_ALWAYS_THINKS_RE` («Av» → effort
  low, ikke noe thinking-felt).
- Effort low..max, default `medium` (Sonnet 5.5 hadde `high`; vi setter alltid
  effort selv).
- Klassifikatorer og server-side fallback som for 5.5 (`hasClassifiers`).
- Øvrige brudd fra 5.5 treffer ikke forespørselen vår: ingen tvunget
  `tool_choice`, ingen samplingparametre, ingen computer/text-editor-verktøy.
- Krever 30 dagers datalagring hos Anthropic; en organisasjon med zero data
  retention uten unntak får 400 fra Opus 5.6.
- **Uverifisert:** ingen live forespørsel med nøkkel, og websøk-verktøyets
  versjon er ikke dokumentert per modell (vi sender samme som til 5.5).

## Full gjennomgang 22.12.2026 (bedt om av Emil)

Alle leverandørers dokumentasjon lest, og test:live med appens nøkler. Disse
radene overstyrer eldre tekst og de åpne spørsmålene de svarer på.

- **Gemini 4 Carbon:** tenkenivåer lukket. aistudio.google.com/docs/openai sin
  «Gemini 4»-kolonne omfatter Carbon (navngitt i `minimal`-fotnoten): low,
  medium, high, ingen av. Lagt i begge regex. **Ikke prøvd live** (429, ingen
  gratiskvote).
- **Mistral Large 4:** docs.mistral.ai/models/mistral-large-4-0 oppgir nå
  `reasoning_effort` low/medium/high (standard high), ingen `none`. Lagt i
  begge regex; test:live besto på medium, high og av (→ low).
- **Mistral 5 Nano/Flash:** lukket, se tabellen over hostede tjenester.
- **Claude Opus/Sonnet 5.6, Haiku 5.5, Fable 5.2:** test:live 36/36; 5.6 også
  med av, og Opus 5.6 med max, uten degrade-retry.
- **Gemini Helium** 9/9 (xhigh/av ikke prøvd, 503). 3.8 Flash overbelastet,
  Carbon/Neon/3.1 Pro 429.
- **OpenAI og xAI:** ingen nyere modeller, ingen utfasing av våre. Ingen
  kreditt på kontoene, så ingenting prøvd live.
- **Gemini 3.1 Pro Preview:** ikke lenger dyrere enn Carbon (Carbon er $4/$20
  fra 1.12.2026), så grunnlaget for å fjerne den er borte. Beholdt.
- **Gemini 3.8 Flash ut av menyen** (Emil, 22.12.2026): Helium er nyere, har
  flere tenkenivåer og koster det samme fra 1.1.2027 ($1.50/$7.50). Helium er
  ny «Anbefalt». Et lagret valg av 3.8 Flash virker fortsatt.
- **Groq:** `openai/gpt-oss-120b`/`-20b` tar **kun tekst inn** (Groqs
  modellsider og OpenRouters liste sier det samme). Bildemodellene deres er
  bare Preview. Emils valg 22.12.2026: de blir stående, merket «Kun tekst», med
  bildeverktøyene avslått (`TEXT_ONLY_MODEL_RE`, `modelReadsImages`). Ikke
  prøvd live (ingen nøkkel).

## Standardmodeller og fallback (Emil, 27.9.2026)

- **Standard:** `claude-opus-5-6` for Anthropic (fra 22.12.2026) og `gpt-6.2-sol` for OpenAI
  (`DEFAULT_AI_MODELS` i `src/shared/defaults.ts`, speilet i `DEFAULT_MODELS`
  i `ai-models.ts`). Gjelder bare brukere uten lagret modell — et lagret valg
  står. «Anbefalt»-hinten følger standarden; Sonnet 5 (nå Sonnet 5.5, se
  under) fikk den nye `ai.modelHintValue` («Raskere og rimeligere, fortsatt
  sterk»), som er faktisk: Anthropic oppgir Fast mot Moderate latens og
  $2/$10 mot $4/$20. **Urørt av denne runden** — GPT-6.1 Sol kom inn
  2026-10-05 som et nytt mellomsjikt, ikke standarden (se § OpenAI).
- **Server-side fallback gjelder nå Opus 5, 5.5 og Sonnet 5.5 i tillegg til
  Fable** (`hasClassifiers` = `/fable|mythos|opus-5|sonnet-5-5/` i
  `chatAnthropic`; Opus-delen Emils valg 27.9.2026, Sonnet 5.5 lagt til
  2026-10-05 etter at Anthropics egen dokumentasjon bekreftet
  klassifikatorer for den også — se § Anthropic, review 2026-10-05).
  Refusals-siden (platform.claude.com/docs/en/build-with-claude/refusals-and-fallback)
  sier at Fable 5.1, Fable 5, Opus 5.5, Opus 5 og Sonnet 5.5 alle har
  sikkerhetsklassifikatorer som kan avslå med `stop_reason: "refusal"`, og
  at `fallbacks: "default"` + `server-side-fallback-2026-07-01` virker for
  dem. Begrunnelse: Opus 5.5 kjører en biologi-klassifikator i tillegg til
  cyber, og et avslag på et spørsmål om en biologi-artikkel gir leseren
  ingenting, mens fallback gir svar fra modellen Anthropic anbefaler for den
  kategorien. En kategori uten anbefalt fallback ender fortsatt i avslaget.
  Sonnet 5 (IKKE 5.5) og Haiku 4.5 har ingen klassifikatorer og får ingen
  fallback. **Haiku 5.5 er et tredje tilfelle** (lagt til 2026-10-12, se §
  Anthropic): den FÅR klassifikatorer («Safety classifiers can decline a
  request», whats-new-haiku-5-5), men Anthropics egen side sier «Server-side
  fallback isn't available» for den — så den er bevisst utenfor
  `hasClassifiers` selv om den avslår som de andre.
- **Svaret sier hvem som svarte.** Et svar fra fallback-modellen bærer en
  `fallback`-innholdsblokk (`{from:{model}, to:{model}}`, «What the response
  contains» på samme side); `chatAnthropic` leser `to.model` fra siste blokk
  og returnerer den som `fallbackModel`. Den leses fra blokken og ikke fra
  `final.model`, fordi `message_start` fortsatt navngir den valgte modellen
  ved et avslag midt i strømmen. Panelet og markeringsboblen viser «Besvart
  av {modell}» (`FallbackChip.tsx`), ellers ville menyvalget ikke holdt i
  det stille. Ved avslag midt i strømmen fortsetter fallback-modellen fra den
  delvise teksten («nothing you have already received is invalidated»), så
  teksten vises sammenhengende uten opprydding.
- **Fortsettelse etter en pause (pause_turn) etter et bytte:** den
  avslående modellens thinking/redacted_thinking/connector_text før SISTE
  `fallback`-blokk må ut av det vi sender tilbake, mens selve blokken skal stå
  på samme plass («Continuing the conversation» på samme side). Løkken sendte
  alt uendret — en 400 midt i svaret, latent for Fable siden fallback kom inn,
  og nå også for Opus. `echoPausedTurn` i `ai-chat.ts` filtrerer etter
  tabellen der; testet i `test:ai-chat`.
- Verifisert i `npm run test:ai-chat` (fallback-forespørsel for Opus 5/5.5 og
  Sonnet 5.5, ingen for Sonnet 5, `fallbackModel` fra overleveringsblokken).
  **Et ekte avslag er ikke fremprovosert** — det krever et innhold
  klassifikatoren slår ut på.

## Anbefalt mapping «Tenkeinnsats»

**Menyen tilbyr de nivåene modellen tar, og ingen andre** (Emil, 2026-11-27;
`thinkingLevels` i `src/shared/ai-provider-profile.ts`, som forespørselen også
bruker, holdt av `test:ai-chat`):

| Modell | Nivåer i menyen |
|---|---|
| GPT-6.3 Astra, GPT-6.2 Astra (legacy), GPT-6.2 Sol, GPT-6.1 Sol (OpenAI og ChatGPT-abonnement) | Lav – Maksimal (`low` … `xhigh`, `max`); ingen «Av» |
| GPT-6.1 Terra, GPT-6 Luna (samme to) | Av – Maksimal |
| Grok 4.5–4.7 (xAI) | Lav – Ekstra høy |
| Grok 4.3 (xAI) | Av – Ekstra høy |
| Gemini Helium, Gemini 4 Neon (Google) | Lav – Ekstra høy |
| Gemini 4 Argon, gpt-oss (Groq) | Lav – Høy |
| Mistral Medium 3.5 / Small 4 | Av, Høy |
| Claude | Det API-ets egen kapabilitetsliste sier når den finnes, ellers Lav – Høy; «Av» unntatt for Fable-familien og Opus 5.5; Haiku 4.5 og eldre ingen |
| Azure-deployment | Av – Høy (navnet sier ikke hvilken modell det er) |
| Alt annet som får `reasoning_effort` | Av – Høy, uten «Av» for modellene i `OPENAI_ALWAYS_REASONS_RE` |
| Modeller forespørselen ikke sender noe til (Gemini 4 Carbon, Mistral Large 4 …) | Feltet vises ikke |

`xhigh`/`max` for OpenAI er lest i [OpenAIs modelloversikt](https://developers.openai.com/api/docs/models)
2026-11-27 («Reasoning»-raden per modell, og GPT-6.1 Sols egen side) og
gjelder bare de eksakte id-ene hos OpenAI og på abonnementet – samme id bak
OpenRouter, et eget endepunkt eller Azure stopper på Høy. `xhigh` for Grok og
Gemini bygger på kildene ved `OPENAI_REASONING_RE`.

**Kjørt mot leverandørene 2026-11-27** (`npm run test:live -- --provider=…
--model=… --thinking=max`, flagget kom samme dag; før det sendte live-testen
alltid `medium`):

- ChatGPT-abonnementet, `max`: GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Sol,
  GPT-6.1 Terra og GPT-6 Luna, 9/9 hver, én forespørsel (nettet for avviste
  parametre slo ikke inn).
- Gemini, `xhigh`: `gemini-4-hydrogen` svarte i én forespørsel (bildespørsmålet
  fikk 503 fra Google, uten sammenheng med nivået). `gemini-4-neon` ble ikke
  prøvd (429, kvoten brukt opp).
- **Ikke prøvd:** OpenAI-API-et (`ai-no-credit`) og xAI (`ai-no-credit`). `max`
  på API-nøkkelen hviler på dokumentasjonen alene.

Én forespørsel viser at nivået ikke avvises, ikke at modellen tenker mer enn
på Høy.

Lagret valg skrives aldri om ved modellbytte: en modell som ikke tar nivået
får nærmeste nivå over, ellers sitt høyeste (`effectiveThinking`) – Maksimal
på Astra er Høy på en modell som stopper der og Maksimal igjen ved retur, og
«Av» på en modell som ikke kan slutte å resonnere er dens laveste.

| Valg | Opus 5 / Sonnet 5 / Haiku 5.5 | Fable 5 / 5.1 / 5.2, Opus 5.5 / 5.6, Sonnet 5.6 | Sonnet 5.5 | Haiku 4.5 (legacy) | gpt-5.6, GPT-6 Sol/Luna | GPT-6.3 Astra, GPT-6 Astra, GPT-6.1 Sol, grok 4.5–4.7, gpt-oss, gemini-4-argon/hydrogen/neon | Mistral Medium 3.5 / Small 4 |
|---|---|---|---|---|---|---|---|
| Av | `{type:"disabled"}` | umulig (→ effort low) | `{type:"between_tools"}` | utelat | `none` | umulig (→ `low`) | `none` |
| Lav/Middels/Høy | `adaptive` + effort low/medium/high | effort low/medium/high | `adaptive` + effort low/medium/high | ikke støttet (utelat) | low/medium/high | low/medium/high | `high` (eneste på-verdi) |

Defaults: anthropic `claude-opus-5-6` + Middels (fra 22.12.2026); openai
`gpt-6.2-sol` + medium.
Heuristikk: effort kun når id matcher `haiku-[5-9]` ELLER ikke matcher `haiku`
i det hele tatt (fallback i `anthropicTraits` skiller ikke videre på
Opus/Sonnet/Fable-generasjon — «alwaysThinks» slår bare inn for
`fable|mythos|opus-5-[56]|sonnet-5-6`, og explicit-off for `sonnet-[5-9]|opus-[5-9]|haiku-[5-9]`,
som Sonnet 5.5 også treffer; den AV-mekanismen («disabled» vs «between_tools»)
avgjøres separat av en egen `betweenToolsOff`-sjekk, `/sonnet-5-5/i`, som Haiku
5.5 ikke treffer — den får plain `disabled` som Opus 5/Sonnet 5). Haiku 4.5 og
eldre (`isLegacyHaiku`, `/haiku/i` uten `haiku-[5-9]`) alltid uten thinking.
OpenAI-stil: `reasoning_effort` sendes for
`OPENAI_REASONING_RE` (`gpt-[5-9]|o[0-9]|grok-4.[3567]|gpt-oss|gemini-4-(argon|hydrogen|neon)|gemini-helium`,
gemini-4-argon lagt til 19.10.2026, grok-4.3 lagt til 9.11.2026,
gemini-4-hydrogen lagt til 16.11.2026 (gemini-4-carbon, lagt til kuratert
liste samme dag, er BEVISST utenfor — ingen kolonne i mappingtabellen, se §
Hostede kompat-tjenester), gemini-helium lagt til 21.12.2026 da den erstattet
gemini-4-hydrogen i den kuraterte listen — se § Hostede kompat-tjenester), og «Av» blir
`low` i stedet for `none` for `OPENAI_ALWAYS_REASONS_RE` (grok-4.3 IKKE med
der — den dokumenterer `none`, så «Av» sender det direkte)
(`gpt-6\.3-astra|gpt-6-astra|gpt-6\.1-sol|gpt-6\.2-(astra|sol)|grok-4.[5-7]|gpt-oss|gemini-4-(argon|hydrogen|neon)|gemini-helium`
— current as of 2026-12-21 (gemini-helium replaced gemini-4-hydrogen in the
curated list that day, same regex membership); this table's prose otherwise
still reflects the 2026-11-27 snapshot and is due a fuller refresh). Mistral: `MISTRAL_REASONING_RE`
(`mistral-medium-2604`/`-3.5`/`-latest`, `mistral-small-2603`/`-latest`)
sender `high` for alle på-nivåer og `none` for «Av» — Mistral dokumenterer
bare de to verdiene (5.10.2026).
