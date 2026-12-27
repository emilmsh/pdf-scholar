# Your notes in Claude, Codex and other AI tools

PDF Scholar can let an AI tool on your computer search what you have noted
in your papers: your highlights (with the words they mark), comments, notes
and text boxes, and your conversations with PDF Scholar's assistant, along
with the passages each answer cited. Ask Claude Code "what did I note about
identification in the minimum-wage papers?" while you write, and it looks it
up across every paper you have read in PDF Scholar, without opening a PDF.

**Nothing has to be downloaded or installed.** MCP, the standard these tools
use to reach other programs, is built into them. What a tool needs is a line
in its own settings that names a program to start. Here the program is part
of the PDF Scholar desktop app (Windows, macOS and Linux), and PDF Scholar
writes that line for you when you turn a tool on.

- [Turning a tool on: Claude and Codex](#turning-a-tool-on)
- [Other tools that support MCP](#other-tools)
- [A tool that cannot connect: copy and paste](#a-tool-that-cannot-connect)
- [Turning it off, and keeping things out](#turning-it-off-and-keeping-things-out)
- [Reading together: the tool shows you where a paper says it](#reading-together)
- [What a tool can read](#what-a-tool-can-read) · [Troubleshooting](#troubleshooting)

## Turning a tool on

1. In PDF Scholar, open the settings menu (the gear at the top right) and
   choose **AI tools (Claude, Codex …)**.
2. Turn on the switch for the tool:
   - **Claude** covers Claude Code and Claude Desktop together. Claude Code is
     told through its own `claude mcp add` command, at user scope, so the
     server is there in every project. Claude Desktop's
     `claude_desktop_config.json` gets the entry.
   - **Codex** covers the Codex CLI and Codex in the ChatGPT desktop app,
     which both read `~/.codex/config.toml`. In the ChatGPT app, switch to
     Codex: an ordinary ChatGPT chat runs in OpenAI's cloud and cannot start
     a program on your computer, so it never sees PDF Scholar (checked
     2026-10-29).
3. Start a new session in the tool. Claude Desktop needs a restart.

PDF Scholar changes nothing in a tool's configuration except its own
`pdf-scholar` entry, and refuses to touch a configuration file it cannot
read. Then ask the tool something that needs your notes. Mentioning
"PDF Scholar" or "my notes" helps it pick the right tool. In Claude Code,
`/mcp` (or `claude mcp list` in a terminal) shows `pdf-scholar` as connected.

All switches are off until you turn one on. When a switch goes on, PDF
Scholar also reads, in the background, the annotations of the papers in your
recent list that it has not read since they last changed. That way, papers
you marked up before the tools existed come in too, without being opened
again.

## Turning it off, and keeping things out

Everything is in the same dialog.

- **A tool:** turn its switch off. That removes PDF Scholar from the tool's
  configuration, and the server refuses that tool from the same moment, even
  if the entry is still somewhere. Each entry PDF Scholar writes names the
  tool it is for (`--client claude`), so one switch never lets another tool in.
- **One document:** each document with notes or conversations has its own
  switch under **What the tools may read**. In the sidebar's **Annotations**
  tab, **Change** next to "Shared with AI tools" opens the dialog on that
  document.
- **A whole folder:** **Keep a folder out …** under **Folders kept out**.
  Everything in it is covered, including files added later. Each folder is
  listed with a × to let it back in.

A document kept out gives a tool neither its notes nor its conversations.
Another conversation that drew on it shows it only as "a conversation",
without its name.

If PDF Scholar cannot find the `claude` command (it looks in `~/.local/bin`
and on the PATH), the Claude row offers **Copy command** instead. Run that
line in a terminal.

## Other tools

Any tool that runs local (stdio) MCP servers can use it. Turn on **Other
tools**, then click **Copy setup**. It puts the server on your clipboard in the
common `mcpServers` form, with the real paths of your installation filled in:

```json
{
  "mcpServers": {
    "pdf-scholar": {
      "command": "C:\\Users\\you\\AppData\\Local\\Programs\\PDF Scholar\\PDF Scholar.exe",
      "args": ["C:\\Users\\you\\AppData\\Roaming\\PDF Scholar\\mcp\\pdf-scholar-mcp.cjs", "--client", "other"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

The server is PDF Scholar's own executable running a small script in Node
mode (`ELECTRON_RUN_AS_NODE=1`). It opens no window and no network port, and
it does not need PDF Scholar to be open. A tool set up by hand is removed from
its own configuration by hand, but turning **Other tools** off shuts it out at
once.

Where the entry goes, and in what shape, is up to each tool. Look in its own
documentation for how it adds an MCP server. Many take the `mcpServers` block
above as it is; a tool with a form of its own needs the same three things:
the command, the arguments and the environment variable.

The paths in the entry, for reference:

| Installation | Executable | Script |
| --- | --- | --- |
| Windows installer | `%LOCALAPPDATA%\Programs\PDF Scholar\PDF Scholar.exe` | `%APPDATA%\PDF Scholar\mcp\pdf-scholar-mcp.cjs` |
| Windows portable zip | `PDF Scholar.exe` in the unpacked folder | `data\mcp\pdf-scholar-mcp.cjs` in the same folder |
| macOS | `/Applications/PDF Scholar.app/Contents/MacOS/PDF Scholar` | `~/Library/Application Support/PDF Scholar/mcp/pdf-scholar-mcp.cjs` |
| Linux, AppImage | the `.AppImage` file itself | `~/.config/PDF Scholar/mcp/pdf-scholar-mcp.cjs` |
| Linux, .deb | `/opt/PDF Scholar/pdf-scholar` | `~/.config/PDF Scholar/mcp/pdf-scholar-mcp.cjs` |

## A tool that cannot connect

A chat in the browser cannot start a program on your computer, and neither
can a tool that does not support MCP. Use **Copy for AI** instead. It is in
the **Annotations** tab of the sidebar, under the export buttons. It copies
the open document's highlights, comments and AI conversations as text, ready
to paste into any chat. This also works in the browser extension.

## Reading together

An AI tool that tells you "the paper says so" should be able to show you
where. With **Read together** turned on, it can: ask Claude Code about a PDF
in your project, and PDF Scholar comes up on the page with the quoted words
highlighted, while you keep typing where you were.

1. In the same **AI tools** dialog, turn on the tool you use, then **Let the
   tools point and read in PDF Scholar** under **Read together**. It is off
   until you do.
2. Ask the tool about a PDF on your computer. "Show me where it says that"
   or "check that against the paper" helps it reach for PDF Scholar.

What it adds, on top of the notes:

| Tool | What it does |
| --- | --- |
| `show_passage` | PDF Scholar opens the PDF, goes to the page and marks the quoted words. They stay marked until you click in the document. The tool is told whether the words really are in the document, so a quote that is not there comes back as unverified |
| `read_document` | The document's text as PDF Scholar reads it, page by page. A quote taken from here is one `show_passage` finds |
| `get_reading_context` | Which document you have in front of you, the page you are on, and the text you have selected. Say "look at what I have selected" |

- **Every reference is numbered and kept.** The tool writes the reference's
  number after its claim, like `[3]`, and the same number is on the card in
  PDF Scholar. The assistant panel's history has one row, **References from AI
  tools**, which opens one list of everything the tools have pointed at. It
  opens on the document you are in, newest first. Each reference is the
  claim, the quoted words and the page as a chip: press it to go to the
  passage again, in whatever order you like. **Show** this document, all
  documents or only what was not found; **Group** by session or by document;
  **Sort** by newest or by page. Grouped by session, each card carries the
  number the tool wrote, and a session can be deleted from its heading.
  A single reference goes with the ✕ on its card, and a document's from its
  heading when grouped by document; the numbers of the ones that stay are
  theirs, and a removed one's is not given to another passage.
  Showing the same passage again keeps its number. A reference into another
  document opens it there. References whose words were not found are marked.
- **What was read is listed too**: "Read the text on pp. 1–15", "Read your
  selection". You see what left, not only what you were shown.
- **The window comes up without taking the keyboard.** PDF Scholar appears
  over the app you are in; your next keystroke still lands where you were
  typing. (Measured on Windows. On macOS and Linux the system decides.)
- **PDF Scholar is started if it is not running.**
- **This shares more than the notes do, which is why it has its own switch.**
  The document's own text, the full path of the document you have open, and
  the text you have selected go to the AI provider your tool uses. A
  password-protected document, and a document or folder you keep out, are
  neither shown, read nor named.
- A PDF that is not open in PDF Scholar is read without being opened. A
  scanned one has no text until PDF Scholar has recognised it, which it does
  when you open it, never on a tool's word. The same goes for a single scanned
  page in a PDF that otherwise has text: the tool is told that the quote could
  not be checked, not that the words are missing.

### Links in Claude Code: Show your work

[Show your work](https://github.com/emilmsh/show-your-work) is a separate
plugin for Claude Code. With it, every source Claude cites becomes a link in
its answer, reading as the place: `p. 7` (`s. 7` on a Norwegian machine).
Press it and PDF Scholar shows that passage. The same goes for Word, Excel and
PowerPoint files, text and code files and web pages, each opened in its own
program at the cited words, and a pane lists every source of the session.
Windows only for now.

In a Claude Code terminal session:

```
/plugin install show-your-work --marketplace emilmsh/show-your-work
```

In the desktop app: **+** next to the prompt box, then **Plugins**, **Add
marketplace** with `emilmsh/show-your-work`, then **Add plugin**. It is
optional: without it Claude still writes the numbers, and you find the card in
PDF Scholar's list yourself. For PDFs it runs PDF Scholar's own server, so the
switches above decide what is shared there too, and its numbers are the ones on
the cards in PDF Scholar's list. Codex has no such plugin; the numbers and the
list work there all the same.

It replaces `pdf-scholar-buttons`, the plugin that shipped in this
repository with 0.87.0 and drew a button per reference under the answer.

### For a program that keeps its own list of sources

A program other than the AI tool itself can speak to the server too: a plugin
that lists sources from several programs, say, with a Word file as `[1]` and a
PDF as `[7]`. Two things let its list and PDF Scholar's read the same:

- **`number` on `show_passage`**: the number the program has given the
  citation. The card in PDF Scholar gets that number, unless another reference
  in the session already has it. The answer always opens with the number the
  card got. An AI tool calling the server directly leaves it out.
- **`--session <id>` when starting the server**: a program that starts the
  script once per call would otherwise make a new list in PDF Scholar for
  every call. With the same id, 8 to 64 lowercase hex characters, its calls
  are one session there.

Nothing else changes: the same switches decide, and the program is answered
as the tool its `--client` names.

## What a tool can read

The server is read-only and offers four tools:

| Tool | What it answers |
| --- | --- |
| `search_notes` | Every highlight, comment, note and AI conversation containing all the words searched for, across all papers, grouped by paper with page numbers |
| `list_documents` | The papers you have annotated or discussed, newest first, with title, DOI, counts and a short id |
| `get_document_notes` | Everything about one paper, by its id or words from its name: its annotations by page and its conversations in full |
| `get_conversation` | One conversation, by the id the other tools give |

- **Never the PDFs themselves**, unless you turn on
  [Read together](#reading-together). What a tool gets is what you marked,
  wrote and asked, plus the passages the answers cited.
- **Never images.** Pictures attached to a conversation are mentioned, not sent.
- **Never where a file lives**, with the same exception. A document is named
  by its file name and a short id. No path and no folder name is sent, since a folder can be named after a
  client. A mark's author is not sent either.
- **Nothing about a password-protected document or one you kept out**: neither
  notes nor conversations.
- **A tool whose switch is off** has every request refused, at once. The
  switches are separate from **AI access** in the assistant's settings, which
  governs PDF Scholar's own assistant.
- What a tool reads goes to **the AI provider that tool uses**, under that
  tool's terms. That is what turning it on means. See [PRIVACY.md](PRIVACY.md).

A document's notes are recorded when you open it in PDF Scholar and whenever
its annotations change. Papers in your recent list are also read in the
background while a tool is on, as described above. Older papers outside the
recent list come in the first time you open them again.

## Troubleshooting

- **The tool says the server failed to start.** Turn its switch off and on
  again in PDF Scholar. That puts the script back in place. For a tool set up
  by hand, check that both paths in the entry exist.
- **"Read together is off".** Turn on **Let the tools point and read in PDF
  Scholar** in the same dialog. The notes tools work without it.
- **"PDF Scholar is not sharing with this tool".** Turn on its switch under
  **AI tools** in PDF Scholar's settings menu. A hand-made entry without
  `--client` answers to **Other tools**.
- **Claude Desktop shows no PDF Scholar tools.** Restart Claude Desktop after
  turning Claude on.
- **Check from Claude Code:** `claude mcp list` should list `pdf-scholar` as
  connected.
- **Microsoft Store version.** A Store app cannot be started by another program,
  so the Store version cannot be connected. The installer from the
  [latest release](https://github.com/emilmsh/pdf-scholar/releases/latest) can.
  The two keep their settings and conversations separately.
- **Browser extension.** A browser extension cannot run a program on your
  computer, so it has no server. **Copy for AI** works there.
