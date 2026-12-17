# Siteringer i PDF-er som ikke lenker dem (issue #215) — målt 2026-12-17

Ønsket (phyjswang): forhåndsvisning og klikk på en sitering også når PDF-en
ikke har lenker. Koden er `src/renderer/src/text-citations.ts` (reglene) og
`citation-boxes.ts` (hvor på siden ordene står); `PdfPage` legger lenkene og
`LinkPreview` viser kortet.

## Regelen

En sitering lenkes bare når den peker på nøyaktig én oppføring i dokumentets
egen referanseliste. Leseren får ikke vite at lenken er utledet, så en feil
lenke er verre enn ingen. Filas egne lenker vinner alltid der de finnes.

## Måling

Artikler som selv lenker siteringene sine, er fasiten: vår lenke sammenlignes
med filas på samme sted. 696 PDF-er i Emils Zotero-bibliotek.

| | |
|---|---|
| PDF-er som lenker siteringene sine | 226, 220 av dem med lesbar liste |
| Våre lenker som er enige med filas | 17 970 |
| Våre lenker som er uenige | 586 (3,2 %) |
| Filas egen lenke passer ikke til siteringens navn og år (holdt utenfor) | 695 |
| PDF-er uten siteringslenker | 470, 439 med lesbar liste |
| … der minst én sitering nå får lenke | 425 |
| … siteringer som får lenke | 33 017 |

Les tallene slik:

- **De 586 er ikke 586 feil.** De ligger i 23 filer. Stikkprøver fra de fleste
  av dem viste oftest at filas egen lenke er feil, eller at målingens fasit er
  det. Ikke alle er lest. Uavklart: «Dodini et al. (2020)» (20 tilfeller) og
  «Nielsen 2017» (2, trolig vår feil).
- **Reglene er justert på det samme biblioteket.** Et annet bibliotek kan gi
  dårligere tall, særlig utenfor økonomi.
- For PDF-er uten lenker finnes ingen fasit. 180 lenker er lest for hånd; én
  var feil (et tall på en figurakse).
- Å lese listen tar 0,2 s i median (51 PDF-er, målt i Node) og 2,3 s for en
  avhandling på 353 sider, der reglene selv tok opptil 0,19 s. Det skjer én
  gang per dokument, og først når en side har noe som ligner en sitering.
- Et dokument som selv lenker siteringene sine, leses ikke i det hele tatt.

## Utenfor, med vilje

- Skannede sider (OCR), hevede tall, fotnotesiteringer, og dokumenter på over
  400 sider.
- Artikler uten overskrift over listen, og lister OCR-en i fila har rotet til
  (Keane 1997, Davis 2006, Hoch 1994).
- Presentasjonsmodus: den har egne lenker uten forhåndsvisning.

## Funnet underveis: tekstlaget ble ikke dreid

pdf.js legger tekstlaget ut for den stående siden og lar tre CSS-regler dreie
det. Vi hadde dem ikke. På roterte sider lå teksten derfor et annet sted enn
ordene (sample.pdf dreid av leseren: 0–1 av 5 linjer på ordene, 5 av 5 etter; en
liggende side med /Rotate 90: søketreffet lå på blankt papir), og markering,
søketreff og uthevinger traff feil. `clientRectsToPageRects` leser
nå også linjer som løper nedover skjermen.

## Verktøy

Målingen var et engangsskript og ligger ikke i repoet, siden den trenger et
privat bibliotek. Testene er `test:text-citations` (regler og pdf.js, i CI) og
`test:citations-desktop` (ekte app).
