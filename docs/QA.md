# Kokebok for håndtesting

Det maskinene allerede har sjekket står i CLAUDE.md (CI-testene og
skrivebordstestene). Dette er resten: det som bare kan ses med egne øyne, og
det som er lett å glemme etter en stor runde. Hver oppskrift sier hva du gjør,
hva du skal se, og hvilken automatisk test som dekker resten – så du vet hva du
IKKE trenger å prøve.

Skrevet 2026-10-24 for v0.67–v0.71 (håndverktøy, samtaler på tvers av
dokumenter, OCR, issue #53, egne farger, bindersen). Eldre funksjoner har sine
egne håndsjekker i `docs/RELEASE.md` steg 1 (Print, utvidelsen, fanedrag).

## Før du begynner

```bash
npm run build
```

- Testdokumenter: «Attention Is All You Need» (`docs/screenshots/attention.pdf`,
  ikke i git), en EKTE skann (JSTOR-utskrift eller en fotokopi – `npm run
  shoot` kan lage én av attention.pdf i `docs/screenshots/_auto/attention-scan.pdf`),
  og ett passordbeskyttet dokument.
- Assistenten: en nøkkel inne, eller en lokal modell (Ollama). Testene under
  bruker ekte modell der det står; ellers holder det at svaret kommer.
- Kjør på den skjermskalaen du faktisk leser på (150 % på Surface), og én gang
  på en ekstern skjerm med annen skala – punkt 1 under er avhengig av det.

## 1. Skarp tekst ved alle zoomnivåer (v0.70, issue #53 pkt 1)

**Gjør:** Åpne attention.pdf. Zoom med Ctrl+hjul gjennom 100 → 110 → 115 → 125
→ 132 → 150 %. Stopp på hver, se på brødteksten. Prøv også fit-width og
tosidig visning. Flytt vinduet til en skjerm med annen skala.

**Se:** Teksten er like skarp på alle. Det gamle symptomet var «uklar på noen
nivåer, skarp på andre, ±1 % hjalp». Et merke (utheving) ligger nøyaktig på
teksten også etter zoom.

**Dekket av maskin:** `test:rotation` § 9 (alle bokser på hele enhetspiksler
ved 1/1.25/1.5/1.75/2). Det en test ikke ser: om bildet faktisk oppleves
skarpt – det er dette punktet.

## 2. Tekstboks: størrelse etterpå, og menyen med verktøyet valgt (v0.70, #53 pkt 2)

**Gjør:** Velg tekstverktøyet (T), klikk på siden, skriv «Prøve», klikk
utenfor. Klikk boksen igjen (uten verktøy): dra størrelsesglideren til 24 pt.
Bytt skrift til Courier. Velg tekstverktøyet igjen og klikk på den samme boksen.

**Se:** Glideren står på boksens egen størrelse; 24 pt dobler bokstavene og
boksen vokser. Courier overlever at du endrer størrelse og farge etterpå. Med
verktøyet valgt åpner klikket BÅDE redigering og menyen ved siden av. Lagre,
åpne i Edge: samme skrift, samme størrelse.

**Dekket av maskin:** `test:annot-edit` § 4–5, `test:engine` (skrift gjennom
regenerering). Håndsjekk: utseendet i Edge/Acrobat etter lagring.

## 3. Dupliser fane (v0.70, #53 pkt 3)

**Gjør:** Stå på side 6. Høyreklikk fanen → «Dupliser fane» (eller
Ctrl+Shift+K). Marker tekst i kopien. Lukk kopien.

**Se:** Kopien åpner rett til høyre, på side 6. Utheving gjort i kopien vises
i originalen uten lagring; begge faner får prikken. Lukking av kopien spør
ingenting, og merket står i originalen. Fest originalen og dupliser: kopien
er ufestet, etter den festede gruppa.

**Dekket av maskin:** `test:tab-duplicate` (alt over, mupdf-verifisert
lagring). Håndsjekk: at det kjennes riktig – det er en «ny visning», ikke et
nytt dokument.

## 4. Håndverktøy (v0.67)

**Gjør:** Trykk hånd-knappen ved pennen. Dra siden i alle retninger over
tekst, en lenke og et merke. Esc. Åpne chevronen ved hånden, slå på
«Space holder hånden», velg uthevingspennen, hold Space og dra, slipp.

**Se:** Ingenting markeres, ingen lenke åpner, ingen merker flyttes. Esc
legger hånden ned; å velge penn/utheving/form gjør det samme. Space-grepet
gir pennen tilbake når du slipper. Bryteren er av som levert (Space blar
ellers).

**Dekket av maskin:** ingen egen test (ingen reaksjon = ingenting å måle).
Dette er en ren håndsjekk, også med penn på Surface.

## 5. Samtaler på tvers av dokumenter (v0.68, issue #46)

**Gjør:** Still tre spørsmål om attention.pdf i assistenten (ett med et
klipp av figur 1). Lukk appen, åpne den igjen. Biblioteket → fanen
«Samtaler». Søk på et ord fra ett av svarene. Klikk kildebrikken «s. 6» i et
svar. Flytt attention.pdf til en annen mappe OG gi den nytt navn, åpne den
derfra.

**Se:** Samtalene er der etter omstart (ingen grense på ti lenger).
«Nylig lest»-kortet har et stille tall; «Vis samtaler» åpner fanen filtrert
på dokumentet. Søket finner samtalen med et utdrag. Kildebrikken åpner
dokumentet på side 6 med avsnittet blinkende og assistenten på den
samtalen. Den flyttede filen åpner på siden du sto, sier «Gjenkjent fra
…», og samtalene er med. Slett filen (eller flytt den uten å åpne) →
«Filen finnes ikke» i lista, og filteret «Filen mangler» viser bare den.

**Rydding:** «Rydd opp og eksporter» → «Egendefinert …» → skriv 1 måned:
dialogen SIER hvor mange den tar før du bekrefter. Skriv bokstaver i feltet:
handlingen tilbyr ingenting. Eksporter til Markdown og åpne fila.

**Passord:** Still ett spørsmål med et klipp om det låste dokumentet. Se i
`%APPDATA%\PDF Scholar\chats\` at fila for det dokumentet ikke inneholder
bildedata (søk etter `dataBase64`); når samtalen åpnes igjen står det
«Bilder ikke lagret (1)» i stedet for bildet.

**Dekket av maskin:** `test:chat-history`, `test:doc-identity`,
`test:library-desktop`, `test:identity-desktop`. Håndsjekk: lesbarheten av
lista med MANGE samtaler, og at flyttingen kjennes trygg.

## 6. OCR – tekst på skannede sider (v0.69–v0.70)

**Gjør:** Åpne en ekte skann. Vent til teksten er lest (chip i verktøylinja).
Marker en setning, kopier, lim inn et sted. Uthev to ord. Søk etter et ord
som står på side 20. Spør assistenten «Hva handler side 3 om?». Slå av
«Les tekst i bilder automatisk» i innstillingene, åpne en ANNEN skann.

**Se:** Markeringen følger ordene på skannet (ikke forskjøvet). Uthevingen
ligger på ordene. Søket viser «Leser tekst i bilder og skannede sider … N av
M» og treffene kommer mens det leser; et 30-siders dokument tar et minutt
eller to første gang, og er umiddelbart neste gang (lagret i IndexedDB).
Assistenten svarer med kildebrikker som hopper til riktig sted. Med
bryteren av: ingenting leses før du trykker «Gjenkjenn tekst» (chipen,
søkefeltets notis, eller assistentens varsel).

**Bilder på vanlige sider:** Ta et dokument med et innlimt SKJERMBILDE av
en tabell (figurene i attention.pdf er vektortegninger og har ekte tekst –
de teller ikke). Søk etter et ord som bare står i bildet. Se at det finnes,
og at ordene i bildet ikke dukker opp dobbelt når du markerer brødteksten
rundt.

**Passord:** Åpne en låst skann, lukk, åpne igjen: den leses på nytt (ingen
lagring for låste dokumenter – det er meningen).

**Dekket av maskin:** `test:ocr` (ekte motor på bygde skanner, kolonner,
rotasjon, lagring, bildetekst). Håndsjekk: hastighet og følelse på DIN
maskin, æøå på en norsk skann, at merkene ser riktige ut i Edge etterpå.

## 7. Egne farger (v0.71, issue #50) og fargehjulet i verktøylinja

**Gjør:** Marker tekst → «+» i markeringsmenyen → velg en farge i hjulet og
LUKK dialogen. Gjenta med to farger til, så en fjerde. Trykk × på én.
Åpne tusjens meny i verktøylinja: samme «+», samme lagrede farger.
Marker tekst nederst i en lang meny (mange verktøy synlige) og trykk «+».

**Se:** Ordene farges først når dialogen lukkes – ikke underveis (v0.69 farget
ved første bevegelse og fylte plassene med gule nyanser). Tre plasser: ny
farge først, en gjentatt flyttes fremst, den eldste faller ut ved fire, ×
glemmer nøyaktig én. Verktøylinja og markeringsmenyen viser SAMME liste.
Hjulet klippes ikke av menyens rullefelt – det står over «+», eller under
når det ikke er plass over.

**Dekket av maskin:** `test:custom-colors` (reglene). Håndsjekk: selve
dialogen (Electrons egen fargevelger), og plasseringen av poppen.

## 8. Bindersen og lokale filer som kontekst (v0.71)

**Gjør:** Assistenten → bindersen nederst i skrivefeltet. Se lista
(«Vedlegg», «Ingenting vedlagt ennå», tre knapper). «Fil …» → velg en
.md-fil med noen setninger du kjenner igjen. Spør «Hva står i notatene
mine?». Så «Samtale …» → legg ved en samtale fra et annet dokument.
Dra et klipp av figur 1 med klippeverktøyet. Trykk Esc, klikk utenfor.
Send et spørsmål med lista åpen.

**Se:** Bindersen får et tall (1, så 2, så 3); lista åpner seg SELV når klippet
lander. Hver brikke har sitt kryss. Med «Bekreft før deling» på navngir
stripa fila («Vedlagte filer følger med: notater.md») før første sending.
Svaret bruker notatenes innhold, men siterer dokumentet (fila er «notater»,
ikke kilde). Esc og klikk utenfor lukker lista; sending lukker den. En .exe
eller .docx avvises med beskjed («Bare PDF og tekstfiler …»); en sjette fil
avvises («Høyst 5 filer om gangen»); en tom fil sier «har ingen tekst».
Ingen brikker ligger i selve tekstfeltet lenger.

**Dekket av maskin:** `test:file-context`, `test:attach-desktop` § 1–7
(hva som faktisk forlater maskinen, med opptak). Håndsjekk: at en EKTE
modell faktisk bruker notatene og ikke siterer dem som dokumentet – ikke
prøvd mot ekte modeller ennå.

## 9. Nettsøk av/på (v0.71)

**Gjør:** Med Anthropic- eller OpenAI-nøkkel: kloden i skrivefeltet. Av
(standard): spør «Hva er dagens dato?». På: samme spørsmål. På: spør noe
som dokumentet svarer på («Hva er positional encoding her?»).

**Se:** Av = ingen nettsøk, modellen sier den ikke vet. På = den søker og
svarer med nettkilder. På + dokumentspørsmål = den søker IKKE (den har
verktøyet, men spørsmålet ba ikke om det). Bare to tilstander; tooltipen
sier hvilken. Kloden finnes ikke for Gemini/kompat (profilen).

**Dekket av maskin:** `test:ai-chat` (forespørselsform), `test:ai-settings`
(ingen klode for kompat). Håndsjekk: modellens dømmekraft – det er den
dette punktet handler om.

## 10. Ctrl+N og snarveier (v0.71)

**Gjør:** Ctrl+N. Ctrl+Shift+N. Innstillinger → tastatursnarveier → «Åpne
PDF».

**Se:** Ctrl+N åpner fildialogen (som «+» i fanelinja), Ctrl+Shift+N nytt
vindu. Kartet viser Ctrl+O og Ctrl+N på samme rad.

## 11. Skjermbilder og kopi

```bash
npm run check:shots
```

De fire assistentrammene i `docs/screenshots/_auto/` (assistant,
assistant_snip, assistant_figure, search_ai) viser den nye komposisten
(klode, binders, utsnitt, send). Velg hvilke som skal inn i `docs/screenshots/`
og `docs/store-screenshots/` – «Screenshots by hand» er regelen. README,
landingssiden og begge butikklistene er oppdatert for alt over; butikkene har
ikke fått noen versjon siden v0.54.0.

## 12. Snarveier med skjult verktøylinje (issue #61)

**Gjør:** V (løsne verktøylinja), flytt musa ned på sidene. Ctrl+G, skriv et
sidetall, Enter. Så en verktøytast du har bundet (Innstillinger →
tastatursnarveier → f.eks. «Markeringstusj»), og håndverktøyets tast om du
har gitt det en. Så Ctrl++ og Shift+R.

**Se:** Ctrl+G titter verktøylinja fram med markøren i sidefeltet og tallet
markert; den står så lenge markøren er i feltet og gjemmer seg et par
sekunder etter Enter. Verktøytasten og hånden titter den fram like lenge,
med knappen tent – regelen er at det som setter deg i et modus vises, det
som virker med én gang (zoom, rotasjon, oppslag, H) ikke: Ctrl++ og Shift+R
henter ikke verktøylinja. Med musa hvilende på verktøylinja blir den
stående; den gjemmer seg et øyeblikk etter at musa forlater den (punkt 19).
Festet verktøylinje (V igjen): ingenting av dette skjer, alt står som før.
Sidepillen nede til høyre: klikk på den markerer tallet, så et nytt
sidetall erstatter det.

## 13. Kommentarkortet ved hover og boblen ved klikk (v0.74.2)

Et notat eller en markering med en LANG kommentar (et avsnitt på 80–120 ord,
og ett på flere hundre).

- Hold pekeren over merket: kortet legger seg under merket (over det nederst i
  vinduet), står stille, og teksten fader i bunnen når det er mer. Flytt pekeren
  over på kortet – det blir stående – og rull med hjulet: siden under står
  stille. Pekeren bort fra begge, Esc, rulling av siden eller et klikk et annet
  sted lukker det.
- Klikk merket: boblen åpner høy nok til hele avsnittet uten rulling, opp til
  omtrent halve vinduet, og 400 px bred når kommentaren er lang. Dobbeltklikk på
  gripet viser hele teksten (opp til 80 % av vinduet); dobbeltklikk igjen gir
  standard. Dra gripet: den dratte størrelsen vinner, og dobbeltklikk går
  tilbake til standard.
- Berøring (Surface): det finnes ikke hover, så boblen er leseflaten; dobbelt-
  trykk på gripet skal veksle som dobbeltklikk. Penn: hover-kortet skal komme
  fra pennens sveving, og ikke stjele strøket.

**Dekket av maskin:** ingenting enda – kortet og boblens tilpasning er
pekerdrevet. Håndsjekk: følelsen av at kortet «venter» på deg (220 ms), og at
tilpasningen aldri flytter en boble du selv har dratt.

## 14. Tekstboks som vokser mens du skriver (issue #66)

**Gjør:** Velg tekstverktøyet (T) og klikk MELLOM to trykte linjer. Ikke skriv
– dra det prikkete grepet til venstre for boksen litt ned. Skriv et par ord,
så en lang setning. Klikk utenfor. Lag en boks til, dra hjørnet bredere før du
skriver, og skriv et avsnitt. Lag en tredje helt ute ved høyre marg. Gjør det
samme med fingeren på Surface (grepet og hjørnet), og med pennen.

**Se:** Den grå «Tekst» står akkurat der første bokstav kommer, midt på
høyden du klikket – ikke en halv linje under. Grepet flytter den tomme boksen
uten at den forsvinner, og markøren blinker fortsatt i den. Boksen er bare så
bred som teksten og vokser mens du skriver; ved høyre marg slutter den å vokse
og bryter linja. Etter at du har dratt hjørnet står bredden fast, og boksen
vokser bare nedover. Klikk utenfor: teksten flytter seg ikke en piksel, og en
boks du aldri skrev i blir borte. Lagre, åpne i Edge og Acrobat: samme
linjeskift, samme plass.

**Dekket av maskin:** `test:annot-edit` § 6–7 (plassering ved klikket,
plassholder, grep og hjørne nåbare med ekte peker, vokser/bryter/låst bredde,
skjermens linjeskift = filens, skriftbredder = Standard 14), `test:engine` §
15 og `test:appender` (PDFiums og vår egen skriver setter teksten likt).
Håndsjekk: følelsen med finger og penn, og at grepet ikke står i veien for
teksten til venstre.

## 15. Les sammen – Claude Code peker i PDF Scholar (2026-11-24)

**Gjør:** Installer bygget (ikke `npm run dev` – serveren starter den
INSTALLERTE appen). Tannhjulet → «KI-verktøy»: slå på Claude, og så «La
verktøyene peke og lese i PDF Scholar». Start en NY Claude Code-sesjon i
skrivebordsappen, i en mappe med en PDF. Legg PDF Scholar bak et annet vindu.
Installer også pluginen «Show your work» (+ ved skrivefeltet → Plugins → Add marketplace
`emilmsh/show-your-work` → Add plugin). Spør Claude om noe artikkelen sier, og be
den vise hvor. Skriv videre i Claude mens passasjen kommer opp. Trykk på
lenkene i svaret, også etter at du har stilt et nytt spørsmål. Trykk på et par av henvisningene i listen i
omvendt rekkefølge. Minimer PDF Scholar og be om en ny passasje. Lukk PDF
Scholar helt og be om enda en. Marker en setning i PDF Scholar og skriv «se på
det jeg har markert» i Claude. Be til slutt om en påstand du vet er feil.

**Se:** PDF Scholar legger seg OVER vinduet du er i, på riktig side med
sitatet markert – og det du skriver, havner fortsatt i Claude. Assistentpanelet
åpner på listen «Henvisninger fra KI-verktøy», med nummeret, påstanden og siden som en
knapp. Claude skriver samme nummer ved påstanden («… [3]»), og under svaret
står det en knapp per nummer («[3] s. 7») som viser passasjen og blir stående;
knappene virker i hvilken som helst rekkefølge, også etter at du har bladd et
annet sted. Fra minimert kommer vinduet tilbake uten å ta tastaturet (knappen på
oppgavelinja kan flytte seg til enden hvis appen ikke er festet – det er
prisen for at tastaturet blir stående). Med
appen lukket starter den selv (noen sekunder). Markeringen din kommer fram i
Claudes svar, og listen sier «Leste markeringen din». Den feile påstanden står
i listen med «Ikke funnet i teksten», og Claude sier at den ikke er bekreftet.

**Dekket av maskin:** `test:tool-bridge` (hvem som får svar, utelatte og
låste dokumenter, lageret, de tre verktøyene over et ekte rør) og
`test:bridge-desktop` (bryteren, passasjen som blinker, panelet på listen,
ikke-funn, et uåpnet dokument lest uten fane). Håndsjekk: at vinduet faktisk
kommer OVER et annet program uten å ta tastaturet (målt på Windows 11 –
på macOS og Linux er det ikke prøvd), at appen startes når den er lukket,
at Claude faktisk viser til kildene ved påstandene, at lenkene i svaret
tegnes i skrivebordsappen, at passasjen blir STÅENDE markert til du klikker i
dokumentet, og at kortene i PDF Scholars liste har samme nummer og ligger i
én liste (pluginens egne tester, `claude plugin test .` i
show-your-work-repoet, dekker tegningen og trykket, ikke en ekte sesjon).

## 16. Mapper og søk i biblioteket (2026-12-11)

**Gjør:** I biblioteket: «Ny mappe», skriv «Matte», Enter. Pek på et dokument
og trykk mappeknappen: hak av «Matte» og lag «Fysikk» med «Ny mappe …» i samme
meny. Dra et annet dokument til «Matte»-brikken. Velg «Matte»: bare dens
dokumenter, krysset sier «Ta ut av «Matte»». Skriv i søkefeltet (navn eller en
mappe i stien), Esc tømmer. Gi nytt navn og slett med «…» på den valgte
brikken, «Angre» henter den tilbake. Gjør det samme i utvidelsen, og med
berøring (knappene står alltid fram, forsiden åpner fortsatt ved trykk ved
siden av dem).

**Dekket av maskin:** `test:library-folders` (reglene, CI) og
`test:folders-desktop` (den ekte appen, ekte peker og taster). Håndsjekk:
utvidelsen og berøring (sveip raden sideveis med en finger og en styreplate),
og at dra-og-slipp kjennes naturlig – også til en brikke som må rulles fram.
Mange mapper er én rad som ruller sideveis, med «Alle mapper» (pilen) for en søkbar liste (dekket av maskin).

## 17. Under panseret – se og endre det KI-funksjonene sender (2026-12-12)

**Gjør:** KI-innstillingene → «Åpne Under panseret». Bla gjennom funksjonene
med Anthropic, OpenAI og en kompatibel leverandør valgt: de faste reglene
skal følge leverandøren. Endre chattens instruksjoner, lagre, still et
spørsmål og se «Siste forespørsel». Skriv egne instruksjoner, slå dem av og
på. Åpne det løsrevne assistentvinduet eller et vindu til og still et
spørsmål der: endringen skal gjelde der også uten omstart. Tilbakestill én,
så «Tilbakestill alt». Gjør det samme i utvidelsen.

**Dekket av maskin:** `test:ai-prompts` (reglene, CI) og `test:ai-settings`
(den ekte appen mot det serveren mottok, kompatibel leverandør). Håndsjekk:
Anthropic og OpenAI i den ekte appen, utvidelsen, et andre vindu og det
løsrevne assistentvinduet, og om svarene faktisk følger egne instruksjoner
(ingen test kan se det).

## 18. Temaer – lys, mørk og én felles liste (2026-12-16)

- [ ] Åpne Lesemodus. Velg Gruvbox i lys, og bytt til mørk: Gruvbox der også.
- [ ] Velg Nord i mørk, og bytt tilbake til lys: fortsatt Gruvbox.
- [ ] Les en artikkel med figurer i Gruvbox og Nord, lys og mørk. Er grå tekst og
      fargede kurver fortsatt lette å lese?
- [ ] Marker tekst, tegn med penn og åpne en lenkeforhåndsvisning i et mørkt tema.
- [ ] Velg en egen farge med «+», og se den i begge moduser.
- [ ] Sjekk utvidelsen: samme meny, samme farger.

## 19. Sider med ulik bredde, og verktøylinja som titter fram (issue #225 og #224)

`test:page-widths` og `test:toolbar-peek` dekker reglene. Det de ikke kan vise
er FØLELSEN med ekte mus: hjulet er ikke animert når en test driver det.

- [ ] Åpne et dokument med én liggende side blant stående (en rapport med en
      bred tabell). På en stående side: siden står midt i vinduet, og
      Shift+hjul eller sidelengs sveip flytter ingenting.
- [ ] Rull med musehjulet ned til den brede siden kommer inn: rullingen går
      like jevnt som ellers, ingenting hopper sidelengs, og et hakk etter at
      den har stanset kan du rulle sidelengs.
- [ ] Rull videre forbi: de stående sidene står midt i vinduet igjen.
- [ ] Knip med styreflaten til en stående side er litt bredere enn vinduet, og
      sveip sidelengs: siden kan ikke dras ut av vinduet, bare til kantene.
- [ ] Det samme med fingeren på en berøringsskjerm, og i delt visning.
- [ ] V (løsne verktøylinja). Hent den fram fra toppen, la pekeren gli et par
      piksler under den og tilbake: den blir stående. La pekeren bli borte:
      den gjemmer seg når musa har ligget i ro et halvt sekund – ikke brått,
      ikke tregt – og blir stående så lenge musa er i bevegelse.
- [ ] Marker tekst rett under den mens den er framme: den går unna underveis.
- [ ] Kast musa raskt fra siden og opp i den tomme delen av fanelinja, og la
      den ligge: verktøylinja kommer. Gå opp dit for å flytte eller lukke
      vinduet: den kommer ikke i veien.
- [ ] Hent den fram, og la pekeren gli opp i den tomme delen av fanelinja (til
      høyre for fanene): verktøylinja blir stående så lenge pekeren er der, og
      gjemmer seg når den forlater vinduet eller går ned på siden.
- [ ] Bytt, lukk og dra faner med linja løsnet: den kommer ikke i veien.
- [ ] Hent den fram ved å peke på fanelinja og gå rett ned på siden uten å
      stoppe på verktøylinja: den gjemmer seg likevel.

## 20. Skrivebeskyttede filer og navn med spesialtegn (PR #235)

- [ ] Lukk appen, gi en PDF et navn med tankestrek eller kinesiske tegn, og
      dobbeltklikk den i Utforsker. Marker noe: merket blir lagt til.
- [ ] Kryss av «Skrivebeskyttet» på en PDF, marker noe og trykk Ctrl+S: appen
      spør om kopi eller original. Prøv også å lukke fanen med ulagrede merker.

## 21. Brukerveiledningen

- [ ] Tannhjulet → «Brukerveiledning»: les ett tema og gjør det som står der.
      Stemmer stegene og navnene på knappene?
- [ ] Endre en hurtigtast og finn den igjen i veiledningen.

## 22. Rullezoom med Ctrl (v0.96.1, issue #237)

- [ ] Hold Ctrl og rull ett hakk om gangen, så fort. Siden skal gli til hvert
      trinn, og punktet under musa skal stå i ro.
- [ ] Knip på styreflaten: zoomen skal følge fingrene som før.

## 23. Nytt i PDF Scholar

- [ ] Oppdater fra en versjon før 0.97 med den vanlige oppdateringen. Varselet
      skal komme én gang, og ikke ved neste start.
- [ ] Åpne «Nytt i PDF Scholar» fra tannhjulet i utvidelsen. Punkter som bare
      gjelder skrivebordsappen, skal ikke stå der.

## 24. Oppdateringssjekk

Krever en pakket app med lavere versjonsnummer enn siste utgivelse
(`-c.extraMetadata.version=0.90.0` til electron-builder); `npm run dev` ser
aldri etter oppdateringer. Reglene dekkes av `test:update-channel`.

- [ ] Varselet kommer rundt ti sekunder etter start. Lukk det og start på nytt:
      det skal ikke komme igjen, men «Se etter oppdateringer» skal vise det.
- [ ] Tannhjulet → «Oppdateringssjekk» → «Aldri», start på nytt: ikke noe varsel.
- [ ] Windows: last ned oppdateringen og lukk varselet underveis. «Oppdatering
      klar» skal komme likevel.

## Står igjen fra RELEASE.md steg 1 (alltid)

- Skriv ut én gang – bare når Electrons hovedversjon endres (se RELEASE.md).
- Last utvidelsen på nytt i `edge://extensions` (ext:release har lagt v0.71.0
  i `dist-extension/`), åpne en PDF fra nett og én fra «Nylig lest».
- Dra en fane ut til et annet vindu med mus (den native drag-gaten).
