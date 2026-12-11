# PDFX — Veikart

Mål: en poliert, moderne PDF-leser og -annotator for Windows, med et informasjonsarkitektur og verktøysett som holder mål mot bransjens beste lesere. Hver fase skal gi en brukbar app. Detaljert funksjonsspesifikasjon: [docs/SPEC.md](docs/SPEC.md).

**Arkitektur (besluttet 2026-07-09, skrivemotoren byttet 2026-07-16):** Electron + electron-vite + React + TypeScript. pdf.js (pdfjs-dist v6) er **lesemotoren** (rendering, tekstlag, søk, TOC). **EmbedPDF (@embedpdf/pdfium + @embedpdf/engines, MIT/BSD-3) er annoteringsmotoren** — den skriver standard PDF-annotasjoner med appearance streams bak et typet `AnnotationEngine`-grensesnitt i hovedprosessen (`src/main/annotation-engine-embedpdf.ts`), og repoet er omlisensiert til MIT. Annotasjoner tegnes av vårt eget React-overlegg — vi bruker ikke pdf.js sitt redigeringslag (det mangler underline/strikeout/notater og har kjente feil). Dette er samme arkitektur som Zotero/Okular. *Erstattet:* mupdf (offisiell WASM, npm) var den opprinnelige skrivemotoren, og fordi den er AGPL sto distribusjonsspørsmålet åpent til fase 8-porten. Den er nå degradert til devDependency og brukes bare som uavhengig verifikator i `npm run test:engine`/`bench:engine` — den følger ikke med i release-bygg og skal aldri importeres fra `src/`.

## Fase 1 — Skjelett + minimal leser ✅ (påbegynt 2026-07-09, kjernen ferdig)
- [x] Electron + React + TS-oppsett med typesjekk og produksjonsbygg
- [x] pdf.js-rendering med virtualisert kontinuerlig rulling, tekstlag (markering), zoom (Ctrl+hjul/pinch, tilpass bredde)
- [x] Husker siste leseposisjon + zoom per fil; nylige filer; tema lagres
- [x] Åpning via kommandolinje/«Åpne med» (argv), single-instance med `second-instance`-ruting
- [x] Vindusstørrelse/-posisjon huskes; dra-og-slipp av PDF
- [x] Lesemodus: Dag/Sepia/Natt + distraksjonsfri modus (verktøylinjen skjules, vises ved å peke mot toppen, Esc avslutter)
- [x] Myk zoom: pinch/Ctrl+hjul som CSS-transform under gesten, skarp gjentegning ved ro, fokuspunkt bevares; canvas-bytte uten hvit blink; horisontal panorering ved zoom (levert 2026-07-09)
- [x] Fullskjerm via F11/knapp/Esc (levert 2026-07-09)
- [x] electron-builder NSIS-installer med `fileAssociations` for .pdf (per-bruker, uten admin; «Åpne med»-oppføring, kaprer ikke standardapp) + app-ikon (levert 2026-07-10 — `npm run dist` → `release/PDFX-Setup-*.exe`)
- [x] Jump List («Recent»-kategori) i oppgavelinjen + AppUserModelId (levert 2026-07-10)

## Fase 2 — Leseopplevelse + temaer (Emils prioritet nr. 1)
- [x] Justerbar **kontrast** og **lysstyrke** per lesemodus (glidere i «aA»-panelet, lagres per tema); Auto-tema som følger Windows (levert 2026-07-09)
- [x] Hold skjermen våken (powerSaveBlocker) (levert 2026-07-09)
- [x] Flytende sidetall-pille nede til høyre i distraksjonsfri modus (klikk = gå til side) (levert 2026-07-09)
- [x] Venstre sidepanel med Miniatyrer + Innholdsfortegnelse (TOC); klikk for å hoppe (levert 2026-07-09)
- [x] To-siders oppslag: knapp i verktøylinjen, radlayout i `src/renderer/src/rotation.ts`, leseposisjonen re-ankres over relayouten; sidene parres strengt (1-2, 3-4) — «forside alene» er ikke med (levert 2026-07-15)
- [ ] «aA»-panel: rulleretning (vertikal kontinuerlig / horisontal én-side)
- [ ] Beskjær marger
- Merk: «klikk midt på siden skjuler alt» er en iPad-gest; på desktop bruker vi knapp/F11 + pek-mot-toppen for å hente verktøylinjen (bevisst tilpasning)

## Fase 3 — Navigasjonsdybde + søk
- [x] Navigasjonshistorikk: «Tilbake til s. N»-pille etter alle hopp (lenker, TOC, miniatyrer, gå-til-side); full tilbake-stakk (levert 2026-07-09)
- [x] Frem-navigasjon: Alt+← / Alt+→, frem/tilbake-knapper i verktøylinjen og «Frem til s. N»-pille (levert 2026-07-09)
- [x] Pinch-zoom snapper til tilpass-bredde/-høyde/-side når man slipper nær (levert 2026-07-09)
- [x] Navigasjonspillene fader ut etter dødtid; våkner ved navigering eller hover i hjørnet (levert 2026-07-10)
- [x] Dokumenter åpnes med hele første side synlig (fit-page, sentrert — ikke avkuttet vertikalt); lagret posisjon/zoom overstyrer (levert 2026-07-10)
- [x] Klikkbare hyperlenker i dokumentet: interne mål med presis Y-posisjon, eksterne åpnes i nettleser (levert 2026-07-09)
- [x] Kontekstmeny ved tekstmarkering v1: Kopier, Nettsøk, Ordbok, Oversett (levert 2026-07-09)
- [x] Søkelinje (Ctrl+F): skill store/små bokstaver, hele ord (æøå-sikker), resultatliste med utdrag, treffmarkering på siden, F3/Shift+F3, søkehopp gir tilbake-pille (levert 2026-07-09)
- [x] Marker alle treff samtidig (dempet bakgrunnsmarkering bak det aktive treffet, løst per montert side) + søkehistorikk med «tøm» (siste 10, pil-navigasjon; levert 2026-07-29)
- [x] **Bokmerker-fane** (levert 2026-07-29) — fjerde sidepanelfane: bokmerk gjeldende side med B eller knappen, gi navn inline, klikk hopper (med tilbake-pille), lagres per fil ved siden av leseposisjonen på alle tre plattformene. Drag-omorganisering utgår: listen sorteres etter sidetall

## Fase 4 — Annoteringsfundament (Emils prioritet nr. 2)
Grunnmuren levert 2026-07-09: mupdf `AnnotationEngine` skriver Highlight (5 farger)/Underline/StrikeOut/Squiggly/notater som standard PDF-annotasjoner med appearance streams, inkrementell lagring og atomisk filbytte.
- [x] Eksisterende annotasjoner leses inn ved åpning (enumerert via pdf.js) og er klikkbare
- [x] Klikk/høyreklikk på annotasjon → egenskaper-popover: bytt farge, rediger notattekst, slett — også annotasjoner fra andre apper (motoren adresserer via PDF-objektnummer; rundtur verifisert)
- [x] Squiggly (bølgestrek) i kontekstmenyen
- [x] Merknader-fane i sidepanelet: alle annotasjoner gruppert per side med farge/tekst/forfatter; klikk hopper, hover-slett
- [x] Sømløs dokument-gjenåpning etter redigering (én pdf.js-worker per dokument)
- [x] Kommentar kan knyttes til ALLE annotasjonstyper via popoveren, ikke bare notater (levert 2026-07-09)
- [x] Angre/gjør om for annotasjoner: Ctrl+Z / Ctrl+Shift+Z (også Ctrl+Y) som inverterbare motoroperasjoner — fungerer også på tvers av dokument-gjenåpninger (levert 2026-07-09, opprinnelig fase 5-punkt)
- [x] «Armert verktøy»-flyt: tekstmarkeringsverktøyene armes fra verktøylinjen, merker utvalget ved museslipp og forblir aktive til neste utvalg (Esc slår av) (levert 2026-07-16)
- [x] Egendefinert fargevelger + opasitetskontroll: fargehjul bak «+» i markeringsmenyen som husker de sist valgte fargene (levert 2026-07-12), opasitetsglider per verktøy i verktøyvalgene (levert 2026-07-25)
  - **Fargehjulet i verktøylinjen også** (2026-10-24, Emil: «ikke paritet
    med kontekstmeny og toolbar»): samme `CustomColorPicker` bak «+» i
    verktøylinjens farge-rader for penn/tusj og tekstmarkeringene, samme
    lagrede liste (`addCustomColor`). Og hjulet selv slipper ut av menyens
    rulleboks (PR #59): `.color-picker-pop` er `position: fixed`, målt fra
    «+»-knappen, over den når det er plass og under ellers — en
    `overflow: auto` på menyen klippet det til en stripe.
  - **Ctrl+N åpner en fil** (2026-10-24, Emils ønske: «som plusstegnet i
    fanebaren»): `file.open` har `mod+o` OG `mod+n` som standard; nytt vindu
    er fortsatt Ctrl+Shift+N.
  - **Fargeraden bryter linje** (2026-10-24, Emil etter v0.71.0: «merkelig
    hvordan farge-prikkene komprimeres, men ikke de som er custom»): med tre
    husket farger ble raden bredere enn tekstboksens popover (248 px), og en
    flex-prikk krymper som standard — de faste ble ovaler, de huskede sto i
    sin egen innpakning og holdt bredden. `.color-row` har `flex-wrap: wrap`
    og hver prikk `flex: none` — og siden (Emil, samme kveld: «bedre om vi
    ikke får overflow … heller litt bredere, uavhengig av om custom farger
    ligger der») er popoveren 320 px og en verktøymeny med fargerad 324 px
    (`.tool-menu:has(.color-row)`; håndens ene bryter beholder 218), nok til
    fem palettfarger, tre huskede og «+» på én linje: 9 × 23 + 8 × 9 = 279,
    pluss radens 16 og boblens egen innpadding. Bryting står igjen bare som
    sikkerhetsnett. Tekstverktøyets egen meny i verktøylinja fikk
    også hjulet og de huskede fargene (popoveren for en tekstboks hadde dem).
    Og hjulet selv: Emil så «bare hex» — den 26 px fargeruta som åpner
    systemets fargedialog leste som enda en farge, ikke som en knapp. Den
    tegnes nå som en regnbuering rundt fargen den står på, med tooltip «Åpne
    fargevelgeren – hjul, RGB og hex». Poppen BLIR i menyens DOM: en portal
    til body ble prøvd og forkastet, fordi menyene lukker på pointerdown
    utenfor sitt eget element, så første klikk i poppen lukket menyen under.
- [x] **Interop-port**: PDFX-annoterte filer åpner med identisk visning i Edges innebygde viser — Emils manuelle test, godkjent som tilstrekkelig 2026-08-02 (Acrobat/SumatraPDF-matrisen utgår som krav; Edge er uansett interop-baren, jf. plattformparitetsregelen)

## Fase 5 — Fullt annoteringsverktøysett
- [x] Penn og gjennomskinnelig markeringstusj: frihåndstegning med coalesced pointer events, farge- og breddevalg per verktøy, skrives som standard Ink-annotasjoner (rundtur verifisert); Esc avslutter verktøyet (levert 2026-07-10)
- [x] Viskelær: sletter hele strøk med presis punkt-til-segment-trefftest; angrbart (levert 2026-07-10)
- [x] ~~Angre/gjør om som inverterbare motor-operasjoner; hurtigtaster~~ (levert 2026-07-09)
- [x] Former: rektangel, ellipse, linje og pil — dra for å tegne med live forhåndsvisning; farge/bredde-valg; skrives som Square/Circle/Line-annotasjoner (pil = Line med ClosedArrow-ende; rundtur verifisert) (levert 2026-07-10)
- [x] Fritekst på siden: klikk med tekstverktøyet → skriv → FreeText-annotasjon med riktig DA (tekstfarge, Helv 12) (levert 2026-07-10)
- [ ] Trykkfølsom penn (krever polygon-appearance i stedet for enkel Ink-bredde — utsatt bevisst for interop)
- [ ] Lasso-multivalg for blekk
- [x] Flytt/endre størrelse på former og fritekst med håndtak (levert 2026-07-29) — hjørnehåndtak for firkant/ellipse/fritekst/blekk (blekket skalerer strekene), endepunkthåndtak for linje/pil, og **endene på en tekstmarkering kan dras** slik at en for kort utheving rettes i stedet for å slettes og tegnes på nytt (ordsnapping, `src/renderer/src/text-range.ts`). Krevde at `ModifyAnnotationRequest` tar ny geometri (`quads`/`strokes`) i begge skrivestier. Bevisste grenser: bare urotert visning, ingen resize av notatbobler
- [ ] Verktøysett-system i verktøylinjen (tilpassbare grupper)

## Fase 6 — Annotasjonspanel + eksport (Emils prioritet nr. 3)
- [x] Merknader-fane: liste gruppert per side; klikk for å hoppe; slett enkeltvis (levert med fase 4)
- [x] **Eksporter annotasjonssammendrag** som Markdown, HTML og ren tekst — inkluderer faktisk markert tekst (hentet via quad/tekst-geometri), kommentarer og forfatter, gruppert per side (levert 2026-07-09)
- [x] Markert tekst-utdrag i selve listen («utdrag» — kommentar som andrelinje) (levert 2026-07-10)
- [x] Søk i merknader + fargefilter (5 palettfarger, kombinerbart med søk) (levert 2026-07-10)
- [x] Tøm alle med bekreftelse (levert 2026-07-29) — én angrehandling: ny `batch`-variant i undo-stakken, én reload og én samletoast for hele operasjonen
- [ ] «Annoterte sider»: ny PDF med kun sider som har annotasjoner

## Fase 6.5 — Faner (Emil ønsker dette tidlig, trukket frem fra fase 7)
- [x] Fanelinje for flere åpne dokumenter: klikk/klikk-på-✕/midtklikk lukker, + åpner, Ctrl+Tab / Ctrl+Shift+Tab veksler, Ctrl+W lukker, Ctrl+O åpner; bakgrunnsfaner beholder full tilstand (scroll, zoom, angre-stakk) og leseposisjon lagres ved fanebytte (levert 2026-07-10)
- [x] Dra faner for å endre rekkefølge; «lukk andre faner»-meny (levert 2026-07-29) — dra bytter plass live i linja (ingen protokollendring: main svarte allerede `'same'` når slippet skjer i eget vindu), meny med «Lukk andre faner» som spør om én fane om gangen, og Ctrl+Shift+PageUp/PageDown for tastaturet («Lukk faner til høyre» og «Flytt til venstre/høyre» tatt ut av menyen 2026-10-28, «Kopier sti» inn ved siden av «Vis i Filutforsker»)
- [x] **En fane dras som en fil** (2026-09-17, Emils ønske: «dra fanen inn i
  et annet vindu skal fungere som en filopplastning»). Fanelinja avbryter
  HTML5-draget og ber main om `webContents.startDrag` med dokumentets sti —
  samme OS-drag som Utforsker starter. Dermed kan fanen slippes overalt der en
  fil kan slippes: i et annet PDF Scholar-vindu (som tar den gjennom sin
  vanlige fildropp — samme hint og samme kolonnevalg som en PDF fra OS-et), i
  et opplastingsfelt i nettleseren, i en e-post, i en mappe. Mottakervinduet
  melder `file:drop-landed`; først da lukker kildevinduet fanen (utkastet
  følger stien i main som før). Slipp på skrivebordet er nå OS-ets sak
  (Utforsker kopierer) — tear-off til nytt vindu bor i fanemenyen («Flytt til
  nytt vindu»), fordi ingen kan fortelle oss om noen andre tok imot slippet.
  Omorganisering i linja virker uendret (OS-draget fyrer fortsatt dragover på
  fanene). **Bare mus**: OS-dragløkka (DoDragDrop) slutter når knappen som
  var nede slippes, og uten knapp returnerer den aldri — main frøs for godt
  da en syntetisk dragstart prøvde (målt 2026-09-17, bygd app: ingen IPC,
  ingen DevTools). Fanelinja husker derfor pointerdown-typen og starter
  OS-draget kun for et musedrag med venstre knapp nede; berøring, penn og alt
  syntetisk beholder HTML5-draget og den gamle markørtesten
  (`tab:drop-at-cursor`: annet vindu → flytt, skrivebord → nytt vindu).
  Electron har ingen API for knappetilstand, så porten i fanelinja er hele
  vernet. Porten leser pointerdown-posten ALENE: DragEvent.buttons er 0 i
  Chromium, og en sjekk på den sendte hvert ekte musedrag ned reservestien —
  som limte stien inn som tekst OG åpnet nytt vindu (Emils første test,
  2026-09-17). Reservestien setter derfor ikke lenger text/plain. **Ctrl +
  dra** (Cmd på Mac) velger reservestien med vilje: flytt inn i et annet
  vindu eller riv løs til nytt vindu på skrivebordet, som før — det ene
  fil-draget ikke kan. Første forsøk var Shift, og det gjorde ingenting:
  Chromium starter aldri et drag fra Shift+mousedown på annet enn lenker og
  bilder (Shift+trykk betyr «utvid markeringen hit»), så hverken dragstart
  eller dragend fyrte (Emils andre test samme dag). Alt er utelukket fordi
  Alt+dra flytter vinduet på flere Linux-skrivebord; Ctrl+trykk er
  kontekstmeny-klikket på Mac, derav Cmd der.
  Ingen CDP-test av selve slippet: et ekte OS-drag krever en holdt museknapp.

- [x] **Fanelinja bærer bare faner** (2026-08-09): «Bibliotek» flyttet ned i
  verktøylinja som ikon, «Innhold» mistet etiketten (panelet har fire faner,
  ikke bare innhold), fanene kommer tilbake sammen med verktøylinja i
  fullskjerm, og en chevron i enden lister alle faner fra tre og oppover.
- [x] **Tekstboksens størrelse etterpå, og menyen med verktøyet armert**
  (issue #53 punkt 2, levert 2026-10-23): skriftstørrelsen kunne bare velges
  for NESTE boks — boksens egen meny hadde skrift og fet/kursiv, men ingen
  glider. Nå har den den samme glideren som tekstverktøyets meny, og en
  endring setter DENNE boksen om (boksen vokser til bokstavene, skriften
  beholdes; samme gulvregel som skriftbyttet). `fontSize` reiser som `font`:
  patch → `ModifyAnnotationRequest` → modellens `fontSize` i EmbedPDF, /DA i
  appenderen — og BEGGE motorene fikk samtidig ansiktet lest tilbake fra /DA
  (`readFreeTextFace` i `pdfium-annot-ops.ts`, `fontOfRes` i appenderen):
  modellen PDFium gir tilbake for en eksisterende boks bærer ikke noe ansikt,
  så HVER gjentegning (en omfarging, en flytting, nå en størrelse) satte en
  Courier-boks tilbake i Helvetica mens /DA fortsatt sa Courier — målt
  2026-10-23 med en sonde gjennom motoren; appenderen slapp i tillegg et
  skriftbytte på gulvet. Og med tekstverktøyet armert åpner
  et klikk på en eksisterende boks menyen VED SIDEN AV redigeringen (før: bare
  redigeringen; menyen kom kun av et klikk uten verktøy) — et klikk i menyen
  lagrer teksten først (redigeringens blur) og setter så boksen om.
  `test:engine` (størrelse etter skrift, i /DA), `test:appender` (skrift +
  størrelse i én patch, fargen beholdt, utseendet satt i Times 20) og
  `test:annot-edit` § 4–5 (glideren dobler bokstavene på siden, menyen sier
  24 pt, skriften overlever, boksen vokser; armert verktøy gir redigering OG
  meny) dekker det. Edges rad (størrelse, fet, kursiv) finnes dermed i begge
  menyer; verktøylinjens meny gjelder fortsatt neste boks.
- [x] **Skarp tekst ved alle zoomnivåer** (issue #53 punkt 1, levert
  2026-10-23): en leser så teksten «uskarp» ved de fleste zoomnivåer, og ±1 %
  kurerte det — Edge hadde det ikke. Årsaken var subpiksel-resampling av
  lerretet: sidene lå på brøkdels-piksler (sentrert ved (bredde − side)/2, og
  595,28 CSS-px er 892,9 enhetspiksler ved 1,5×), bitmapet var `floor(bredde ×
  dpr)` og ble strukket over boksen, og den adaptive kontrolleren kunne velge
  en tetthet under skjermens (1,12 på 1,25) etter hva gjennomstrømmings-
  anslaget tilfeldigvis leste — derav «ikke konsekvent». Nå snapper layouten
  (`buildRows`, `devicePixelRatio` i opsjonene) hver kant, hvert spor og
  summen til hele enhetspiksler, `PdfPage` dimensjonerer bitmapet fra den
  snappede boksen og mapper viewporten på det med render-transformen, og
  kontrolleren går i trinn (1, 1,25, 1,5, 2, 3). Målt i nettforhåndsvisningen
  ved 1,5×: 100 % gikk fra 321,78/892,9 enhetspiksler til 322/893 = bitmapet,
  115 % og 132 % like hele. pdf.js' egen viewer gjør det samme med
  `roundToDivide`. `test:rotation` § 9 dekker aritmetikken.
- [x] **«Dupliser fane»** (issue #53, levert 2026-10-23): en fane til på
  samme dokument, rett etter kilden og på siden den sto på — som en nettlesers
  duplisering (fanemenyen og Ctrl+Shift+K, Edges tastekombinasjon). Hva en
  fane husker er sted og zoom å gå tilbake til; delt visning er fortsatt
  stedet for å SAMMENLIGNE. Blokkeringen fra august (under) var alt betalt av
  to-dokument-splitten: `docRegistry` teller visningene foran hovedprosessens
  sett, den lokale dokumentbussen bærer en skriving fra den ene fanen til den
  andre, og utkastet er stiens — skitten i én er skitten i begge, og å lukke
  én spør ingenting så lenge den andre står (`closeTabAwait` sjekker
  tellingen). Det som faktisk gjensto: sti-oppslagene i `App.tsx` som fant ÉN
  fane per sti (`tabsOn` gir alle, den aktive først), og at kopien laster
  utkastet uten å kalle det «gjenopprettet». Økten folder duplikater tilbake
  til én fane ved omstart (`session.ts` holder én per sti) — bevisst, til noen
  savner det. `test:tab-duplicate` dekker det.
- ~~**Kopi av samme dokument i en ny FANE**~~ — **sløyfet (Emil 2026-08-09)**,
  etter at kostnaden ble kartlagt; **levert likevel 2026-10-23** (over), da
  splitten hadde betalt den. Ideen var å gjenskape delt visning med to faner i stedet for
  to paneler, live-synket. Det virker for et nytt VINDU fordi vinduet er
  hovedprosessens regnskapsenhet — `openDocs` er nøklet på webContents, og
  varslingen hopper over avsenderen. To faner deler ett webContents og er
  dermed «samme hvem» for hele det maskineriet. Prisen:
  - `openDocs` er et `Set` per vindu, ikke en teller. Lukker du én av to faner
    på samme sti, forlater stien settet mens den andre fortsatt viser
    dokumentet — og da mister skanningen ved vindulukking («har dette vinduet
    ulagrede endringer?») utkastet av syne. **Tapt arbeid, stille.**
  - Varslingen må nå fane B fra fane A, noe som i dag er utelukket ved
    konstruksjon. Hovedprosessen vet ikke hva en fane er.
  - Unikhet per sti er antatt tre steder i `App.tsx` (fane-deduplisering,
    `adoptSavedCopy`, ekstern-endring-konflikten), og to faner deler ett utkast
    — så «skitten» og lukkedialogen gjelder begge eller ingen.
  Og gevinsten er liten: man ser bare én fane om gangen, så to faner av samme
  fil kan ikke sammenlignes. **Delt visning** gir to steder samtidig med egen
  zoom og rotasjon; **høyreklikk på fane → «Åpne i nytt vindu»** gir en ekte
  uavhengig kopi som allerede er live-synket via det delte utkastet
  (`test:windows` dekker det). Behovet er dekket to ganger fra før.

## Fase 7 — Skall-paritet og polering
- [x] **Språkvalg i appen: norsk bokmål og engelsk** (Emils ønske 2026-07-11, levert samme dag) — alle UI-strenger i `src/renderer/src/i18n.ts` med `t()`-oppslag, velger i aA-menyen (Norsk/English/Auto der auto følger OS-språket), gjelder også KI-systemprompter, eksportdokumenter og datoformat. Nye strenger SKAL inn i begge ordbøkene.
- [x] Høytlesing (Emils valg fra Edge-vurderingen, levert 2026-07-12): setningsvis TTS via SpeechSynthesis med markering som følger og auto-scroll, spill/pause/stopp, hastighet og stemmevalg. **Skjult bak `READ_ALOUD`-flagget på alle plattformer siden 2026-07-20** (`src/renderer/src/flags.ts`): Chromium på Windows eksponerer bare de gamle SAPI5-stemmene for `speechSynthesis`, og de er for robotiske å sende ut — funksjonen venter på en lokal nevral TTS (Piper e.l.), og skjules på alle plattformer for paritet selv om Edges stemmer er brukbare i utvidelsen
- [x] Skriv ut (levert 2026-07-12): skjult vindu med Chromiums PDF-viser + systemets utskriftsdialog
- [x] **Nettleserutvidelse** (Emils idé 2026-07-09, levert 2026-07-15) — PDFX som PDF-visnings-erstatning i Edge/Chrome (MV3): samme renderer via `bridge.ts`, en tredje `PdfxApi`-plattform, File System Access for lagring i fila og egen KI-implementasjon i visnings-siden. Se `docs/BROWSER-EXTENSION.md` og paritetskontrakten i `docs/PLATFORMS.md`
- [x] **Roter sider** (Emils bestilling 2026-07-12, levert 2026-07-15) — visningsrotasjon i 90°-steg (Shift+R / `]` / `[`), koordinatmapping i alle overlegg (`src/renderer/src/rotation.ts`, dekket av `npm run test:rotation`); tegneverktøyene slås av mens siden er rotert i stedet for å inverteres
- [x] **Tosiders visning** (Emils bestilling 2026-07-12, levert 2026-07-15) — layoutmotoren bygger rader, én eller to sider per rad; parringen er streng (1-2, 3-4), «forside alene» gjenstår
- [x] **Bla side for side** (issue #29, levert 2026-10-10) — én side eller ett oppslag om gangen: hver rad i et vindushøyt felt, CSS scroll-snap på feltene, hjulet bladd for hånd (Chromium snapper et hjulhakk til nærmeste felt, altså tilbake). Én innstilling for alle dokumenter, i begge kolonner. `test:rotation` §8 + `test:paged`
- [x] **Festede faner og gjenoppta økt** (issue #29, levert 2026-10-10, desktop) — fanene hvert vindu hadde, åpnes igjen ved oppstart; et dokument leses først når fanen vises. Hovedprosessen fikk dermed vite hva en fane er — men bare som en liste stier per vindu til neste oppstart, ikke for regnskapet over. `test:session` + `test:session-desktop`
- [x] **«Nylig lest»: fest, fjern, størrelse** (issue #29, levert 2026-10-10) — «Festet»-gruppe utenfor 20-grensen, fjerning med «Angre», tre faste størrelser, og rutenettet fikk bibliotekets fulle bredde og siden som ruller. `test:recent-thumbs` §7 + `test:recents-grid`
- Fanelinje for flere dokumenter; delt visning
- Stempler, signatur, verktøylinje-tilpasning
- Designgjennomgang: avstander, ikoner, animasjoner, mørkt app-chrome

## Fase 9 — KI-assistent («PDF Scholar»-retningen; plan i docs/AI-PLAN.md)
Besluttet med Emil 2026-07-10: prioritering 1→3→2→4→6 (deretter 5 referanseoppslag); fleksibel multi-leverandør fra start; forklar-utvalg som popover med «Send til chat»; **PDF Scholar som arbeidsnavn** (appen er PDF-leser først, KI-appene i Scholar-rommet er KI først — forvekslingsrisikoen er mindre relevant).
- [x] **Nivå 1 levert (2026-07-10):** chat-sidepanel med strømmende svar og klikkbare kildechips «s. N» (hopp + markering på setningsnivå via søkemaskineriet); Forklar/Forenkle/Definer i kontekstmenyen med popover + «Send til chat»; API-nøkkel kryptert med safeStorage (nøkkel forlater aldri main-prosessen); leverandører: Anthropic (innebygde Citations, prompt-caching), OpenAI + Azure (SSE + ordrett-sitat-kontrakt løst mot sideteksten), mock (offline test); tokenforbruk per svar (inn/ut), slik leverandøren selv rapporterer det
  - *Merk 2026-07-26:* kostnadsestimatet i kroner (per svar + løpende sum) er **fjernet** — en prisliste kompilert inn i appen blir feil så snart leverandøren endrer priser eller slipper en modell som treffer et gammelt mønster, og appen er ikke i faktureringsløyfa i det hele tatt. Det som står igjen er tokentallene leverandøren rapporterer, som ikke kan bli foreldet; nøkkelinnstillingene peker i stedet på leverandørens egen side for utgiftstak og faktisk forbruk. Ikke foreslå estimatet på nytt.
- [x] Strukturert artikkelsammendrag (levert 2026-07-11): knapp i panelets tomtilstand + toppfelt → forskningsspørsmål/metode/data/funn/bidrag/begrensninger med kildechips; går gjennom vanlig chat-løype (strømming + siteringer gratis); kompakt brukerboble skjuler instruks-stillaset; tilpasser seksjonene for ikke-empiriske dokumenter
- [x] Spør annotasjonene (levert 2026-07-11): ✦-knapp i Merknader-fanen + forslag i panelets tomtilstand (vises kun når dokumentet har merknader) → sender merknadsblokken (side/type/utdrag/kommentar fra eksportuttrekket) inn i chatten; blokken ligger i historikken så oppfølgingsspørsmål beholder den
- [x] Referanseoppslag (levert 2026-07-15) — differensiatoren: «Referanse» i markeringsmenyen («Hva er det som siteres her – og hvorfor?») slår opp den valgte siteringen og forklarer det refererte verket
- [ ] Begrepshjelp (ordliste slik begrepene brukes i dokumentet)
- [x] Skannede dokumenter kan leses (levert 2026-07-29) — appen sier først at dokumentet mangler tekstlag (varsel i panelet + egen status i KI-søket), og **leser sidene som bilder** når du ber om det: sidevelger over komponisten (fra/til, maks 4 om gangen — `MAX_IMAGES`), sidene rendres offscreen som JPEG ≤ 1400 px og stages som vedlegg med redigerbart spørsmål; brikken navngir sidene, og systemprompten sier at bare de vedlagte sidene er synlige og at modellen skal si det når svaret ville krevd andre. Det tomme dokumentet sløyfes i den saken. *Gjenstår:* page_location-siteringer (svaret viser til sidetall i prosa, ikke klikkbare sitater)
- [x] Tekststørrelse i assistenten (levert 2026-08-10, brukerønske): én skala i faste trinn (80–160 %, standard 100 %) for samtaleflaten — meldinger, komponist, landing, forklar-boblen; header/historikk/innstillinger er krom og står stille. Betjenes fra en rad i modellmenyen (− / % / + / Nullstill) og med Ctrl+rullehjul over panelet (dokumentzoom-lytteren sitter på `.pages`, så gesten var ledig); Ctrl+± forblir dokumentzoom. `--ai-scale`-var på panelroten, `calc()`-multiplikasjon i CSS-en (100 % er piksel-identisk med før), lagret i localStorage (`ai-text-scale.ts`, samme mønster som panelbredder) — identisk på alle plattformer av konstruksjon
- [x] Assistenten i eget vindu (levert 2026-08-10, brukerønske): «Åpne i eget vindu»-knapp i panelhodet → chatten for dokumentet i eget rammeløst vindu (desktop; egne husket-bounds under `state.assistantWindow`) eller egen fane (utvidelsen/dev:web) — skallet er `AssistantApp.tsx`, som leser de samme bytene (utkast-bevisst) og trekker ut tekst/sidebilder fra sitt eget pdf.js-håndtak uten å montere en eneste side. Sitatklikk reléres til vinduet som VISER dokumentet (main-IPC på desktop med vindusheving; BroadcastChannel + faneselvaktivering ellers), med «Åpne dokumentet»-toast når ingen har det. Samtalene deler samme lager som det dokkede panelet (storage-event-refresh); snip og annotasjonschip finnes bare dokket (krever montert viewer). Divergensene ført i `docs/PLATFORMS.md` pkt. 17; dekket ende-til-ende av `npm run test:assistant`. Samtidig herdet: in-flight AI-kall i main nøkles nå per vindu (`sender.id:requestId`) — to vinduer kunne minte samme id og avbryte hverandres svar
- [ ] Nivå 3 (parkert): kryssdokument, forhør-meg-quiz, metodekritikk-modus, forklar figur

## Fase 10 — flere KI-motorer (plan lagt 2026-08-03)
Mål: bredere leverandørstøtte (flere API-nøkler + lokale modeller) uten at funksjonalitet brekker på tvers. Kravet er todelt: alt som tilbys skal virke for valgt leverandør, og det leverandøren ikke støtter skal feile elegant — helst ved ikke å finnes som valg, aldri som en rå feil midt i et spørsmål.

Grunnprinsipp — tre lag som fanger hverandres hull:
1. **Kapabilitetsprofil** per leverandør (`src/shared/ai-provider-profile.ts`): UI-flater (nettsøk-knapp, resonnering-velger, nøkkelkrav) rendres fra profilen, ikke fra `provider ===`-sjekker spredt i koden.
2. **Degrade-on-400** (finnes i alle stiene): parametre VI la på og modellen avviser, strippes og forsøkes én gang til — ukjente fremtidsmodeller svarer uten tuning i stedet for å feile.
3. **Navngitte feil** (`AI_ERRORS`): forutsigbare feil reiser som koder og oversettes i rendereren (kommende: «får ikke kontakt med Ollama på localhost — kjører den?», «endepunktet svarer ikke OpenAI-kompatibelt»); bare det ugjettbare reiser som prosa.

- [x] **Fase 0 — grunnarbeid** (levert 2026-08-03): kapabilitetsprofilen innført som eksplisitt data og lest av UI (nettsøk-chip i komponisten, resonnering-velger i modellmenyen) og av nøkkelkravene (desktop-main og utvidelsen); `npm run test:ai-chat` — konformanstest av den delte leverandørkjernen (`ai-chat.ts`) mot mocket HTTP: request-forming per leverandør (thinking-parametre, sitat-kontrakt, bilder, verktøy), SSE-parsing (delta-strømming, siteringer, usage, pause_turn, refusal), degrade-nettene, og at profilen stemmer med det stiene faktisk sender. Kjøres i CI på alle OS.
- [x] **Fase 1 — generisk OpenAI-kompatibel leverandør** (levert 2026-08-03): `compat`-leverandør med base-URL + valgfri nøkkel + modell-id, gjenbruker Azure-stien (`chatOpenAiCompatible`, nå herdet: transportfeil og ikke-SSE-svar får navngitte koder `ai-endpoint-unreachable`/`ai-endpoint-incompatible`, og servere som ignorerer `stream: true` og svarer med én JSON aksepteres stille). Preset-liste som forhåndsutfyller base-URL: OpenRouter, Mistral, Groq, xAI — og **lokale modeller via Ollama og LM Studio**. Nøkkel valgfri (`keyRequired: false`); «klar» = base-URL + modell-id, håndhevet i `hasKey`-visningene og per forespørsel. `GET {base}/models` mater modellmenyen (5 min TTL, snapshot husker hvilket endepunkt det kom fra); menyen åpner på base-URL alene så modellen kan velges derfra. Kontekstgulv 32k → BM25-utdrag heller enn hard feil. Dekket i `test:ai-chat` (nøkkelløs request, URL-sammenføyning, feilkodene, én-JSON-fallback, profilrad).
  - [x] ~~Utvidelsen: `optional_host_permissions` for vilkårlige endepunkter~~ — **bortfalt som feilpremiss** (oppdaget 2026-08-03): manifestet bærer allerede `http(s)://*/*` i `host_permissions` (kreves for viser-overtakelsen), og host-permissions fritar utvidelsessiders fetch fra CORS mot ALLE verter — også innskrevne. Full paritet; eneste gjenværende søm er servere som selv avviser fremmede Origin-hoder (`docs/PLATFORMS.md` pkt. 14, korrigert).
- [x] **Fase 2 — Ollama førsteklasses lokal leverandør** (levert 2026-08-03): katalog-henteren gjenkjenner en Ollama bak base-URL-en (`{origin}/api/tags` svarer) og beriker hver modell fra `/api/show`: **reell servert kontekst** (eksplisitt `num_ctx` vinner; uten den antas serverens standard 4096, ALDRI arkitekturmaksimum — Ollama trunkerer stille forfra, og det ville kuttet systemprompt + dokumentstart) og **vision-støtte** (capabilities-listen). Kontekstgulvet bruker det ekte tallet begge veier (8k-modell slutter å trunkeres, konfigurert 128k slutter å utdrags-modus for tidlig); bildeknappene (klipp/vedlegg/les-sider) deaktiveres med begrunnelse når valgt modell ikke kan lese bilder; «lokal»-merke på modeller fra loopback-endepunkt; auto-deteksjon i innstillingene (stille no-cors-probe av port 11434 når compat står tom → ettklikks utfylling). Dekket i `test:ai-chat` (tags/show-parsing, num_ctx-regelen, vision-flagg, flyttet-endepunkt-refetch).
- ~~**Fase 3 — Gemini med eget API**~~ — **sløyfet (Emils beslutning 2026-08-03)** så lenge Gemini i praksis virker gjennom fase 1: Googles offisielle OpenAI-kompatible endepunkt (`https://generativelanguage.googleapis.com/v1beta/openai`) ligger som preset («Google Gemini»), nøkkelen reiser som Bearer, og modellisten hentes via `/models` som for de andre. Det eget-API-løpet ville kjøpt Google-søk-grounding og 1M-kontekst med page-siteringer — tas bare opp igjen hvis praksistesten under feiler.
  - [ ] **Praksistest av Gemini med ekte nøkkel** (én runde: sitater parser via sitat-kontrakten, streaming virker, modell-id-formen fra `/models`-listen aksepteres av chat-endepunktet, ingen degrade-fyring i devtools). Avgjør om fase 3 forblir sløyfet. Naturlig anledning: neste release-pass eller månedsauditen. (Gjelder nå den førsteklasses Gemini-leverandøren fra 10.3, ikke lenger en preset.)
- [x] **Fase 10.3 — fem tjenester førsteklasses + rangert visning** (Emils bestilling og leveranse 2026-08-03): OpenRouter, Google Gemini, xAI (Grok), Mistral og Groq er egne leverandører med **én nøkkel hver, lagt inn én gang** (samme krypterte lagring som de øvrige) — en finitt, kuratert liste i stedet for endepunkt-håndtering, siden disse fem + OpenRouter-aggregatoren dekker praktisk talt alle. Fast base-URL i `COMPAT_SERVICES` (`src/shared/ai-provider-profile.ts`), delt Chat Completions-sti, modelliste live fra `/models` (OpenRouters `context_length` og navn per modell følger med → presise kontekstgulv). **Visningen er rangert etter sannsynlighet for foretrukken bruk** (Emils bestilling; globale bruksmønstre): OpenAI → Claude → Gemini → Azure → OpenRouter → xAI → Mistral → Groq → Egendefinert/lokal — standardleverandøren er uendret (produktbeslutning). Modellmenyen seksjonerer aggregator-lister per `vendor/`-prefiks («OpenRouter — Anthropic», «— DeepSeek» …) og får et filterfelt som bare vises når samlet liste passerer 25 valg. Nøkkel-uten-modell gir navngitt `ai-model-unchosen` (fikses med ett klikk i menyen); compat-presetene krympet til de to lokale (Ollama, LM Studio). Dekket i `test:ai-chat` (tjenesteløkke mot profilkontrakten, vendor-id-resonnering, context_length-mapping) og `test:ai-settings` (9 rangerte grupper i ekte app).
- **Tverrgående per leveranse:** utvidelsen er divergensrisikoen — cross-origin-kall krever `host_permissions` (Gemini-domenet kan i manifestet men utløser butikk-review; vilkårlige compat-URL-er kan ikke enumereres og trenger `optional_host_permissions` med runtime-forespørsel; localhost-Ollama egen oppføring). Føres i `docs/PLATFORMS.md` som bevisst divergens eller løses eksplisitt — ikke oppdages i etterkant. `docs/MODEL-UPDATE.md` + `check:models` utvides per ny leverandør; `SPEND_CAP_URLS` for betalte leverandører. Før release: live røyk-test (én ekte runde per leverandør med nøkkel i env) jf. MODEL-UPDATE steg 3, med øye for at degrade-nettet ikke fyrer.

## Fase 8 — Filhåndtering + sky (utgår for nå — Emils beslutning 2026-08-02)
Synkmapper (OneDrive/Dropbox) dekker skybehovet implisitt allerede, og hjemskjerm/innholdssøk tas ikke opp igjen før appen har fått modne i drift. Punktene under står som tankegods, ikke plan.
- Hjemskjerm: Nylige (20) + Favoritter med egendefinert rekkefølge og fargeetiketter
  - [x] **Mapper og søk i biblioteket** (Emil, 2026-12-11, etter en lesers ønske om å sortere PDF-ene i Matte, Fysikk, Informatikk): bibliotekets egne mapper som et skall over Nylig lest, slik «Festet» er — aldri mappene på disken. Et dokument kan ligge i flere, og et dokument i en mappe faller ikke ut av 20-grensen. Søkefelt over navn og sti med «Alle faner»-regelen. `src/shared/library-folders.ts`, `test:library-folders`, `test:folders-desktop`. Markdown-notater ved siden av PDF-en ble vurdert og avslått: to vinduer side om side dekker det, og en redigerer er utenfor formålet
- Innholdssøk på tvers av filer i valgt mappe
- Sky: primært via synkmapper (OneDrive/Dropbox) + filovervåking; API-integrasjon bare hvis nødvendig
- **Beslutningsport for distribusjon**: mupdf AGPL-avklaring, kodesignering, auto-oppdatering
  - *AVGJORT 2026-07-16*: **EmbedPDF er eneste produksjonsmotor og repoet er omlisensiert til MIT.**
    Spike + produksjonstester bestått (alle 11 annotasjonstyper med appearance streams, objektnummer-
    kontrakt via EPDF-utvidelsene, obj# stabile gjennom `saveAsCopy`); interop bekreftet i praksis
    (redigerbar annotering i Edges PDF-leser). Skrivemotor: `src/main/annotation-engine-embedpdf.ts`
    med dokument-cache + debounced flush (`doc-cache.ts`, ~40× raskere burst-annotering). mupdf er
    degradert til devDependency (uavhengig verifikator i `npm run test:engine`/`bench:engine`) og
    følger ikke med i release-bygg. Store filer (≥150 MB) skrives av den inkrementelle appenderen
    (`src/main/incremental-appender.ts`, ren Node, ingen WASM — appends objekter + AP + xref direkte;
    verifisert av mupdf/EmbedPDF/pdf.js, 413 MB-fil annoteres på ~0,3–0,5 s). Under 150 MB: doc-cache
    med debounced flush. Test: `npm run test:appender`.

## Fase 11 — Stabil release (v1.0) — plan lagt 2026-08-08
Mål (Emils formulering): et punkt der ingen manglende funksjon hindrer noen i å ta
appen i bruk, der appen er testet og ryddet nok til å tåle drift, og der alle
kanaler viser samme versjon — slik at vedlikeholdet kan krympe til månedsauditen
og appen kan annonseres på Emils LinkedIn.

**Porten er distribusjon, ikke kode.** Ved v0.35.0 er alle fem søylene i
`docs/MESSAGING.md` levert, og det som står igjen i fasene over er dybde
(lasso, verktøysett-system, begrepshjelp, KI-nivå 3) — ikke noe som stopper
adopsjon. Det som faktisk stopper adopsjon er tre hull i bolk 1 og at Edge- og
Chrome-listingene ennå ikke er publisert. **LinkedIn-posten går først når GitHub,
MS Store, Edge, Chrome og Homebrew alle viser samme versjon** — ellers sender
posten folk til en butikk som ligger to versjoner bak.

Dette går foran «Neste bolk — penn og nettbrett»; den bolken gjenopptas etter v1.0.

### Bolk 1 — adopsjonshullene (v0.36)
- [x] **Feltrapporten fra v0.36.0-installeren** (Emil, 2026-08-08 — seks funn på
  én kveld med appen i hånden, som er grunnen til at bolk 2 har en QA-matrise på
  lista). Fem er rettet, ett var ikke en feil:
  1. **Pennen slanget seg foran musepekeren.** `getPredictedEvents()` ble kalt
     for alle pekertyper. Kommentaren sa «pen only», koden testet det ikke, og
     Chromium prediker også for mus — der er ekstrapolasjonen ren oversving,
     tegnet og så overskrevet. Nå portet på `pointerType === 'pen'`.
  2. **Håndskriftnotatet oppførte seg ikke som en tekstboks.** Tre uavhengige
     forglemmelser: det manglet i `MOVABLE_TYPES` (mens *motoren* allerede kunne
     flytte et), `resizeKindOf` ga det ingen håndtak, og editoren skrev i sans
     til notatet ble committet. Alle tre rettet og dekket av `test:annot-edit`
     — verifisert ved å slå av hver enkelt og se testen falle.
  3. **Signaturen kan lastes opp eller limes inn**, ikke bare tegnes. Bildet
     legges på selve paden, med papiret nøklet bort når bildet er ugjennomsiktig
     (foto/skann), slik at det er én lagringsvei og du ser hva du får.
  4. **Standardapp-oppføringen fjernet** — se punktet lenger ned; den utgår helt.
  5. **Pennefargene er sitt eget sett**: svart, rød, grønn, gul, blå. De lånte
     markeringspaletten, som ikke har svart. Standardfargen for penn flyttet fra
     `#2959bf` (som ikke fantes i noen palett, så ingen prikk var valgt) til
     palettens blå.
  6. *Ikke en feil:* fargefilteret i Merknader viser fargene **dokumentet
     faktisk inneholder**, ikke en fast rad. Se `Sidebar.tsx` — den faste raden
     tilbød farger dokumentet ikke hadde (klikk = tom liste) og manglet penn-,
     form- og fargehjul-farger. Én rød prikk betyr at dokumentet har ett rødt
     merke. Etiketten slo opp i to av fire paletter, så en svart tekstboks het
     «#1C1C21»; nå slår den opp i alle.
- [ ] **Utfylling av skjemaer (AcroForm).** Edge fyller ut skjemaer, og Edge er
  interop-/paritetsbaren vår (fase 4-porten, `docs/PLATFORMS.md`). Merk at
  **skjema-OPPRETTELSE** forblir utenfor omfang (`docs/SPEC.md` §10) — bare
  utfylling kommer inn.
  - *Korrigert 2026-08-08:* denne sto først som «appen tegner ikke feltwidgets i
    det hele tatt». Det er feil, og det flytter arbeidet. `PdfPage.tsx` rendrer
    med `AnnotationMode.ENABLE`, så pdf.js maler allerede widgetenes
    appearance streams på lerretet — et Acrobat-laget skjema viser rammene og de
    verdiene som står der. Defekten er at feltene er **døde**: ingen tone, ingen
    markørendring, ingen fokus, ingenting skjer ved klikk. Det er en mindre
    tegnejobb og en større interaksjonsjobb enn antatt.
  - To funn som former løsningen: **å åpne skjemamiljøet i PDFium skitner
    dokumentet** — det syntetiserer `/AP` for hver AP-løse annotasjon på siden,
    inkludert de kantlinje-bare Link-ene `link-ap-guard.ts` finnes for, og
    EmbedPDFs høynivå-API stempler i tillegg `/NM`-UUID-er ved lesing. Derfor
    skal **all lesing gå gjennom pdf.js** (som eksponerer hele feltmodellen), og
    hver skriveoperasjon pakkes i `withLinkApGuard`. Og **PDFium håndhever ikke
    read-only**: en skrivebeskyttet felt tok imot verdien. Sperren må ligge på
    IPC-grensen, ikke bare i UI-et.
  - Grenser som må sies høyt i kopien: **XFA-skjemaer** (fortsatt utbredt i
    norsk offentlig sektor) kan ikke fylles ut, og **felt-JavaScript kjører
    ikke**, så et skjema med utregnede felt tar imot verdien uten å regne om.
    Edge feiler på begge, så paritetsbaren holder — men appen må si det, ikke
    tie. *XFA-status 2026-09-21 (etter en LinkedIn-kommentar som pekte på et
    kanadisk LiveCycle-skjema):* dynamiske XFA-skjemaer **åpnes og leses** nå —
    pdf.js legger ut skjemaets XML som HTML (`enableXfa`, samme motor som
    Firefox), `src/renderer/src/xfa.ts` setter det på siden i stedet for
    tekstlaget, søk og assistent leser teksten, og en «XFA-skjema»-badge i
    verktøylinja sier hva som ikke virker. Verktøyene er sperret for slike
    dokumenter: sidene på skjermen finnes ikke som PDF-sider, så et merke ville
    landet på filens tomme ventesiden. **Utfylling og lagring er lagt bort med
    vilje** (Emil): det ville krevd at pdf.js skriver XFA-datasettet tilbake,
    en tredje skrivevei for et format PDF 2.0 avviklet. Miniatyrer,
    presentasjon og utskrift viser ventesiden; `test:xfa` pinner at
    sample.pdf åpnes identisk med flagget på. Over 150 MB: navngitt avslag (`append-no-form-fill`), fordi appenderen
    kan skrive `/V` men ikke legge ut et appearance stream i dokumentets egen
    font, og en verdi uten utseende er blank i de fleste lesere.
- [x] ~~**Standard PDF-leser — men uten å mase**~~ **Utgår helt** (Emil,
  2026-08-08, etter å ha sett den i v0.36.0: «Fjern … Den er ikke hjelpsom»).
  Utgangspunktet var at installeren bevisst ikke kaprer standardappen (fase 1),
  så folk installerer, dobbeltklikker en PDF, og Edge åpner den. Først krympet
  omfanget til én rolig innstillings-oppføring med dyplenke til
  `ms-settings:defaultapps`; så ble også den fjernet. Konklusjonen å ta med
  videre: **hvilken app som åpner en PDF er brukerens sak**, og «Åpne med»-
  oppføringen fra installeren er hele vårt bidrag. Prisen er sagt høyt —
  installer-og-glem-tilfellet er ikke løst, og det var hele
  adopsjonsargumentet — men å være påtrengende var en dyrere pris.
  - **Førstegangsflata utgår.** `Welcome.tsx` bærer den allerede: tagline,
    «Åpne PDF», dra-hint, **et KI-kort med sett-opp-nøkkel** og nylige filer.
    KI-nøkkelen var det tyngste punktet, og det er dekket. Det som ikke er
    dekket — markeringsmenyen og at verktøylinja kan løsnes — er oppførsel
    inne i et dokument, og en boble der er per definisjon påtrengende. Hører
    heller hjemme i en brukerveiledning (se tankeboksen) enn i et overlegg.
- [ ] **Sidebehandling: slett, omorganiser, hent ut, slå sammen.** Emils
  beslutning 2026-08-08 — dette forlater «utenfor omfang»-lista i `SPEC.md` §10
  (som «page editing UI»), fordi det er den ene tingen PDF Expert-brukere
  forventer og ikke finner. Klart størst byggejobb i bolken, og den står fast:
  rekkefølgen innenfor bolken er forhandlingsbar, omfanget er det ikke. Går noe
  galt, tas det når det oppstår (Emil 2026-08-08).
- [ ] **Beskjær marger** (åpent fase 2-punkt) — reell verdi for skannede og
  bredmargede artikler på en laptopskjerm. Retningen er valgt: **auto-deteksjon
  via lavoppløst pikselskann** (det eneste som virker på en skannet side uten
  tekstlag), **én dokumentbred beskjæring** i v1 fordi `buildRows` trenger alle
  sideboksene før den kan bygge `tops`, og beskjæringen anvendes ved å **flytte
  origo i DOM-en** med et wrapper-element framfor å lappe koordinatformlene ~12
  steder. Da er zoom-ankringen urørt — beskjæringsendringer rutes gjennom
  `reanchorFor`, slik rotasjon og oppslag allerede gjør.
- [x] ~~**Håndskriftfonten**~~ **Hele håndskriftfunksjonen er fjernet**
  (v0.37, Emils beslutning 2026-08-09). Den ble byttet til Caveat 2026-08-08 og
  levde ett døgn. Emils begrunnelse, som er verdt å ta vare på fordi den snur
  premisset: *poenget var aldri å annotere med en font som ser håndskrevet ut —
  poenget var at man faktisk kunne skrive med pennen. Vi måtte bare simulere det
  i shoot.* Uten en Surface Pro fantes ingen annen måte å få `feedback`-bildet
  på, og funksjonen ble bygget for bildet. Det er bloat, uansett hvor pent det
  er laget.
  - Shoot-skriptet hadde allerede sagt det selv, før funksjonen fantes:
    pennerammen tegner *merker*, ikke ord, fordi «words are where synthetic
    strokes start to look uncanny». Vi resonnerte oss så fram til en funksjon
    som er nøyaktig det — en maskinskrevet notis i kostyme.
  - **Erstattet av et ekte skriftvalg** blant PDF-ens Standard 14 (se punktet
    under). Da slutter håndskrift å være en rar av/på-bryter og blir borte i
    stedet for å bli én rar oppføring i en fontmeny.
  - Ryddet ut: `hand-note.ts`, `hand-font.ts`, begge fontmodulene (255 kB
    base64), `assets/fonts/`-subsettene, `make-hand-font.mjs`, Stamp-med-
    tekstobjekter-veien i motoren, ombakingen ved flytt/skaler/rediger, og
    appenderens navngitte avslag. `handnote` er ute av `AnnotationType`.
  - **Filer som allerede har slike notater åpner fint** — de er Stamps med
    appearance stream, og pdf.js maler dem. De leses tilbake som stempler og kan
    ikke lenger redigeres som håndskrift. Det gjelder bare Emils testfiler.
  - `feedback`-rammen skytes på nytt: pennemerkene står (de er ekte blekk), de
    to margnotisene er nå røde tekstbokser i Times.
- [x] **Ekte flerfont-støtte i tekstverktøyet** (Emils bestilling 2026-08-08,
  levert 2026-08-09): Helvetica, Times og Courier, med fet og kursiv — de tolv
  tekstansiktene blant PDF-ens Standard 14. Symbol og ZapfDingbats er utelatt:
  en tekstboks satt i dem viser ingenting du skrev.
  - **Hvorfor akkurat fjorten:** PDFium bygger en FreeTexts appearance stream
    fra sin egen kopi av disse, så ingenting bygges inn, ordene forblir ekte
    søkbar tekst, og de ser like ut i enhver leser. Alt annet må bygges inn, og
    `FPDFAnnot_AppendObject` nekter for FREETEXT — det var fella håndskriften
    gikk i.
  - EmbedPDF har `PdfStandardFont` og `standardFontCssProperties` fra før, så
    overlegget, editoren og fila deler én kilde og kan ikke gli fra hverandre.
  - Appenderen (filer over 150 MB) skriver riktig ansikt og /BaseFont. Den
    estimerer linjebrekk med Helvetica-bredder også for Times: Times er smalere
    nesten overalt, så estimatet brekker tidlig — teksten blir litt kort i
    boksen, aldri for lang.
  - Dekket av `test:engine` (/DA navngir ansiktet, ordene ligger i /Contents,
    ingen /FontFile) og `test:annot-edit` (menyen, editoren og merket viser
    samme skrift).
- [x] **Vedlegg i PDF-en vises, åpnes og lagres** (Emils bestilling
  2026-10-02, etter et prosesskriv der ni Excel-bilag lå som vedlegg —
  dokumentnivå `/EmbeddedFiles`, med et innlimt binders-*bilde* på hver
  bilagsside som eneste spor). Før dette var vedleggene **usynlige** i appen:
  ikke dårligere vist, men borte, og ingenting sa fra. Nå:
  - «N vedlegg»-brikke i verktøylinja (samme form som «Signert» og
    «XFA-skjema», bare når dokumentet har vedlegg) åpner en vedleggsseksjon
    **øverst i «Innhold»** — ikke en femte fane: fire etiketter fyller
    standardbredden nøyaktig, og en femte ville kuttet «Bokmerker» og
    «Merknader» på hvert dokument med vedlegg.
  - FileAttachment-binderser på sidene er klikkbare (boble med åpne/lagre); en
    uten eget utseende tegnes av appen. `/PageMode /UseAttachments` åpner
    panelet ved åpning, som Acrobats «Vedlegg-panel og side».
  - **Åpne bare fra en tillatt-liste** (dokumenter, data, media), aldri
    kjørbare filer, skript, arkiver, nettsider, SVG eller makro-Office —
    sjekket på navnet slik det blir liggende på disk, og sjekket på nytt i
    main. Acrobat har sperreliste + «kan inneholde virus»-spørsmål; vi tok den
    strengere halvdelen og dropper spørsmålet. PDF-vedlegg åpnes som ny fane
    her (som Acrobat). Temp-kopien **arver dokumentets Mark of the Web**, så
    Office åpner et vedlegg fra en e-post i beskyttet visning.
  - «Lagre …», «Lagre alle …» (én mappe, aldri overskriving); nettleser og
    utvidelse laster ned (PLATFORMS.md avvik 26).
  - Bevisst utenfor: legge til / slette / redigere vedlegg, egen
    porteføljevisning (`/Collection` — filene dukker opp i lista uansett),
    navigering inn i innebygde PDF-er (GoToE) og JavaScript-drevne
    «last ned»-knapper. Et innlimt binders-*bilde* bærer ingen fil og kan ikke
    kobles til et vedlegg — det gjettes ikke.
  - Dekket av `test:attachments` (regler + pdf.js-lesing),
    `test:attachments-desktop` (mains håndterere) og `test:engine` seksjon 13
    (vedleggene overlever lagring byte for byte, bindersens utseende urørt).
- [x] **Varig samtalelager og samlet, søkbar historikk** (issue #46, steg 1 av
  tre, 2026-10-22; ruzzbehs ønske — «hundrevis av dokumentsamtaler som ikke
  må bli utilgjengelige fordi de er spredt på enkelt-PDF-er»). Funnet som
  gjorde det presserende: samtalene lå i localStorage med tak på 10 per
  dokument og 30 dokumenter, det 31. kastet ut det eldste i stillhet — så
  «samlet historikk» måtte begynne med at lageret ble varig. Nå:
  - Samtalene går gjennom `PdfxApi` (`getConversations` / `setConversations`
    / `listConversations` / `onConversationsChanged`): én JSON-fil per
    dokument under `userData/chats` på desktop (`src/main/chat-history.ts`,
    samme mønster som bildelageret: atomisk skriving, kø per dokument),
    IndexedDB i utvidelsen (`extension-chat-history.ts`), localStorage i
    dev:web. Ingenting kastes ut. Det gamle lageret importeres én gang ved
    første lesing og nøkkelen fjernes (`chat-store.ts`).
  - Historikkvisningen i panelet har søkefelt og bryteren «Alle dokumenter»:
    hvert ord må finnes (tittel, dokumentnavn eller tekst, uavhengig av
    store/små bokstaver, regex-tegn bokstavelig), nyeste først, med et
    utdrag rundt første treff. Et treff i et annet dokument åpner dokumentet
    (fane her; vindu/fane fra det løsrevne vinduet og i utvidelsen) på den
    samtalen — overleveringen er en kortlivet localStorage-nøkkel, slik at
    den krysser vinduer på alle plattformer.
  - Søket er et HISTORIKKSØK, ikke gjenfinning: BM25-indeksen i
    `ai-retrieval.ts` ble vurdert og lagt bort — en rangert poengsum er
    uforutsigbar i en liste av gamle samtaler, der alle-ord-og-nyest-først
    er det man venter.
  - Dekket av `test:chat-history` (regler + desktop-lageret mot temp-mappe);
    PLATFORMS.md avvik 31. Steg 2 (eksport til Markdown/JSON + merke i
    biblioteket) og 3 (manuell gjenbruk av utdrag i komposisten) står igjen;
    MCP er bevisst utsatt — eksportmappen er grensesnittet inntil noen kommer
    med et konkret behov.
  - **Flyttede og omdøpte filer gjenkjennes** (2026-10-22): stien var
    identiteten for alt per fil, så en flyttet PDF åpnet som et fremmed
    dokument og samtaler, bokmerker og leseposisjon ble liggende igjen.
    Nå bærer PDF-ens egen /ID[0] (lest fra bytene, null kostnad) postene
    over til ny sti — men bare fra en sti der filen er BORTE, så en kopi
    aldri stjeler originalens historikk. /ID[0] overlever begge
    lagringsveiene våre (full omskriving og appenderen, sjekket mot ekte
    motor). Valgt framfor tekst-hash av første sider, som jeg først foreslo:
    /ID leses uten pdf.js og før posisjonen slås opp, så dokumentet åpner
    rett på siden. En fil uten /ID får ingen gjenkjenning. Beskjed «Gjenkjent
    fra …» når det skjer. Dekket av `test:doc-identity` (CI) og
    `test:identity-desktop`; PLATFORMS.md avvik 32.
  - **To hull fra risikogjennomgangen tettet** (2026-10-23): samtaler om et
    passordbeskyttet dokument lagres uten sidebilder og snips (teksten
    beholdes, boblen sier «Bilder ikke lagret (N)») — samme regel som
    forsidebildene har for låste filer. Og «Alle dokumenter» leser ikke
    lenger bildene: main holder et sammendrag per fil og tolker bare filer
    som er endret siden sist; utvidelsen skriver sammendraget i egen
    IndexedDB-tabell i samme transaksjon.
  - **«Samtaler» i biblioteket** (2026-10-23, Emils bestilling): en fane ved
    siden av «Nylig lest» med alle samtalene gruppert per dokument, søk,
    lesing i biblioteket (siden ruller — ingen kikkhull-boks, verken for
    lista eller svaret), «Åpne i dokumentet» på raden og i leseren.
    «Rydd opp og eksporter» samler fire ENGANGShandlinger — dokumenter som
    ikke finnes lenger (glemmer alt om dem, men aldri et utkast med ulagrede
    merknader), eldre enn 3/6/12/24 måneder, behold bare de 50–500 nyeste,
    fjern bilder og behold teksten — hver med antall før noe skjer og en
    bekreftelse i raden, siden ingen kan angres. Ingen stående regel: «behold
    seks måneder» som innstilling er den stille utkastingen det varige
    lageret ble bygget for å avskaffe. Eksport til Markdown (lesbar uten
    appen) og JSON (alt, med bilder). Dekket av `test:chat-history` seksjon 9.
  - **Finpuss etter Emils gjennomgang** (2026-10-23): et dempet samtalemerke
    med antall på «Nylig lest» (forside og rad) og «Vis samtaler» blant
    handlingene, som åpner fanen filtrert på dokumentet; merkelappen
    «Filen finnes ikke» på dokumenter som er borte (biblioteket og panelets
    alle-dokumenter-liste); sortering (sist endret, opprettet, dokument A–Å,
    flest meldinger) og filtrene «Filen mangler» og «Med bilder»;
    «Egendefinert …» i både «Eldre enn» og «Behold bare de nyeste»; en
    kildebrikk utenfor sitt dokument åpner dokumentet PÅ passasjen med den
    markert, også i en fane som allerede er åpen; og søket på tvers kjører
    der lageret er (main på desktop), så et vindu bare får treffene — målt
    2026-10-23: 5 000 samtaler var 22 MB per opplisting, selve søket 15 ms.
    Dekket av `test:chat-history` seksjon 10 og `test:library-desktop`.
  - **Tidligere samtaler som kontekst** (2026-10-23, Emils bestilling: «viktig
    at brukeren har kontroll … ikke automatikk»): en knapp med tekst,
    «Samtaler», i komposisten åpner en velger med søk der INGENTING er
    krysset av; det som legges ved, står som brikker over komposisten og går
    med hvert spørsmål i samtalen til det tas av, og lagres med samtalen.
    Valgt framfor en bryter, som blir automatikk i praksis. Vedleggene går i
    en egen blokk i SYSTEMPROMPTEN, bygget på nytt ved hver forespørsel —
    aldri i brukermeldingen (kunne aldri tas ut igjen av historikken) og
    aldri i dokumentet (en leverandør med innebygde kilder ville pekt inn i
    feil tekst). Dokumentet er eneste kilde; bruker svaret noe fra en
    samtale, merkes det [SAMTALE n], som blir en dempet «Samtale»-brikke som
    åpner den samtalen. Tidligere svar er notater: er de uenige med
    dokumentet, vinner dokumentet. Bare tekst, ingen bilder; hver samtale og
    blokken som helhet har et tak, og blokkens størrelse trekkes fra
    dokumentets budsjett. «Bekreft før deling» navngir et vedlagt dokument
    som ikke er delt med leverandøren. Dekket av `test:conversation-context`
    (CI) og `test:attach-desktop` mot et endepunkt som tar opp hva som
    faktisk sendes. Ikke prøvd mot ekte modeller (AI-TESTING.md). Forslag i
    velgeren ut fra spørsmålet er ikke bygget.
  - **Bindersen** (2026-10-24, Emils bestilling: «Samtaler» like godt en
    generell vedleggsknapp, og brikkene i tekstfeltet var rotete): ÉN
    binders i komposisten med et tall på, som åpner en liste over alt som er
    lagt ved — samtaler, filer, sider, annoteringer, bilder, hver med sitt
    kryss — og tre veier inn: «Samtale …» (velgeren), «Bilde …», «Fil …».
    Brikkene står ikke lenger i tekstfeltet. Lista åpner seg selv når noe
    nytt lander (et utsnitt tegnet på siden ville ellers forsvunnet inn i et
    tall) og lukkes ved sending, Esc og klikk utenfor. Lokale filer
    (`src/renderer/src/attach-file.ts`, `src/shared/file-context.ts`): en
    PDF leses med pdf.js i rendereren, en tekstfil (md, txt, csv, json, tex,
    bib, log) som den er; teksten går i en egen `[FILE n]`-blokk i
    SYSTEMPROMPTEN etter samtaleblokken, med samme regler — dokumentet er
    eneste kilde, en fil er notater — tak per fil (40k tegn) og samlet
    (80k), maks fem, størrelsen trekkes fra dokumentets budsjett, og
    «Bekreft før deling» navngir filen før første forespørsel med den går.
    Ingen bilder fra filer. `test:file-context` (CI) og `test:attach-desktop`
    § 6 dekker det.
  - **Nettsøk er én bryter** (2026-10-24, Emil: tre-trinns-knappen «lukket /
    på forespørsel / alltid» var forvirrende; «slik ChatGPT gjør det»): av
    eller på. På betyr at verktøyet ligger ved og modellen søker når
    spørsmålet ber om det, rett ut eller underforstått — aldri fordi
    dokumentet sier det (`WEB_HINT_ON` i `ai-chat.ts`). «Alltid» finnes ikke
    lenger; `'ask'` lever videre bare for hurtigboblens egne handlinger.
- [ ] Restene som gjør veikartet rent, alle små: **«Annoterte sider»-eksport**
  (fase 6), **«Kopier chat som Markdown»** (tankeboksen — variant 1, ingen ny
  knapp uten Emils UI-beslutning), og **Gemini-praksistesten** (fase 10) som
  avgjør om fase 3 forblir sløyfet.

### Bolk 2 — robusthet og refaktorering (v0.37, ingen nye funksjoner)
- [ ] **Splitt `PdfViewer.tsx`.** 6 155 linjer, 18 % av kodebasen i én fil — og
  den er blitt stedet der koordinatmapping, scroll-virtualisering, split view,
  utkast-håndtering og tastaturruting bor samtidig. Det er nøyaktig de områdene
  risikolista nederst i dette dokumentet peker på, så filen er der en feil er
  dyrest å finne.
- [x] **Skrevet QA-matrise** (`docs/QA.md`, 2026-10-24, Emils bestilling etter
  v0.71.0: «en cookbook for å kunne teste og kontrollere») — oppskrift per
  funksjon fra v0.67 til v0.71: gjør, se, og hvilken maskintest som dekker
  resten. Eldre funksjoner står fortsatt bare i RELEASE.md steg 1; utvid
  kokeboka når noe eldre feiler for hånd.
- [ ] **Soak-test:** 1000+ siders dokument, 15 faner, timesvis, med øye på
  minnet. Ingen av testene våre kjører over tid, og risiko 3 i lista under
  handler nettopp om store dokumenter.
- [ ] **Skitne PDF-er:** trunkerte filer, ødelagt xref, blandede sider-rotasjoner,
  låst + over 150 MB, skannet uten tekstlag. `test:torn-read` dekker én av dem.
- [ ] **En full runde i utvidelsen.** Den er divergensrisikoen (v0.27.1 sendte en
  ødelagt nylig-åpning der), og verken `shoot` eller `test:windows` rører den.
- [ ] `npm run check:css`, `npm audit`, og `platform-parity`-skillen over hele
  diffen fra v0.35.0.

### Bolk 3 — porten
- [ ] Edge- og Chrome-listingene publisert (den eneste gjenstående
  distribusjonssperren — `docs/STORE.md`).
- [ ] Full release i Emils forstand: GitHub + MS Store + begge utvidelsesbutikkene,
  med Homebrew-tappen auto-bumpet. Alle fem kanaler på samme versjon.
- [ ] **v1.0** — Windows x64/arm64 er «stable»; **macOS og Linux blir stående som
  beta** (Linux har fortsatt aldri kjørt på ekte maskinvare, og `MESSAGING.md`
  forbyr enhver flate å antyde noe annet).
- [ ] LinkedIn.

### Vedlikeholdsautomasjonen (Emils valg 2026-08-08)
`maintenance-reminder.yml` åpner i dag en tom issue og lar Emil gjøre alt
arbeidet. Den skal i stedet **kjøre** sjekkene den 15. — `check:models`,
`npm audit`, `npm outdated`, `check:shots`, og en liveness-sjekk av
`COMPAT_SERVICES`-base-URL-ene og `SPEND_CAP_URLS` (rad 4 i `MAINTENANCE.md`,
den mest bærende) — og lime funnene inn i issuen. Da åpnes en issue som allerede
sier hva som er galt. **Ingen API-nøkkel i repoet, ingen kostnad.** Et
`claude-code-action`-steg som åpner PR for det mekaniske ble vurdert og
**utsatt**: det krever `ANTHROPIC_API_KEY` som repo-secret, og gevinsten er liten
før vi vet hvor mange funn en typisk måned faktisk gir.

## Neste bolk — penn og nettbrett (retning valgt 2026-08-02, gjenopptas etter v1.0)
Emil peker på Windows-nettbrett med penn (Surface-klassen) som neste satsing etter lanseringspausen. Kandidatene er eksisterende åpne punkter fra fasene over, samlet her:
- Beskjær marger (fase 2)
- Trykkfølsom penn (fase 5 — krever polygon-appearance for interop)
- Lasso-multivalg for blekk (fase 5)
- Stempler og signatur (fase 7)
- Begrepshjelp (fase 9)

Berøringsparitetsregelen gjelder hele bolken: hver mus/hover-interaksjon trenger en intuitiv berøringsekvivalent.

## Tankeboks (ikke planlagt, ikke glemt)
- ~~**Levende bilde av lesing**~~ — **droppet (Emils beslutning 2026-08-08)**,
  samme dag idéen kom, etter at kartleggingen viste hva den faktisk koster.
  Bevaringsverdig fordi konklusjonen er kontraintuitiv og noen vil foreslå den
  igjen. Idéen var: et stillbilde av en kromfri leser ser ut som et bilde av en
  PDF, så bevegelse måtte bære at leseren er levende. Tre funn snur premisset:
  **GIF er utelukket** (180 bilder i 1440×900 blir 45–90 MB, fordi en rulling
  endrer hver piksel hvert bilde og GIF-ens mellombilde-triks ikke kjøper noe;
  VP9 er ~30× mindre), **GitHub-README-en kan ikke vise video** (markdown-
  saneringen fjerner `<video>` — bekreftet, ikke antatt), og **ingen ny
  avhengighet trengs**: Electrons egen MediaRecorder koder både VP9/WebM og
  H.264/MP4, kjørt som `npx electron`-script slik `compose-tricolor.cjs` alt
  gjør. Opptaksmetoden bør være **deterministisk bildesteg** — sett `scrollTop`
  til en utregnet posisjon per bilde og fotografer — så kadensen er eksakt av
  konstruksjon og hvert bilde kan påstås før det går inn, i stedet for
  `startScreencast`, som må resamples mot veggklokka.
  Anbefalt minste skive: **én 6 s ping-pong-rulling som `<video>` bare på
  landingssiden** (~4,4 MB for WebM+MP4-paret, MP4 fordi Safari trenger den).
  README-en kan få bevegelse via et **animert SVG-rullebånd** — ett høyt
  sidebilde bak et bevegelig vindu, ~0,4 MB — men det henger på ett uverifisert
  spørsmål: om `raw.githubusercontent.com` sin CSP blokkerer data-URI-rasteret
  inni SVG-en. Det avgjøres av et 15-minutters spike mot et kladderepo, og bør
  avgjøres før README-en loves noe. Butikkene kan uansett ikke ta animasjon
  (Edge/Chrome har bare YouTube-URL-felt); MS Store har derimot et ekte
  trailer-felt (MP4, nøyaktig 1920×1080, med PNG-miniatyr) — en senere skive.
  Og det som til slutt avgjorde: **klippets vekt er permanent** i git-
  historikken — ~4,4 MB per versjon av klippet, for alltid — og Git LFS er ingen
  utvei fordi Pages serverer pekerfila i stedet for videoen. Et repo som bærer
  et par megabyte lesevideo per release for én flates skyld er feil bytte.
  Det animerte SVG-rullebåndet faller med samme beslutning: det var billig
  (~0,4 MB), men det var README-oppgraderingen i en bevegelseshistorie som ikke
  lenger finnes, og ett animert bilde alene er en rar enslig gjenstand.
  Stillbildene bærer flatene. **Ikke foreslå video på nytt uten at Emil ber om
  det.**
- **Chat-eksport** (idé 2026-08-03; UI-beslutningen er Emils — han vil ikke cluttere eller komplisere UI, så ingen knapp legges til før han velger): tre kandidater i stigende ambisjon — (1) «Kopier som Markdown» (lim rett inn i en annen KI-app), (2) .md-fileksport med YAML-front-matter (dokument, dato, modell) og sitater som fotnoter med side + ordrett utdrag (char-siteringer konverteres til side+sitat slik utdragsmodusen allerede gjør), (3) «fortsett i annen app»-variant med to engelske innledningssetninger som gjør innlimingen selvforklarende. Datagrunnlaget i `src/renderer/src/chat-store.ts` (parts, siteringer, modell, usage) har alt som trengs; bilder noteres som *(vedlagt bilde)*, aldri base64.
- **Zotero-integrasjon** (Emils notat 2026-07-12; researchet og nivå 1 bygget 2026-09-02 etter en direkte forespørsel på LinkedIn): Nivå 0–1 er levert — ekstern-leser-workflowen dokumentert (README «Working with Zotero»; annoteringene våre er standard annots som Zoteros «Import Annotations…» adopterer) og Zotero-bevissthet i appen (`shared/zotero.ts` + `main/zotero.ts`: sti → attachment-key, lokal-API-oppslag, «Vis i Zotero», kopier sitering/referanse i lagre-menyen; PLATFORMS §18, `test:zotero`). **Parkerte, researchede spor:** *Nivå 2* — «Lagre til Zotero» i extensionen via connector-endepunktene (`POST 127.0.0.1:23119/connector/saveItems`); undersøk samtidig om viewer-redirecten vår ødelegger Zotero Connector-utvidelsens egen PDF-gjenkjenning (i så fall paritets-fix, ikke bare feature). *Nivå 3* — toveis skriving via Zotero 10+ sitt lokale write-API (bruker-godkjent API-nøkkel + `Zotero-Server-ID`-header): push annotasjoner/AI-notater som native Zotero-objekter, forbi importbegrensningene (FreeText/Ink) — uavklart om API-skapte annotasjoner vises som eksterne/read-only i Zotero-leseren. Better BibTeX CAYW-picker (`/better-bibtex/cayw`) står også urørt. **DOI-reserve (bygget 2026-09-07)** etter en lesers tips om RefRunner (DOI-basert formatterer, tredjepart med kvote og betalingsmur — avvist som integrasjon): dokumenter utenfor Zotero med DOI på de første sidene/i metadata får en «Referanse»-seksjon i lagre-menyen som på klikk henter APA-referanse og BibTeX rett fra doi.org (Crossref/DataCite content negotiation, `shared/doi.ts`, `test:doi`). Zotero-posten vinner når den finnes. **Stilvalg bygget samme dag:** én innstilling (`citationStyle`) for begge kilder, åtte kuraterte CSL-stiler som Zotero 7 leverer installert; in-text for DOI-siterte dokumenter avledes per stilfamilie, numeriske/note-stiler gir ingen. *Mulig neste:* RIS-eksport (`application/x-research-info-systems`), og å tilby DOI-oppslaget også når Zotero-posten mangler metadata.
- **Legg monetiseringsstrategi**: hvordan PDFX eventuelt kan tjene penger (lisens/kjøp/abonnement/gratis+pro — omfang avklares med Emil når det tas opp). (Emils ønske 2026-07-09. **Lagt bort 2026-09-02**, i forbindelse med Zotero-researchen: gratis + MIT + Sponsors står — integrasjoner som Zotero bygger adopsjon, ikke betalingsmur, og alt vi bygger er lokalt med null løpende kostnad. Tas ev. opp igjen som eget regnestykke når noe faktisk koster oss noe løpende.)

## Viktigste risikoer (med tiltak)
1. **Koordinat-mapping** pdf.js-viewport ↔ PDF-sideflate (y-flipp, rotasjon, cropbox) — én delt, enhetstestet transformmodul; overlegget måler quads i vår `PageRect`-flate, og EmbedPDFs modellflate er den samme (topp-venstre, y-ned, ingen flipp), mens den inkrementelle appenderen gjør flippen selv.
2. **Utseende på tvers av visere** — interop-testmatrise som fasekrav for hver annotasjonstype.
3. **To parsere** (pdf.js leser, EmbedPDF skriver) kan divergere — overlegget eier annotasjonspiksler, pdf.js lastes aldri på nytt etter lagring; test tidlig med 1000+ siders dokumenter.
4. **Inkrementell lagring-kanttilfeller** — sjekk `canBeSavedIncrementally()`, fall tilbake til full lagring; alltid temp-fil + atomisk rename.
5. **pdf.js API-endringer** (månedlige major-versjoner) — pin eksakt versjon, all pdf.js-bruk bak egen modul.
6. **Windows-integrasjon**: `second-instance`-argv får Chromium-brytere injisert — defensiv parser; single-instance-lås feiler når første instans kjører forhøyet (kjent Electron-bug).
7. **Omfang vs. én utvikler** — strengt «brukbar app per fase»; OCR/reflow/skjemaer eksplisitt utenfor omfang (KI kom inn som egen fase 9 etter Emils beslutning 2026-07-10; OCR for skannede sider kom inn 2026-10-23 — lokalt, bare i minnet, aldri skrevet inn i filen, se `src/renderer/src/ocr.ts`).
