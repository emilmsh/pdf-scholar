# Desktop app store listing — paste-ready copy (Microsoft Store)

Copy for the **PDF Scholar** desktop app on the **Microsoft Store** (MSIX). This is
the *desktop* companion to `docs/STORE-LISTING.md` (which covers the browser
extension). Kept in sync with the app; refresh the "What's new" block on every
submission. Field limits noted per section.

**The claims come from [`MESSAGING.md`](MESSAGING.md)** — the master for what we
say about the product here, in the README, on the landing page and in the
extension listing. Change a claim there first; this file is one rendering of it.
Its shape is also machine-parsed (`scripts/lib/store-listing.ps1`), so keep the
headings and the `**EN:**` / `**NO:**` fenced blocks exactly as they are, and run
`npm run test:listing` after editing.

Category: **Productivity**. Primary language: English; add Norwegian if the
listing supports a localized variant. Privacy policy URL:
`https://github.com/emilmsh/pdf-scholar/blob/master/docs/PRIVACY.md`

> **Product declaration (required):** in Properties → Product declarations, tick
> **"This product incorporates generative AI features…"** — the assistant
> generates text (Store policy 11.16). This checkbox failed v0.17.1 certification.

---

## Name
PDF Scholar

## Short / summary description (≤ ~250 chars)
**EN:** A PDF reader for Windows, built for research — one slim toolbar, everything else out of the way until you call it, and an optional AI assistant that cites the passage it used. Free and open source.

**NO:** En PDF-leser for Windows, laget for forskning — én slank verktøylinje, alt annet unna til du henter det fram, og en valgfri AI-assistent som viser hvor svaret kom fra. Gratis og åpen kildekode.

---

## Description (≤ 10 000 chars)

**EN:**
```
PDF Scholar is a PDF reader and annotator for Windows, for the documents you work through rather than skim: research articles, reports, books. The window is nearly all page — one slim toolbar carries the tools, the panels stay out of the way until called, and the toolbar itself can be unpinned. Annotation happens at the text you select, every mark is listed in a panel beside the document, and the optional AI assistant answers from the document and cites the passage it used.

Free and open source (MIT). No account, no sign-in, no tracking, no ads. Nothing goes online unless you ask: the optional AI uses your own key, and a reference or a cited paper's abstract is fetched on a click. Native x64 and arm64, so Windows-on-ARM machines run the app without emulation. The Store keeps it updated.

READING
• Smooth scrolling; zoom centres on the cursor or pinch point; fit width or page
• Light, dark or Auto, and one list of themes for both: Default, Sepia, Gray, Green, Blue, Gruvbox, Nord, Solarized or your own colour, plus Black in the dark; a slider sets the strength, and a dark theme can keep pictures in their original colours or leave the page white as printed
• Page rotation, two-page spread, page by page (one page or spread at a time, turned instead of scrolled), and a full-screen presentation mode
• Table of contents, thumbnails and bookmarks
• Rest the pointer on a citation, a figure or an equation to preview it beside the text; on a citation, one click fetches the cited paper's abstract from free scholarly databases (arXiv, Europe PMC, Crossref, OpenAlex)
• Back/forward navigation after following internal links
• Reading positions are remembered; the library lists recent files or shows their first pages with how far you read, and the ones you return to can be pinned
• Tabs can be pinned, and each window gets its tabs back at the next launch; going back to the library closes nothing
• Keyboard shortcuts are listed in one map and can be rebound or reset
• Opens PDFs from File Explorer, with a Recent list on the taskbar; PDF files get a document icon of their own, or one you choose

SPLIT VIEW
• Two columns of the same document, each with its own page, zoom and rotation — a table or figure can stay in view beside the text that discusses it
• The second column can also hold another document — drag its tab into the view, or pick it under "Open in split view" in the view menu — so two papers can be read and annotated side by side; the columns can swap sides
• Annotations land in the document they are made in — with one document open they appear in both columns, and two windows on one file also stay in sync
• Ctrl+click on an internal link opens the target in the other column

ANNOTATION
Selecting text opens the annotation menu at the selection; every mark is listed in a panel beside the document.
• Highlight, underline, strikeout and squiggly; pen and marker with hold-to-straighten; shapes, sticky notes, free text and text-anchored comments
• The notes panel lists every mark by page, with search and filters; comments are edited directly in the list; a summary exports to Word, Markdown or HTML
• Comments in the margin: notes shown as visible text beside the page, and an export that sets them in a widened margin, numbered at their anchors — the original untouched
• With a stylus, the pen draws while a finger scrolls and zooms; pen pressure varies the line width and is preserved in the saved file
• The text tool uses the PDF's standard typefaces — Helvetica, Times or Courier, bold and italic — so the text stays searchable in every reader
• A signature can be drawn once — or added as an image — and stamped where needed. It is stored locally (placing a signature is not the same as digitally signing a document)
• Password-protected documents open, can be annotated, and keep their protection when saved
• Files attached to a document — a court filing's exhibits, a portfolio's files — are listed in the side panel and open or save from there; a paperclip on a page opens its file. Only document, data and media types open; anything that could run is saved, never launched
• Colour, thickness and opacity are set per tool and remembered; existing marks can be adjusted rather than redrawn
• An optional name in settings fills the standard PDF author field on new annotations
• A document from a Zotero library gets a Zotero section in the save menu: show the item in Zotero, or copy an in-text citation, full reference or BibTeX entry — stored and linked attachments alike. A document outside Zotero that carries a DOI gets the same three from doi.org on a click, and the citation style (APA, Chicago, Harvard, IEEE, MLA, Nature, Vancouver) is yours to pick
• Edits are held in a draft until saved; what is saved is standard PDF annotations, which open correctly in Acrobat and other viewers

SEARCH
Both modes live in one search bar, a tab apart.
• By words: match case, whole word, a results list with excerpts that folds away so it never covers the hit, and every match marked on the page
• By meaning: describe a topic in your own words and get the passages that discuss it, ranked (uses the assistant's key)
• Scanned pages are searched too: a page that is only a picture of text is read by text recognition on your own computer, and its words can then be found, selected, marked and asked about like any other page's. Nothing is sent anywhere for this, and nothing is written into the file

AI ASSISTANT (optional — bring your own key)
• Answers cite their sources: each claim links to the passage it came from
• Structured article summaries; explain, simplify, critique or ask a question about selected text
• A figure or region can be cropped into the chat and asked about
• A scanned document is read the same way: the assistant gets the text recognised on your computer, with clickable citations, instead of only pages attached as images
• Conversations are kept with their document and listed across documents in the library, searchable; an earlier conversation, about this paper or another, can be attached to a new question as context
• A paperclip in the composer attaches an earlier conversation, an image or a local file (a PDF or a text file) as context; the open document stays the only source the assistant cites
• The assistant can open in its own window; a citation click still goes to the passage in the document's window
• LaTeX in answers is rendered; optional web search, off by default
• AI access switch: "Confirm before sharing" asks the first time a document goes to a provider and shows what is attached; "Off" blocks every AI request
• Providers: OpenAI, Claude (Anthropic), Google Gemini, Azure OpenAI, OpenRouter, Grok (xAI), Mistral and Groq — one key field each — plus any OpenAI-compatible endpoint and local models via Ollama or LM Studio (no key needed). Requests go directly to the provider; with a local model the document never leaves the machine. PDF Scholar operates no server.

Source code: https://github.com/emilmsh/pdf-scholar
```

**NO:**
```
PDF Scholar er en PDF-leser og -annotator for Windows, for dokumentene du jobber deg gjennom og ikke bare skummer: forskningsartikler, rapporter, bøker. Vinduet er nesten bare side — én slank verktøylinje bærer verktøyene, panelene holder seg unna til de hentes fram, og verktøylinja kan løsnes helt. Annotering skjer ved teksten du merker, hvert merke listes i et panel ved siden av dokumentet, og den valgfrie AI-assistenten svarer ut fra dokumentet og viser hvilket avsnitt den brukte.

Gratis og åpen kildekode (MIT). Ingen konto, ingen innlogging, ingen sporing, ingen reklame. Ingenting går på nett med mindre du ber om det: den valgfrie AI-en bruker din egen nøkkel, og en referanse eller sammendraget til en sitert artikkel hentes med et klikk. Både x64 og arm64, så Windows-på-ARM-maskiner kjører appen uten emulering. Store holder appen oppdatert.

LESING
• Jevn rulling; zoom sentreres om pekeren eller knipepunktet; tilpass bredde eller side
• Lys, mørk eller Auto, og én liste med temaer for begge: Standard, Sepia, Grå, Grønn, Blå, Gruvbox, Nord, Solarized eller din egen farge, pluss Svart i mørk modus; en glidebryter setter styrken, og et mørkt tema kan beholde bildenes originalfarger eller la siden være hvit som på trykk
• Siderotasjon, tosiders oppslag, side for side (én side eller ett oppslag om gangen, bladd i stedet for rullet) og fullskjerms presentasjonsmodus
• Innholdsfortegnelse, miniatyrer og bokmerker
• Hold pekeren over en henvisning, en figur eller en ligning for å forhåndsvise den ved siden av teksten; på en henvisning henter ett klikk sammendraget til den siterte artikkelen fra åpne fagdatabaser (arXiv, Europe PMC, Crossref, OpenAlex)
• Fram/tilbake-navigasjon etter fulgte interne lenker
• Leseposisjonen huskes; biblioteket viser nylige filer som liste eller som forsider med hvor langt du har lest, og de du kommer tilbake til kan festes
• Faner kan festes, og hvert vindu får fanene sine tilbake ved neste oppstart; å gå til biblioteket lukker ingenting
• Hurtigtastene står i ett kart og kan bindes om eller tilbakestilles
• Åpner PDF-er fra Utforsker, med en «Nylig»-liste på oppgavelinjen; PDF-filer får et eget dokumentikon, eller et du velger selv

DELT VISNING
• To kolonner av samme dokument, hver med egen side, zoom og rotasjon — en tabell eller figur kan stå framme ved siden av teksten som omtaler den
• Den andre kolonnen kan også vise et annet dokument — dra fanen inn i visningen, eller velg det under «Åpne i delt visning» i visningsmenyen — så to artikler kan leses og annoteres side om side; kolonnene kan bytte plass
• Merknader lander i dokumentet de settes i — med ett dokument åpent vises de i begge kolonnene, og to vinduer på samme fil holdes også synkronisert
• Ctrl+klikk på en intern lenke åpner målet i den andre kolonnen

ANNOTERING
Å merke tekst åpner annoteringsmenyen ved merkingen; hvert merke listes i et panel ved siden av dokumentet.
• Utheving, understreking, gjennomstreking og bølget strek; penn og tusj med hold-for-å-rette; former, gule lapper, fritekst og tekstforankrede kommentarer
• Notatpanelet lister hvert merke per side, med søk og filtre; kommentarer redigeres direkte i lista; en oppsummering eksporteres til Word, Markdown eller HTML
• Kommentarer i margen: notater vist som synlig tekst ved siden av siden, og en eksport som setter dem i en utvidet marg, nummerert ved ankrene — originalen urørt
• Med penn på berøringsskjerm tegner pennen mens fingeren blar og zoomer; pennetrykk varierer strekbredden og bevares i den lagrede filen
• Tekstverktøyet bruker PDF-ens standardskrifter — Helvetica, Times eller Courier, fet og kursiv — så teksten forblir søkbar i enhver leser
• Signaturen tegnes én gang — eller legges til som bilde — og stemples inn der den trengs. Den lagres lokalt (å plassere en signatur er ikke det samme som å signere digitalt)
• Passordbeskyttede dokumenter åpnes, kan annoteres, og beholder beskyttelsen ved lagring
• Filer som er lagt ved et dokument — bilagene til et prosesskriv, filene i en portefølje — listes i sidepanelet og åpnes eller lagres derfra; en binders på siden åpner filen sin. Bare dokument-, data- og medietyper åpnes; alt som kan kjøre, lagres og startes aldri
• Farge, tykkelse og gjennomsiktighet settes per verktøy og huskes; eksisterende merker kan justeres i stedet for å tegnes på nytt
• Et valgfritt navn i innstillingene fyller PDF-ens standard forfatterfelt på nye merknader
• Et dokument fra et Zotero-bibliotek får en Zotero-del i lagre-menyen: vis elementet i Zotero, eller kopier en henvisning, full referanse eller BibTeX-oppføringen — både lagrede og lenkede vedlegg. Et dokument utenfor Zotero med DOI får de samme tre fra doi.org med ett klikk, og siteringsstilen (APA, Chicago, Harvard, IEEE, MLA, Nature, Vancouver) velger du selv
• Endringer holdes i et utkast til du lagrer; det som lagres er standard PDF-annoteringer, som åpnes riktig i Acrobat og andre lesere

SØK
Begge modusene bor i én søkelinje, en fane fra hverandre.
• Etter ord: skill store/små, helord, en treffliste med utdrag som kan slås sammen så den aldri dekker treffet, og hvert treff markert på siden
• Etter mening: beskriv et tema med egne ord og få avsnittene som omtaler det, rangert (bruker assistentens nøkkel)
• Skannede sider søkes også: en side som bare er et bilde av tekst, leses av tekstgjenkjenning på din egen maskin, og ordene kan deretter finnes, merkes og spørres om som på enhver annen side. Ingenting sendes noe sted for dette, og ingenting skrives inn i filen

AI-ASSISTENT (valgfri – egen nøkkel)
• Svarene viser kildene sine: hver påstand lenker til avsnittet den kom fra
• Strukturerte artikkelsammendrag; forklar, forenkle, kritiser eller still et spørsmål om merket tekst
• En figur eller et område kan klippes inn i samtalen og spørres om
• Et skannet dokument leses på samme måte: assistenten får teksten som er gjenkjent på maskinen din, med klikkbare kildehenvisninger, i stedet for bare sider lagt ved som bilder
• Samtaler beholdes sammen med dokumentet og listes på tvers av dokumenter i biblioteket, søkbare; en tidligere samtale, om denne artikkelen eller en annen, kan legges ved et nytt spørsmål som kontekst
• En binders i skrivefeltet legger ved en tidligere samtale, et bilde eller en lokal fil (en PDF eller en tekstfil) som kontekst; det åpne dokumentet er fortsatt den eneste kilden assistenten oppgir
• Assistenten kan åpnes i eget vindu; et sitatklikk går fortsatt til avsnittet i dokumentvinduet
• LaTeX i svar gjengis; valgfritt nettsøk, av som standard
• AI-tilgang: «Bekreft før deling» spør første gang et dokument sendes til en leverandør og viser hva som legges ved; «Av» stopper alle AI-forespørsler
• Leverandører: OpenAI, Claude (Anthropic), Google Gemini, Azure OpenAI, OpenRouter, Grok (xAI), Mistral og Groq — ett nøkkelfelt hver — pluss et hvilket som helst OpenAI-kompatibelt endepunkt og lokale modeller via Ollama eller LM Studio (uten nøkkel). Forespørslene går rett til leverandøren; med en lokal modell forlater dokumentet aldri maskinen. PDF Scholar driver ingen egen server.

Kildekode: https://github.com/emilmsh/pdf-scholar
```

---

## What's new in this version (≤ 1 500 chars) — v0.97.0

*(The Store was sent v0.91.0 on 2026-12-01, so this covers
v0.91.1–v0.97.0. The next full release restamps the heading with its own
version and adds what came after.)*

**EN:**
```
• Folders in the library, and a search over names and folders
• "Under the hood" in the AI settings shows what each AI feature sends and lets you change its instructions
• New themes: Gruvbox, Nord and Solarized. Every theme has a light and a dark version, and you can choose one for each
• Citations become links to the reference list also in papers whose PDF has no links; rest the pointer on one to see the reference
• In split view, a button locks the two columns so they scroll together
• A page that fits the window stays centred, also in documents with pages of different widths
• Zooming with Ctrl and the mouse wheel is smoother
• An unpinned toolbar is easier to bring out and harder to lose
• PDFs whose file names have Chinese, Polish or other letters from outside Western Europe can be annotated when opened straight from File Explorer, and read-only PDFs can be annotated too
• If you use the assistant with your ChatGPT plan: sign in once more under "API keys & providers" in the settings menu. The app uses OpenAI's own sign-in for open-source apps
• More models in the assistant, and models that cannot read images are marked in the menu
• A user guide and "What's new in PDF Scholar" in the settings menu
```

**NO:**
```
• Mapper i biblioteket, og søk i navn og mapper
• «Under panseret» i KI-innstillingene viser hva hver KI-funksjon sender, og lar deg endre instruksjonene
• Nye temaer: Gruvbox, Nord og Solarized. Hvert tema har en lys og en mørk utgave, og du kan velge ett for hver
• Henvisninger blir lenker til litteraturlisten også i artikler der PDF-en ikke har lenker; hold pekeren over en for å se referansen
• I delt visning låser en knapp de to kolonnene så de ruller sammen
• En side som får plass i vinduet, holder seg midtstilt, også i dokumenter med sider av ulik bredde
• Zoom med Ctrl og musehjulet er mykere
• En løsnet verktøylinje er lettere å hente fram og vanskeligere å miste
• PDF-er med kinesiske, polske eller andre bokstaver utenfor Vest-Europa i filnavnet kan annoteres når de åpnes rett fra Utforsker, og skrivebeskyttede PDF-er kan også annoteres
• Bruker du assistenten med ChatGPT-abonnementet ditt: logg inn én gang til under «API-nøkler og leverandører» i innstillingsmenyen. Appen bruker OpenAIs egen innlogging for åpen kildekode
• Flere modeller i assistenten, og modeller som ikke kan lese bilder, er merket i menyen
• En brukerveiledning og «Nytt i PDF Scholar» i innstillingsmenyen
```

---

---

## Partner Center listing fields

The live listing has **two** languages, `en-us` and `no` (`store-publish.ps1
-CheckOnly` prints what is published), and both blocks below are live copy. The
publish script routes NO copy to `nb`/`nn`/`no` listings and EN to everything
else, so each gets its own description, features and release notes.

### Product features (≤ 20 items, ≤ 200 chars each)

**EN:**
```
PDF reader and annotator for Windows, for long documents: articles, reports, books
Light and dark themes: Sepia, Gruvbox, Nord, Solarized and more, or your own colour
Split view: two columns — the same document or two different ones — each with its own page, zoom and rotation
Selecting text opens the annotation menu at the selection
A notes panel lists every mark, with search, filters and export to Word, Markdown or HTML
Comments in the margin, and a print-ready export with the comments set in a widened margin
Highlight, underline, strikeout, squiggly, pen, marker, shapes, notes and free text
Rest the pointer on a citation, figure or equation to preview it; fetch a cited paper's abstract with one click
Recent files as a grid of first pages; pinned tabs, and your tabs back at the next launch
Pressure-sensitive pen; the pen draws while a finger scrolls
Existing marks can be adjusted rather than redrawn
Standard PDF annotations that open correctly in Acrobat and other viewers
Optional AI assistant that cites the passage each answer came from
Bring your own AI key, or run a local model via Ollama/LM Studio with no key
An AI access switch: confirm before a document is first shared, or block AI requests entirely
Native x64 and arm64; the Store keeps the app updated
Free and open source (MIT) — no account, no tracking, no ads
```

**NO:**
```
PDF-leser og -annotator for Windows, for lange dokumenter: artikler, rapporter, bøker
Lyse og mørke temaer: Sepia, Gruvbox, Nord, Solarized og flere, eller din egen farge
Delt visning: to kolonner — samme dokument eller to ulike — hver med egen side, zoom og rotasjon
Å merke tekst åpner annoteringsmenyen ved merkingen
Et notatpanel lister hvert merke, med søk, filtre og eksport til Word, Markdown eller HTML
Kommentarer i margen, og en utskriftsklar eksport med kommentarene satt i en utvidet marg
Utheving, understreking, gjennomstreking, bølget strek, penn, tusj, former, notater og fritekst
Hold pekeren over en henvisning, figur eller ligning for å forhåndsvise den; hent sammendraget til en sitert artikkel med ett klikk
Nylige filer som et rutenett av forsider; festede faner, og fanene tilbake ved neste oppstart
Trykkfølsom penn; pennen tegner mens fingeren blar
Eksisterende merker kan justeres i stedet for å tegnes på nytt
Standard PDF-annoteringer som åpnes riktig i Acrobat og andre lesere
Valgfri AI-assistent som viser hvilket avsnitt hvert svar kom fra
Bruk din egen AI-nøkkel, eller kjør en lokal modell via Ollama/LM Studio uten nøkkel
AI-tilgang: bekreft før et dokument deles første gang, eller stopp alle AI-forespørsler
Både x64 og arm64; Store holder appen oppdatert
Gratis og åpen kildekode (MIT) — ingen konto, ingen sporing, ingen reklame
```

### Search terms (≤ 7, ≤ 30 chars each — not shown to users)

**EN:** `PDF reader`, `PDF annotator`, `annotate PDF`, `highlight PDF`, `PDF viewer`, `research papers`, `AI PDF assistant`

**NO:** `PDF-leser`, `PDF-annotator`, `annoter PDF`, `uthev PDF`, `PDF-visning`, `forskningsartikler`, `AI PDF-assistent`

### Copyright and trademark info (≤ 200 chars)

**EN:** `© 2026 Emil Mathias Strøm Halseth. Free and open source under the MIT License.`

**NO:** `© 2026 Emil Mathias Strøm Halseth. Gratis og åpen kildekode under MIT-lisensen.`

### Additional license terms (≤ 10 000 chars)

**EN:**
```
PDF Scholar is free and open-source software, licensed under the MIT License: https://github.com/emilmsh/pdf-scholar/blob/master/LICENSE

The AI assistant is optional and runs on your own third-party API key (Anthropic, OpenAI, Azure OpenAI or another OpenAI-compatible service) or on a local model server (e.g. Ollama or LM Studio, no key needed). When you use it, the relevant document text is sent from your device directly to the provider you chose, under your key and that provider's terms — with a local model it stays on your device. PDF Scholar operates no server and collects no data. See the privacy policy: https://github.com/emilmsh/pdf-scholar/blob/master/docs/PRIVACY.md
```

**NO:**
```
PDF Scholar er gratis og åpen kildekode, lisensiert under MIT-lisensen: https://github.com/emilmsh/pdf-scholar/blob/master/LICENSE

AI-assistenten er valgfri og bruker din egen tredjeparts API-nøkkel (Anthropic, OpenAI, Azure OpenAI eller en annen OpenAI-kompatibel tjeneste) eller en lokal modellserver (f.eks. Ollama eller LM Studio, uten nøkkel). Når du bruker den, sendes relevant dokumenttekst fra maskinen din direkte til leverandøren du valgte, under din nøkkel og deres vilkår — med en lokal modell blir den på maskinen. PDF Scholar kjører ingen egen server og samler ikke inn data. Se personvernerklæringen: https://github.com/emilmsh/pdf-scholar/blob/master/docs/PRIVACY.md
```

### Developed by (≤ 255 chars)
`Emil Mathias Strøm Halseth`

## Screenshots
The desktop listing uses the README set at full resolution (2880×1800), in
the README's narrative order (Emil, 2026-08-22); the Microsoft Store accepts
them directly. Partner Center takes at most **ten** desktop screenshots, and
the README has grown past that: `read_together` stays out (the Store build
cannot connect to the AI tools outside the app) and so does `shortcuts` (the
keyboard map is a nice-to-have, not a pillar — `scripts/lib/shots.json`).
Since 2026-12-02 the ten are: tricolor, link_preview, dual-pane, annotations,
margin, search_ai, search_scan, assistant, assistant_snip, assistant_figure —
the same in the English and the Norwegian listing. Each slot in Partner
Center has its own upload that replaces that picture in place. The five-frame
1280×800 set in `docs/store-screenshots/` is for the extension stores only,
which require that exact size. Which frame goes to which surface is listed
once in `scripts/lib/shots.json` (rendered as a table in `docs/RELEASE.md`).
Store icon: `build/icon.png` (512×512).
