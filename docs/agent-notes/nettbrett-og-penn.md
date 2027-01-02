# iPad og Android: prøvd, og lagt til side — 2027-01-02

Appen kjørte som nettside i Safari på en iPad Pro 11 (2021): åpne en PDF,
skrive, markere tekst, lagre en kopi. Emil gjorde alle fire uten å melde om
feil. Koden er ikke tatt vare på i en gren (den ville vært utdatert når noen tar den
opp igjen); dette er det man trenger for å starte på nytt.

**Beslutning (Emil):** ingen egen nettbrettversjon nå. Appen har få brukere, og
vedlikeholdet blir for mye. Berøring og penn gjøres gode på Windows, Mac og
Linux først, og det er det en nettbrettversjon senere bygger på.

## Det som trengtes for å få den til å gå

- **Eget bygg**: `src/renderer` bygget med Vite som statiske filer, uten
  Electron. Nesten alt går gjennom `PdfxApi`, så det nye var ett lag oppå
  nettleserreserven i `bridge.ts`, slik utvidelsen har sitt (`extension-api.ts`).
- **Filer**: en nettside i Safari kan ikke åpne samme fil igjen selv (ingen
  `showOpenFilePicker`, sist sjekket med Safari 27.3). Dokumentet ble kopiert
  inn i IndexedDB i to utgaver, lagret og utkast, og merkene nådde utkastet av
  seg selv, siden iPadOS kaster en side i bakgrunnen uten å spørre. «Lagre»
  skrev kopien, «Lagre kopi» ga fila ut. Chrome på Android (132+) kan skrive
  rett i originalen.
- **Safari 18**: pdf.js' vanlige bygg kaller `Map.getOrInsertComputed` og
  `Math.sumPrecise`, som kom i Safari 26.2, og uten dem ble sidene BLANKE. Løst
  med alias til `pdfjs-dist/legacy/build/`. WebKit har ikke «relaxed SIMD»:
  Tesseract må være `tesseract-core-simd-lstm`.
- **Minne**: WebKit stopper lerretet på 2^26 piksler og legger bort siden lenge
  før flere slike får plass. Taket ble satt til 2^24 per side.
- **OCR-modeller** måtte pakkes ut i bygget, som i utvidelsens (`unpackOcrModels`).

## Penn og finger på iPad

- **Pennen varsles ikke før den treffer** på iPader før M2. `html.pen-near`
  kommer da for sent, og Safari blar. Det som virket: lytt på `touchstart` (ikke
  passiv) og kall `preventDefault()` når `Touch.touchType === 'stylus'`, eller
  når pennen nettopp er sett (håndflaten). Pekerhendelsene kommer likevel, så
  tegnekoden er den samme.
- **Langt trykk gir ingen `contextmenu`** i Safari (WebKit-feil 213953). Appen
  sendte den selv etter 450 ms med én finger i ro, og stoppet `touchend` når en
  meny åpnet seg. Uten dette er fanemenyen, fanegrupper og menyen for et tomt
  sted på siden utilgjengelige. Chrome på Android sender den.
- **Markering med finger** ender uten `mouseup`. Menyen måtte vente til
  `selectionchange` hadde vært i ro i et halvt sekund og fingeren var løftet.
- **Trykk og helning** er ikke prøvd.

## Hva som er feil å anta

- `MacIntel` med `maxTouchPoints > 1` er ikke lenger bare iPad: MacBook Pro har
  hatt berøringsskjerm siden november 2026.
- På stående nettbrett (834 px) får ikke verktøylinjen plass; pennens verktøy må
  foldes sist. På telefon går den ut av skjermen.
- Chromium som emulerer iPad, sender ikke eget langt trykk. Det må prøves for hånd.

## Butikker og lagring

- Apple tar 99 dollar i året og avviser en innpakket nettside (retningslinje
  4.2). Google tar 25 dollar én gang; en ny personlig konto må ha tolv testere i
  fjorten dager.
- Safari kan slette det en nettside har lagret etter sju dager uten besøk.

## Berøring og penn på PC

Reglene siden 2027-01-02, prøvd av `test:touch` og `test:pen`:

- To fingre blar og zoomer uansett verktøy, og det første fingeren begynte på,
  kastes. Viskelær og tekst venter derfor på at fingeren flyttes eller løftes.
- En finger flytter et merke først når det er valgt. Notater kan dras med en gang.
- Et valgt tekstverktøy markerer det fingeren har valgt når markeringen har
  ligget i ro i 1,1 sekund, så man rekker å dra i håndtakene.
- Viskelærenden visker uten at et verktøy er valgt.

Alt over er prøvd med etterlignet finger og penn på Linux. Dette må prøves på
ekte utstyr (berøringsskjerm, penn eller tegnebrett på Windows):

- Et langt trykk velger et ord, og et valgt tekstverktøy markerer det. Det
  samme når håndtakene dras: markeringen skal ikke lande før man er ferdig.
- To fingre blar og zoomer jevnt, også med tegneverktøyet valgt, uten strek.
- Et sveip over håndskrift blar; et trykk velger merket, og så kan det flyttes.
- Pennen markerer tekst, og siden står i ro imens.
- Viskelærenden visker uten valgt verktøy, og siden står i ro imens.
- Håndflaten lager verken strek eller rulling mens pennen skriver.
- En iPad som tegneskjerm: kommer pennen fram som penn med trykk, eller som mus?

Gjenstår:

1. Roterte sider kan ikke tegnes på, uansett pekeverktøy.
2. Holdes pennen i ro over 0,7 sekunder, kan håndflaten bla siden. Windows kan
   stoppe håndflaten selv.
3. I den andre kolonnen i delt visning kan et merke ikke flyttes med fingeren.

**Mac med berøring**: Chromium har den bak flagget `mac-direct-touch-events`
(flettet 2026-12-18), og langt trykk mangler. Electron får den først senere.
