# PDF Scholar — Privacy Policy

_Last updated: 2026-12-23_

PDF Scholar (the desktop app and the browser extension) is a local-first PDF
reader and annotator. **It collects no data about you.**

## What the app does with your data

- **Your documents stay on your machine.** PDFs are opened, rendered and
  annotated locally. Annotations are written into the PDF file itself. Nothing
  is uploaded anywhere by the reader or the annotator.
- **No telemetry, no analytics, no tracking.** The app phones home to no one and
  contains no advertising or analytics SDKs.
- **Settings and reading positions** (recent files, per-file positions, theme,
  window size) are stored locally on your device and never transmitted.
- **First-page pictures of your recent files** — only if you switch the
  library's «Recently read» list to show first pages. A small picture of page 1
  of each recent file is then kept locally next to the settings (in the browser
  extension, in the extension's own browser storage), deleted when the file
  leaves the recent-files list, and never transmitted. A password-protected
  document gets no picture at all. While the plain list is chosen, no picture
  is taken.

## AI assistant (optional, off by default)

The AI features only work if you enter **your own API key** for a provider,
sign in with your own **ChatGPT plan** (desktop app only), or point the app at a
local model server. Nothing is sent in the background:
document content leaves your machine only when you use an AI action, and each
request goes **directly from your machine to the provider you chose** under
your key and their privacy terms. There is no intermediary server operated by
PDF Scholar. Your key is sent to that one provider, as the credential on your
own request, and to no one else — never to us.

**Scanned pages and text in images.** A page with no text of its own, and an
image on a page that has text (a figure, a table pasted in as a picture), is read
by text recognition (Tesseract) on your device, so its words can be searched,
selected and highlighted.
Nothing is sent anywhere for that, and the recognised words are not written into
your file. So that a document does not have to be read again every time it is
opened, the words are kept in the app's own storage on this device (the
browser's storage for the extension), for the 150 most recently read documents;
older ones are dropped. **A password-protected document's words are never
kept** — they would sit unencrypted on disk for a file its owner chose to
encrypt. A setting decides whether scanned pages are read as soon as they are
shown, or only when you ask for it per document. When you use the assistant on
such a document, those words are its text and go along exactly as described
below.

**What an AI action sends.** Asking the assistant a question, the one-click
document summary, the AI search, and the quick actions on a selected passage or
a snipped region all send document content with the request. Normally that is
the **whole extractable text** of the document (for documents larger than the
model's context window, an automatically chosen excerpt of the pages) — plus,
depending on the action, the selected text, your question and the conversation
so far, your annotations (for the annotations question), or images: a snipped
region, or pages you attach so a scanned document can be read. What you attach
with the composer's paperclip goes too: the text of an earlier conversation
(never its images), and the text of a local file you choose — a PDF's
extractable text, or a text file as it is — capped in size and sent with every
question in that conversation until you take it off; with "Confirm before
sharing" on, the strip names each file before the first request carrying it
leaves. Note that some
quick actions (Explain, Simplify, Critique, Find the reference,
snip-to-explain) fire as soon as they are chosen — choosing the action **is**
the request. The assistant labels what rides along (a "whole document" or
excerpt chip on the answer). The optional web search — off by default — lets
the provider run searches on its side while it answers, and those search
queries can be derived from the document.

**What the app tells the model, and your own instructions.** "Under the hood"
in the AI settings shows the instructions each AI feature sends, the fixed
rules the app adds, and the last request your window sent (kept in that
window's memory only, never written to disk). You can change a feature's
instructions there, and write **your own instructions** — who you are, how you
want answers. Both are kept on this machine only (not in your settings file,
and not synced). While your own instructions are switched on, they are sent
with every AI request to the provider you configured, like the rest of the
instructions; the passage search sends neither. "Reset all" in the same place
deletes them.

**Who receives it.** The provider you configured: Anthropic, OpenAI,
Azure OpenAI, OpenRouter, Google Gemini, xAI (Grok), Mistral, Groq, or any
OpenAI-compatible endpoint you point the app at. With a **local** server
(Ollama, LM Studio) the content stays on your machine. What a hosted provider
does with received content — retention, training, region — is governed by your
agreement with that provider, not by the app.

**Signed in with a ChatGPT plan** (desktop app only). Instead of an API key you
can sign in with your own ChatGPT account, through OpenAI's «Sign in with
ChatGPT». The sign-in happens on OpenAI's own page in your browser; the app
receives the resulting tokens on a local port (127.0.0.1) and never sees your
password. What goes to OpenAI:

- with the sign-in: the app's name and a random identifier made for this
  installation, which is how OpenAI knows a later sign-in comes from the same
  place;
- with an AI action: the same as with an API key — your question and what the
  action attaches, sent directly to OpenAI (api.openai.com). It counts against
  your ChatGPT plan.

What the app receives and keeps, on your machine only: the tokens, encrypted
like an API key (below), and your account's e-mail address and OpenAI's
identifiers for it, so that the settings can show which account is in use and
offer it again. OpenAI shares no other account data the app uses. Signing out
ends the session at OpenAI and deletes the tokens; the settings say so if OpenAI
did not confirm it. You can also disconnect the app in ChatGPT's own settings.
What OpenAI does with received content is governed by your agreement with
OpenAI, not by the app. PDF Scholar is not affiliated with or endorsed by
OpenAI.

The browser extension can use the desktop app's sign-in when both are installed:
the question goes from the extension to the app on the same machine, and from
there to OpenAI. No token reaches the extension.

**The AI access switch.** The AI settings hold a three-position switch: **On**
(AI actions fire when used), **Confirm before sharing** (the first time a
document is sent to a provider in a session — one-click actions included — the
request pauses and names the model and what is about to be attached; follow-up
questions about the same document to the same provider then pass, since nothing
new leaves the machine, and a new document or a new provider asks again), and
**Off** (no request is sent at all: the app refuses
in the transport layer, not just in the interface, so a stored key cannot leak
content by accident). If your licence to a document does not permit sharing it
with an AI service, use Confirm or Off — the app cannot know what your
subscriptions and licences allow.

**AI tools on your computer (desktop app only).** So that an AI tool you run
yourself — Claude Code, Claude Desktop, Codex and the like — can find what you
noted, the desktop app keeps a small record per document of your annotations
(the words each highlight marks, your comments, notes and text boxes, the
document's title, DOI and page count) next to its other local data. It is
written on your device whenever a document's annotations change, never
transmitted by the app, and removed when the document has none. While a tool is
switched on, the app also reads the annotations of the documents in your recent
list that it has not read since they last changed, on your device, to keep the
same record for them. **A password-protected document's record holds nothing
but the fact that it is locked.** Nothing reads this record unless you turn a
tool on under "AI tools" in the settings menu; **every tool's switch is off
until you do**. A tool switched on starts PDF Scholar's own read-only server on
your machine, which opens no network port. The tool can then read those records
and your AI conversations (their text and the passages the answers cited). Unless
you also turn on Read together (the next paragraph), it
never gets images, the PDFs themselves, or where a file lives: there is no path
or folder name, and a document is named by its file name and a short id. It
never gets who wrote a mark, or anything at all about a password-protected
document or one you chose to keep out (single documents or whole folders, in
the same dialog). **What the tool reads goes to whichever AI provider that tool
uses, under that tool's terms.** That is the point of turning it on, and it is
outside this app's control. Text from a PDF (the words you highlighted, a
passage an answer cited) reaches that tool's model too. The server marks it as
data rather than instructions, which lowers but does not remove the chance
that a document written to manipulate an AI tool does so. Turning a tool's
switch off removes PDF Scholar from that tool's configuration and makes the
server refuse that tool at once, even where its entry was set up by hand. The
switches are separate from the AI access switch above, which governs the app's
own assistant. The Annotations tab's "Copy for AI"
puts the same kind of text for the open document on your clipboard, for you to
paste wherever you choose; nothing is sent by the copy itself.

**Reading together with an AI tool (desktop app only, off until you turn it
on).** "Read together", a switch of its own in the same dialog, lets the tools
you have turned on work with the app while it is open. It is more than the
above, and the difference is the point of having a separate switch: a tool can
then (1) have PDF Scholar show you a passage — it names a PDF on your computer
by its path, a page and the words it quotes, and PDF Scholar opens the
document, goes there and tells the tool whether those words are in the
document; (2) **read a document's text** as PDF Scholar reads it, page by page;
and (3) ask what you have in front of you, and be told **the full path** of the
open document, the page you are on and **the text you have selected**. All of
that goes to whichever AI provider the tool uses, under that tool's terms. The
app listens for such requests on a named pipe on your own machine (no network
port), only while this switch and a tool's switch are both on, and only from a
program that can read a token the app keeps in your own profile folder. A
document you keep out and a password-protected one are neither shown, read nor
named: a tool that asks what is open while one is in front learns only that
something is. Everything a tool pointed at **and everything it read** is listed
in the right panel's "References" tab, beside the assistant, per session of the
tool, and kept on your device in the app's data folder until you delete the
list; a list holds the quoted words, the claim the tool attached to them, and
the document's path. A document that is not open is read without being opened,
and without the app recognising text in a scan on a tool's word. Turning the
switch off stops the app listening at once.

How the key is protected where it is stored depends on what the platform offers,
and the app uses the strongest option available on each. The assistant's key
settings state which of the cases below applies on your machine:

- **Desktop app (Windows, macOS, and Linux with a keyring).** The key is
  encrypted at rest by the operating system's own key store — Windows DPAPI,
  macOS Keychain, or Linux Secret Service via gnome-keyring or kwallet. Only your
  user account on that machine can decrypt it, so copying the file elsewhere
  yields nothing useful.
- **Desktop app on Linux with no keyring daemon.** There is no key store to
  encrypt with, and no safe place to keep an encryption key either — so the app
  keeps the API key in memory for that session only and writes nothing to disk.
  You re-enter it next launch.
- **Browser extension.** An extension has no access to the operating system's key
  store. The key is therefore encrypted with AES-GCM under a key that no script
  can read out (a non-extractable WebCrypto key). That protects it from anything
  which merely *reads* the browser profile — a backup, a synced copy, another
  program on disk. It does **not** protect it from code running inside that
  browser profile, which can use the key without ever seeing it, and the browser
  makes no guarantee that the encryption key itself is encrypted where it is
  stored. It is a layer against copies of the profile rather than the equivalent
  of an OS keychain. Where the encryption is unavailable altogether (a hardened
  profile, some private modes), the extension behaves as Linux without a keyring
  does: the key stays in memory for the session and nothing is written.
- **Keys stored by an older version.** Earlier versions wrote the key to a file
  unencrypted where no key store was available. The app now takes any such
  plaintext off disk on first launch — re-encrypting it in the key store, or
  moving it into memory for the session where there is none. If that rewrite
  cannot be saved (a read-only profile, a full disk), the settings panel reports
  the key as unencrypted, so you can re-enter it and move it to safe storage.

None of these stop a program already running as your user: it can ask for the key
to be decrypted, exactly as the app does. That is the ceiling for anything that
remembers a credential without asking you for a master password every time, so
set a spending cap in the provider's console as well — the app's key settings link
straight to it.

## References and abstracts (optional, on request)

Two lookups go online, each only when you click it. Neither needs a key or an
account, and nothing else from the document, and nothing about you, goes with
either request.

**A document's own reference.** A document that prints a DOI (and is not in
your Zotero library) gets a reference section in the save menu. Clicking it
sends **that DOI** to `doi.org`, which returns the reference and BibTeX entry
from the registration agency (Crossref or DataCite).

**The abstract behind a citation.** Resting the pointer on a citation shows the
reference-list entry it points to, read from the document on your machine. That
preview sends nothing. Below it, a **«Sammendrag» / «Abstract»** button fetches
the cited paper's abstract — only when you click it. The click sends **the text
of that one reference-list entry** (or just the DOI or arXiv number printed in
it) to these free public scholarly databases:

- Crossref (`api.crossref.org`) — to find which paper the entry names, and for
  the abstract where the publisher deposited one;
- Europe PMC (`www.ebi.ac.uk`), OpenAlex (`api.openalex.org`) and arXiv
  (`export.arxiv.org`) — for the abstract itself.

Both answers are kept in memory for the session and forgotten when the app
closes.

## Automatic updates (desktop app)

The Windows, macOS and Linux desktop builds check GitHub Releases
(`github.com/emilmsh/pdf-scholar`) for new versions, at startup and every few
hours while the app is open. This is an ordinary HTTPS request to GitHub and
includes no personal data. **Update checks** in the settings menu limits it to
once a week or turns it off; with it off, the app asks GitHub only when you
choose **Check for updates**. Microsoft Store installs update
through the Store instead and perform no self-update checks.

The browser extension performs the same anonymous GitHub version check (at most
once per day) **only when it is sideloaded** ("Load unpacked"), to show a
"new version available" notice — store installs are updated by the store and
never check. The same setting limits or turns off this check.

## Browser extension permissions

- **Read and change data on websites / file URLs** (`<all_urls>`, `file:///*`):
  used solely to detect PDF navigations and open them in the PDF Scholar viewer
  instead of the browser's built-in one. Page content on non-PDF sites is never
  read, collected or altered.
- **declarativeNetRequest**: used to redirect PDF requests to the viewer. No
  browsing history is recorded or transmitted.
- The extension has no background data collection of any kind.

## Contact

Questions: open an issue at
[github.com/emilmsh/pdf-scholar](https://github.com/emilmsh/pdf-scholar/issues).
