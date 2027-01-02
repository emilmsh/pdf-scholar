# User guide

Rest the pointer on a button to see its name and shortcut. The settings menu is the gear at the right end of the toolbar, when a document is open.

## Open and organise {#library}

### Open a PDF {#open}
Drop the file anywhere in the window, or press {key:file.open}.

The library lists what you have read lately. A document opens on the page where you stopped.

### Find a document again {#find}
Type in {ui:lib.search} at the top of the library. It looks at file names, paths and the names of your folders.

### Keep documents in folders {#folders}
Choose {ui:folders.new} in the library, then drag a document onto the folder or use the folder button on it. The folders exist only in PDF Scholar; the files stay where they are.

Pin a document with the pin on it, and it stays at the top.

### Work with many tabs {#tabs desktop}
- Right-click a tab to pin it, duplicate it or put it in a group. Click a group's name to fold it away.
- {key:tab.search} searches the open tabs, and {key:tab.reopen} brings back the one you closed.
- Drag a tab out to use it as a file, in an e-mail for example. Hold {mod} while you drag to move it to another window instead.
- {ui:settings.restoreSession} in the settings menu brings your tabs back the next time you start.

### Open attached files {#attachments}
If a PDF carries other files, the toolbar says how many. Click there to see them. Files that could run as programs can be saved, but not opened from here.

## Move around {#navigate}

### Go to a page {#page}
Click the page number in the toolbar, or press {key:nav.gotoPage}, and type the number.

{key:nav.back} takes you back to where you were before you followed a link, and {key:nav.forward} forward again.

### See the contents and the pages {#panel}
{key:panel.toc} opens the side panel, with the table of contents, small pages, bookmarks and your annotations. In {ui:side.contents} the section you are reading is marked. {ui:side.expandAll} at the top shows every subheading, and {ui:side.collapseAll} hides them again.

{key:view.pageOverview}, or {ui:overview.title} at the top of {ui:side.pages}, shows every page across the whole window. Drag the slider to make them larger or smaller, and click a page to go there.

### Bookmark a page {#bookmark}
Press {key:doc.bookmark}. Bookmarks can be renamed and nested in the {ui:side.bookmarks} tab. They are kept in PDF Scholar, not in the file.

### Zoom {#zoom}
Hold {mod} and turn the wheel, or pinch. {key:zoom.fitToggle} switches between fitting the width and the whole page.

### Change how pages are laid out {#layout}
Open the menu beside the zoom percentage. There you find {ui:tb.spread}, {ui:tb.paged} and rotation. {key:view.present} shows the document as a presentation.

### Drag the page with the mouse {#hand}
Choose the hand in the toolbar. Its menu has {ui:tb.spaceHand}, which gives you the hand for as long as you hold the space bar.

## Make it comfortable to read {#comfort}

### Change light, dark and colours {#themes}
{key:view.cycleTheme} switches between light and dark. The menu for reading mode in the toolbar has the themes, a colour of your own and {ui:tb.themeAuto}, which follows the system.

In the dark, {ui:tb.whitePage} leaves the page as printed, and {ui:tb.keepImageColors} leaves the pictures alone.

### Hide the toolbar {#toolbar}
Press {key:view.togglePin}. The toolbar comes back when you move the pointer to the top of the page, and goes away again when you leave it. Press the key once more to keep it.

### Copy a figure as an image {#copy-image}
Right-click the page and choose {ui:menu.grabImage}. Click a picture to take all of it, or drag a box around any part of the page.

## See two places at once {#split}

### Split the view {#split-open}
Press {key:view.split}. Each column has its own page, zoom and rotation. {key:view.swapPanes} swaps the sides.

{mod}+click on a link in the document opens it in the other column.

### Close a column {#split-close desktop}
{key:tab.close} closes the column you are in, and the tab stays. Press it again to close the tab.

### Read two documents side by side {#split-two desktop}
Open the menu beside the zoom percentage and pick the other document under {ui:tabs.openInSplit}, or choose {ui:tb.splitOtherFile}

Annotations go into the document you make them in.

### Scroll both columns together {#split-lock}
Click the lock in the toolbar while the view is split. The columns then keep the distance they have.

### Look at a reference without leaving the page {#previews}
Rest the pointer on a citation or on a link to a figure, table or equation. What it points to opens beside the text. Click the link to go there.

For a citation, {ui:linkPreview.abstract} fetches the paper's abstract from open databases. Not every paper has one there.

## Highlight and comment {#annotate}

### Highlight text {#highlight}
Select the text and pick a colour in the menu that opens. The same menu underlines, strikes through and comments.

To highlight several places in a row, choose {ui:tb.markup} in the toolbar first. {kbd:Esc} puts it away.

### Write a comment {#comment}
Select text and choose {ui:menu.comment}, or right-click an empty spot and choose {ui:menu.newNoteHere}.

{key:view.marginNotes} shows all comments in the margin, beside the text they belong to.

You can write formulas in LaTeX between dollar signs: $\beta$ is shown as β in the margin and in the {ui:side.annots} tab. The file keeps the text as you typed it, and that is what other readers show.

### Write on the page {#text}
Choose the text tool, click where the text should go and type. Click the text later to change it, move it or resize it.

### Draw {#draw}
The toolbar has a pen, a highlighter pen and shapes. Click the pen or the highlighter again for colour and width. Hold still at the end of a stroke to make it straight.

### Sign {#sign}
Choose the signature tool, draw your signature or upload a picture of it, and click where it should stand. This puts a picture of your signature on the page. It is not a digital signature.

### Change or remove an annotation {#change}
Click it. You can change the colour, edit the comment, drag the ends of a highlight or delete it. {key:edit.undo} undoes.

### Find your annotations again {#list}
Open the side panel and choose {ui:side.annots}. Search there, or filter by colour, type and person.

## Save and share {#save}

### Save {#save-file}
Press {key:file.save}. Annotations are written into the PDF in the standard way, so other readers show them. Until you save, the file is unchanged.

To leave the original as it is, choose {ui:tb.saveAs} in the menu beside the save button. In the browser it is called {ui:tb.saveCopy}

### Print {#print}
Press {key:file.print}.

### Export your annotations {#export}
In the {ui:side.annots} tab you can export to Markdown, HTML or Word. {ui:side.exportMarginBtn} makes a copy of the document with the comments printed in a wider margin.

### Set the name on your annotations {#name}
Fill in {ui:settings.annotAuthor} in the settings menu. Other people see it when they open the file.

## Search and scanned pages {#search}

### Search for words {#search-words}
Press {key:search.open}. The search goes to the match nearest to where you are reading, up or down. {key:search.next} goes to the next match and {key:search.prev} to the previous. The bar can also show a list of every match.

### Search for a topic {#search-topic}
Switch the search bar to {ui:search.modeAi} and describe what you are looking for. You get the passages that discuss it. This uses the assistant's provider and may cost money.

### Search a scanned document {#scans}
Text on scanned pages is read on your own computer as you go. Then you can search it, select it and highlight it. The reading makes mistakes now and then, and the file is not changed.

If you have turned off {ui:settings.ocrAuto} in the settings menu, choose {ui:ocr.enable} for the documents where you want it.

## The assistant {#assistant}

### Set it up {#ai-setup}
The assistant is optional and needs an AI provider. Open the settings menu and choose {ui:ai.keysTitle}. You can use an API key, a ChatGPT plan or a model running on your own computer.

With an API key you pay the provider for what you use. Set a spending limit with them.

### Ask about the document {#ask}
Press {key:panel.ai} and type your question. The answer shows where in the document each claim comes from; click a page number to go there and check it.

{ui:ai.summaryBtn} goes through question, method, data and findings.

### Ask about a passage {#ask-passage}
Select the text and choose {ui:menu.aiExplain}, {ui:menu.aiSimplify} or {ui:menu.aiAsk}

Under the answer, {ui:ai.saveAsComment} keeps it beside the text.

### Ask about a figure {#ask-figure}
Right-click the page, choose {ui:menu.snip} and drag a box around the figure. The model you use must be able to read images.

### Go back to an earlier conversation {#conversations}
Conversations are kept with the document. You find them all under {ui:lib.tab} in the library.

### Decide what is sent {#ai-access}
A question normally sends the text of the whole document to the provider you chose. Under {ui:ai.accessTitle}, in the same settings as the keys, {ui:ai.accessConfirm} asks you first, and {ui:ai.accessOff} stops everything.

## References and other programs {#references}

### Use it with Zotero {#zotero}
In Zotero's settings, choose PDF Scholar under General → “Open PDFs using”.

The menu beside the save button can then copy a citation, a reference or BibTeX for the paper. For that, turn on “Allow other applications on this computer to communicate with Zotero” under Advanced in Zotero.

### Get the reference for a paper outside Zotero {#doi}
If the paper has a DOI, choose {ui:doi.fetch} in the menu beside the save button.

### Let Claude or Codex read your notes {#ai-tools desktop}
Choose {ui:mcp.menu} in the settings menu and turn on the tool you use. It can then search your annotations and conversations. {ui:mcp.live} also lets it read a document and show you a passage in it. Everything is off until you turn it on. The Microsoft Store edition cannot do this.

## Pen and touch {#touch}

### Write with a pen {#pen}
Once you have used a pen, the pen draws and a finger scrolls. You can change that under {ui:tb.finger} in the pen's menu. The eraser end of the pen erases. With {ui:tb.markup} chosen, the pen marks the text you drag it over.

### Use it without a mouse {#touch-menu}
Press and hold for the menus a right-click opens, and to preview a link.

## Make it yours {#settings}

### Find a command or setting {#palette}
Press {key:app.palette}, or choose {ui:palette.open} at the top of the settings menu. In a browser the shortcut may be taken by printing; use the menu there. Type a few letters of what you want to do and press Enter. The list holds only what can be done right now, with what you used last on top. The right arrow opens a row with several choices, and the left arrow goes back.

The crosshair on the row, {ui:palette.locate}, opens the menu the command or setting is in and marks it, without changing anything. Ctrl+Enter (⌘↩ on a Mac) does the same. It is also a way to find what lies beside it.

### Change the shortcuts {#shortcuts}
Choose {ui:keys.open} in the settings menu. Every command is listed there. Click a key to change it.

### Change the language {#language}
You find {ui:tb.language} in the settings menu. It also decides the language of exports and of the assistant's ready-made questions.

### Decide when the menu opens on selected text {#selection-menu}
Turn off {ui:settings.selectionMenuAuto} in the settings menu, and it opens only when you right-click the text. {ui:settings.selectionMenuCompact} makes it smaller.

### Decide when the app looks for updates {#updates desktop}
{ui:settings.updateChecks} in the settings menu decides how often the app looks for a new version by itself. Closing the notice about a version means you are not told about that one again. {ui:update.check} always looks right away. The Microsoft Store edition is updated by the Store.

## When something is wrong {#help}

### A local PDF does not open in the browser {#file-access extension}
The browser must allow it. Open the details page for PDF Scholar among your extensions and turn on “Allow access to file URLs”.

### The browser should handle PDFs from the web itself {#takeover extension}
Turn off {ui:tb.webTakeover} in the settings menu.

### The drawing tools do not work {#rotated}
They are off while the page is turned. Turn it back first.

Some forms, called XFA forms, can only be read here.

### The file changed while it was open {#changed desktop}
Without unsaved changes, the new version is loaded by itself. Otherwise you choose between {ui:app.reloadFromDisk} and {ui:app.keepMine}.

### Report a problem {#report}
Choose {ui:app.feedback} at the bottom of the settings menu. It opens a page on GitHub, where you need an account.
