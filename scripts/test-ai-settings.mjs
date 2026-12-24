// Proof, in the REAL desktop app, that the AI key/provider settings flow
// works end to end — the part test:ai-chat cannot see because it lives in the
// UI: the keyless first-run lands in settings, the compat (OpenAI-compatible)
// group renders with its preset menu, saving a local endpoint auto-switches
// the provider, the header chip names the model, the composer follows the
// capability profile (no web-search globe for compat; snip/attach stay
// enabled while vision is unknown), and the model menu keeps the configured
// id pickable with the server offline and hides the reasoning selector for a
// non-reasoning id. Then KI-tilgang, the dead-man switch: 'off' must gate the
// transport itself (a direct window.api.aiChat answers ai-disabled) and swap
// the composer for the off notice, and 'confirm' must stage a send behind
// the strip that names the receiving model.
//
// Last, the ACCOUNT QUOTA loop, which only exists as UI: a local server
// refuses the first request the way OpenAI refuses one bigger than the whole
// minute's token budget, and the panel must name it as a quota (not a context
// overflow), say that waiting cannot fix it, keep the provider's counts
// readable, name the ceiling it published — and cut the NEXT request's
// attachment to fit that ceiling.
//
// Run: npm run build && npm run test:ai-settings
// Desktop-session test (CDP against the built app) — same harness as
// test:windows / shoot-screenshots; throwaway profile, never touches real state.
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cdp, openSocket, waitForPageTargets, launchApp, evaluate } from './lib/cdp.mjs'

/** A local OpenAI-compatible endpoint with an ACCOUNT QUOTA: the first request
 *  is refused the way OpenAI refuses one bigger than the minute's whole token
 *  budget (429, the counts in prose, the ceiling in the rate-limit header),
 *  and later ones answer normally. Deliberately NOT a scripts/lib scenario —
 *  it is stateful, and the shared fake provider's table is consumed by
 *  test:live and test:streams, which expect one answer per model id. */
async function startQuotaServer() {
  const prompts = []
  const systems = []
  let calls = 0
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    if (!(req.url ?? '').includes('/chat/completions')) {
      // The model-list refresh, and anything else the client probes for
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'self/quota' }] }))
      return
    }
    // What the document block actually cost us this time
    const body = (() => {
      try {
        return JSON.parse(raw)
      } catch {
        return {}
      }
    })()
    systems.push(body.messages?.[0]?.role === 'system' ? body.messages[0].content : null)
    prompts.push(
      (body.messages ?? []).reduce(
        (n, m) => n + (typeof m.content === 'string' ? m.content.length : 0),
        0
      )
    )
    if (++calls === 1) {
      res.writeHead(429, {
        'content-type': 'text/plain',
        'x-ratelimit-limit-tokens': '1200'
      })
      res.end(
        'Request too large for self/quota in organization org-x on tokens per min (TPM): Limit 1200, Requested 9000.'
      )
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Svar fra kvoteserveren.' } }] })}\n\n`)
    res.write('data: [DONE]\n\n')
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    promptLengths: () => prompts,
    systems: () => systems,
    close: () => new Promise((r) => server.close(r))
  }
}

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const PDF = join(ROOT, 'src', 'renderer', 'public', 'sample.pdf')
const PORT = 9345

let failures = 0
const ok = (cond, msg) => {
  console.log(`  ${cond ? '✓' : '✗'} ${msg}`)
  if (!cond) failures++
}

const app = launchApp({ root: ROOT, mainJs: join(ROOT, 'out', 'main', 'index.js'), args: [PDF], port: PORT })
try {
  const targets = await waitForPageTargets(PORT, 1)
  const send = cdp(await openSocket(targets[0].webSocketDebuggerUrl))
  await send('Runtime.enable')

  // Tooltips are matched in both languages (auto language follows the OS)
  const PRELUDE = `
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const byTitle = (prefix) => [...document.querySelectorAll('button')].find((b) => b.title.startsWith(prefix))
    const setVal = (el, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    // The compat group is the field-group holding the base-URL input
    // By the Ollama row in its service menu: the URL field's placeholder is an
    // example endpoint and changed once already (v0.61.0 — this locator went
    // red with it, unnoticed until 2026-10-13)
    // A provider is a row that folds out (2026-11-27): its fields exist only
    // while it is open, so reaching them starts with opening the row
    const openRow = async (id) => {
      const row = document.querySelector('.ai-provider[data-provider="' + id + '"]')
      const head = row?.querySelector('.ai-provider-head')
      if (head && head.getAttribute('aria-expanded') !== 'true') {
        head.click()
        await sleep(100)
      }
      return row
    }
    const compatGroup = async () => {
      const row = await openRow('compat')
      return row?.querySelector('select option[value="http://localhost:11434/v1"]') ? row : undefined
    }
  `

  // Keyless factory profile: opening the assistant lands in the settings
  await evaluate(send, `
    for (let i = 0; i < 100 && !(byTitle('Assistent') || byTitle('Assistant')); i++) await sleep(200)
    ;(byTitle('Assistent') ?? byTitle('Assistant')).click()
    for (let i = 0; i < 50 && !document.querySelector('.ai-settings'); i++) await sleep(200)
  `, PRELUDE)

  const settings = await evaluate(send, `
    // Before anything is opened: what the folded list shows. The local
    // endpoint's row is left out of the count — it opens by itself on a
    // machine where Ollama answers.
    const rows = [...document.querySelectorAll('.ai-provider:not([data-provider="compat"])')]
    const folded = {
      rows: rows.length,
      open: rows.filter((r) => r.querySelector('.ai-provider-head')?.getAttribute('aria-expanded') === 'true').length,
      fields: rows.reduce((n, r) => n + r.querySelectorAll('input, select').length, 0),
      kinds: [...document.querySelectorAll('.ai-provider-kind')].map((k) =>
        [...k.querySelectorAll('.ai-provider-name')].map((n) => n.textContent).join(',')
      ),
      kindHeads: document.querySelectorAll('.ai-provider-kind-head').length
    }
    const openai = await openRow('openai')
    folded.opened = openai.querySelectorAll('input[type="password"]').length
    openai.querySelector('.ai-provider-head').click()
    await sleep(100)
    folded.closedAgain = openai.querySelectorAll('input').length
    const g = await compatGroup()
    const groupNames = [...document.querySelectorAll('.ai-field-group > .ai-field > span, .ai-provider-name')]
      .map((s) => s.textContent)
    await openRow('chatgpt')
    return {
      folded,
      settingsShown: !!document.querySelector('.ai-settings'),
      groups: document.querySelectorAll('.ai-field-group').length,
      groupNames,
      // The AI tools on this machine have their own dialog (AiToolsDialog.tsx)
      // since 2026-10-29 — nothing of them here among the keys
      mcpHere: !!document.querySelector('.ai-settings .ai-mcp, .ai-settings .ai-tools-row'),
      hasCompatGroup: !!g,
      presets: g ? [...g.querySelectorAll('select option')].map((o) => o.textContent) : [],
      keyPlaceholder: g?.querySelector('input[type="password"]')?.placeholder ?? '',
      chatgpt: (() => {
        const row = document.querySelector('.ai-provider[data-provider="chatgpt"]')
        return {
          button: row?.querySelector('.ai-provider-body button')?.textContent ?? '',
          hasKeyField: !!row?.querySelector('input'),
          hint: row?.querySelector('p.ai-field-hint')?.textContent ?? '',
          access: document.querySelector('.ai-settings > .ai-field-group .ai-field-hint')?.textContent ?? ''
        }
      })()
    }
  `, PRELUDE)
  ok(settings.settingsShown, 'keyless start lands in the AI settings')
  // KI-tilgang (the access switch) sits first, then the ten providers, each a
  // folded row under a heading for what it needs: a key, a sign-in, or an
  // address and a model name on top (Emil, 2026-11-27 — with every field
  // stacked it was not clear which field belonged to which provider)
  ok(settings.groups === 11, `access group + ten provider groups render (got ${settings.groups})`)
  const folded = settings.folded
  ok(folded.rows === 9 && folded.open === 0 && folded.fields === 0, `the providers start folded, no field showing (${folded.open} open, ${folded.fields} fields)`)
  ok(folded.kindHeads === 3, `three headings divide them (got ${folded.kindHeads})`)
  ok(
    /^OpenAI,/.test(folded.kinds[0] ?? '') && /Groq$/.test(folded.kinds[0] ?? '') &&
      /^ChatGPT[^,]*$/.test(folded.kinds[1] ?? '') &&
      /^Azure OpenAI,/.test(folded.kinds[2] ?? ''),
    `by key, by subscription, by own setup (got ${folded.kinds.join(' | ')})`
  )
  ok(folded.opened === 1, `a row opens to its key field (got ${folded.opened})`)
  ok(folded.closedAgain === 0, 'and folds away again')
  ok(!settings.mcpHere, '«AI tools on this computer» is not among the keys and providers (its own dialog)')
  ok(
    /KI-tilgang|AI access/.test(settings.groupNames[0] ?? '') &&
      settings.groupNames[1] === 'OpenAI' &&
      /Claude/.test(settings.groupNames[2] ?? '') &&
      /Gemini/.test(settings.groupNames[3] ?? ''),
    `ranked order: access, OpenAI, Claude, Gemini (got ${settings.groupNames.slice(0, 4).join(' | ')})`
  )
  // Signed out on the desktop: a sign-in BUTTON where the others have a key
  // field, and what it costs and the privacy notice under it
  const chatgpt = settings.chatgpt
  ok(chatgpt.button && /Fortsett med ChatGPT|Continue with ChatGPT/.test(chatgpt.button), `ChatGPT row offers the sign-in (got ${chatgpt.button})`)
  ok(!chatgpt.hasKeyField, 'no key field for the ChatGPT row')
  ok(/hele dokumentteksten til leverandøren|whole document text .* to the provider/.test(chatgpt.access), `the tab opens with what leaves, whichever provider (got ${chatgpt.access})`)
  ok(/Personvern|Privacy/.test(chatgpt.hint), `the privacy notice is in the row, before anyone signs in (got ${chatgpt.hint})`)
  ok(
    ['OpenRouter', 'xAI (Grok)', 'Mistral', 'Groq'].every((n) => settings.groupNames.includes(n)),
    'the hosted services each have their own key row'
  )
  ok(settings.hasCompatGroup, 'compat group with the base-URL field renders')
  ok(
    ['Ollama', 'LM Studio'].every((s) => settings.presets.some((p) => p.includes(s))),
    'compat presets are the local servers'
  )
  ok(/valgfri|optional/i.test(settings.keyPlaceholder), 'key field says the key is optional')

  // Pick the Ollama preset, type a model id, save
  await evaluate(send, `
    const g = await compatGroup()
    const preset = g.querySelector('select')
    preset.value = 'http://localhost:11434/v1'
    preset.dispatchEvent(new Event('change', { bubbles: true }))
    await sleep(100)
    const inputs = [...g.querySelectorAll('.ai-field input:not([type="password"])')]
    setVal(inputs[1], 'llama3.1')   // [0] = base URL (prefilled), [1] = model id
    await sleep(100)
    document.querySelector('.ai-settings-actions .btn-primary').click()
    for (let i = 0; i < 60 && document.querySelector('.ai-settings'); i++) await sleep(200)
  `, PRELUDE)

  const after = await evaluate(send, `
    return {
      settingsGone: !document.querySelector('.ai-settings'),
      chip: document.querySelector('.ai-model-name')?.textContent ?? '',
      buttons: [...document.querySelectorAll('.ai-composer-controls button')]
        .map((b) => ({ title: b.title, cls: b.className, disabled: b.disabled }))
    }
  `, PRELUDE)
  ok(after.settingsGone, 'save closes the settings takeover')
  ok(after.chip === 'Llama3.1', `auto-switch to compat, chip shows the model (got "${after.chip}")`)
  ok(
    !after.buttons.some((b) => /[Nn]ettsøk|web search/i.test(b.title)),
    'no web-search globe for compat (capability profile)'
  )
  // The vision-gated snip beside the paperclip (ai-attach-clip, 2026-10-24: one
  // button for conversations, images and files; the image entry inside it is
  // the gated one — the paperclip itself attaches text whatever the model sees)
  const attach = after.buttons.filter((b) => b.cls.includes('ai-attach-add'))
  ok(
    attach.length === 2 && attach.some((b) => b.cls.includes('ai-attach-clip')) && attach.every((b) => !b.disabled),
    'paperclip + snip enabled (vision unknown → permissive)'
  )

  // ---------- A text-only model (Emil, 2026-12-22) ----------
  // gpt-oss takes text only: usable, marked in the menu, its image tools off —
  // the composer's snip AND «Forklar område» in the page's right-click menu,
  // which never asked before. The menu's mount refresh is how the panel learns
  // of the config written behind React's back (as for the typed id below).
  const setCompat = (id) => evaluate(send, `
    const c = await window.api.aiGetConfig()
    await window.api.aiSetConfig({ models: { ...c.models, compat: '${id}' } })
    document.querySelector('.ai-model').click()
    for (let i = 0; i < 30 && !document.querySelector('.ai-model-menu'); i++) await sleep(100)
    await sleep(800)
    const row = document.querySelector('.ai-model-menu [data-value="compat:${id}"]')
    const tag = row?.querySelector('.ai-menu-tag')?.textContent ?? ''
    document.querySelector('.ai-model').click()
    for (let i = 0; i < 30 && document.querySelector('.ai-model-menu'); i++) await sleep(100)
    const page = document.querySelector('.pdf-page')
    const r = page.getBoundingClientRect()
    page.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 8, clientY: Math.max(r.top, 120) + 8, button: 2 }))
    await sleep(500)
    const item = [...document.querySelectorAll('.menu-item')].find((b) => /Forklar område|Explain area/.test(b.textContent))
    const out = {
      row: !!row, tag,
      snipOff: [...document.querySelectorAll('.ai-attach-add')].filter((b) => !b.classList.contains('ai-attach-clip')).every((b) => b.disabled),
      clipOn: !document.querySelector('.ai-attach-clip')?.disabled,
      item: item ? { disabled: item.disabled, title: item.title } : null,
      send: document.querySelector('.ai-send')?.title ?? '',
      copy: [...document.querySelectorAll('.tb-btn')].some((b) => b.disabled && /Ingen samtale å kopiere|No conversation to copy/.test(b.title)),
      mute: [...document.querySelectorAll('.ai-composer-controls button:disabled')].filter((b) => !b.title).length
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await sleep(200)
    return out
  `, PRELUDE)
  const blind = await setCompat('gpt-oss:20b')
  ok(/Kun tekst|Text only/.test(blind.tag), `a text-only model is marked in the menu (got «${blind.tag}»)`)
  ok(blind.snipOff && blind.clipOn, 'its composer snip is off, the paperclip still attaches text')
  ok(
    blind.item?.disabled === true && /kan ikke lese bilder|cannot read images/.test(blind.item.title),
    `«Forklar område» is greyed and says why (got ${JSON.stringify(blind.item)})`
  )
  ok(
    /Skriv et spørsmål|Type a question/.test(blind.send) && blind.copy && blind.mute === 0,
    `every greyed button in the panel says why on hover (send: «${blind.send}», copy: ${blind.copy}, silent: ${blind.mute})`
  )
  const seeing = await setCompat('llama3.1')
  ok(seeing.row && seeing.tag === '' && !seeing.snipOff, 'back on a model not known to be blind: no mark, the snip on')
  ok(seeing.item?.disabled === false, `and «Forklar område» can run (got ${JSON.stringify(seeing.item)})`)

  // The model menu with the server OFFLINE: configured id stays pickable,
  // reasoning selector hidden for a non-reasoning id
  await evaluate(send, `
    document.querySelector('.ai-model').click()
    for (let i = 0; i < 30 && !document.querySelector('.ai-model-menu'); i++) await sleep(100)
    await sleep(600) // the TTL-gated refresh resolves (fails silently: no server)
  `, PRELUDE)
  // The list is rows, not a <select>: each carries data-value "<provider>:<id>"
  // and the picked one is aria-checked. The only <select> left in this menu is
  // the reasoning one, so counting them still answers whether it is showing.
  const menu = await evaluate(send, `
    const menu = document.querySelector('.ai-model-menu')
    const rows = [...(menu?.querySelectorAll('[data-menuitem]') ?? [])]
    return {
      open: !!menu,
      selected: rows.find((r) => r.getAttribute('aria-checked') === 'true')?.dataset.value ?? '',
      hasCompatOption: rows.some((r) => r.dataset.value === 'compat:llama3.1'),
      selects: menu?.querySelectorAll('select').length ?? 0
    }
  `, PRELUDE)
  ok(menu.open, 'model menu opens')
  ok(menu.selected === 'compat:llama3.1', `configured compat model is the picked row (got ${menu.selected})`)
  ok(menu.hasCompatOption, 'configured id stays pickable with the server offline')
  ok(menu.selects === 0, `reasoning selector hidden for a non-reasoning compat id (selects: ${menu.selects})`)

  // ---------- A typed model id (shared/typed-model.ts) ----------
  // With a key at a curated provider the search field is there even though the
  // combined list is short, and an id typed into it becomes a «Bruk «…»» row
  // at that provider — the escape hatch for a model the curation has not
  // caught up with. The key is a throwaway string: nothing is sent anywhere.
  // The key goes in behind React's back, so the menu is closed and reopened:
  // on mount it refreshes the config through onSaved, which is how the panel
  // learns of the key (the settings form does the same through its save).
  await evaluate(send, `
    await window.api.aiSetConfig({ keys: { openai: 'sk-test-typed-id' } })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    for (let i = 0; i < 30 && document.querySelector('.ai-model-menu'); i++) await sleep(100)
    document.querySelector('.ai-model').click()
    for (let i = 0; i < 30 && !document.querySelector('.ai-model-menu input'); i++) await sleep(100)
    await sleep(800) // the mount refresh lands the keyed config
  `, PRELUDE)
  const typed = await evaluate(send, `
    const input = document.querySelector('.ai-model-menu input')
    if (!input) return { field: false }
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    set.call(input, 'gpt-6-ui-test')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await sleep(200)
    const rows = [...document.querySelectorAll('.ai-model-menu [data-menuitem]')]
    const typedRows = rows.filter((r) => r.classList.contains('is-typed')).map((r) => ({
      value: r.dataset.value, label: r.querySelector('.ai-menu-label')?.textContent ?? '', detail: r.querySelector('.ai-menu-detail')?.textContent ?? '', title: r.title
    }))
    const phraseRows = (() => { set.call(input, 'gpt 6'); input.dispatchEvent(new Event('input', { bubbles: true })); return null })()
    await sleep(200)
    const phraseTyped = document.querySelectorAll('.ai-model-menu .is-typed').length
    set.call(input, 'gpt-6-ui-test'); input.dispatchEvent(new Event('input', { bubbles: true }))
    await sleep(200)
    return { field: true, typedRows, phraseTyped, placeholder: input.placeholder }
  `, PRELUDE)
  ok(typed.field, 'the search field shows once a curated provider is keyed')
  ok(/modell-id|model id/.test(typed.placeholder ?? ''), `the placeholder invites a typed id (got «${typed.placeholder}»)`)
  ok(
    typed.typedRows?.length === 1 && typed.typedRows[0].value === 'openai:gpt-6-ui-test',
    `exactly one typed row, at the keyed curated provider (got ${JSON.stringify(typed.typedRows)})`
  )
  ok(/gpt-6-ui-test/.test(typed.typedRows?.[0]?.label ?? ''), 'the row names the id as typed')
  ok(/OpenAI/.test(typed.typedRows?.[0]?.detail ?? '') && /ikke utprøvd|untested/.test(typed.typedRows?.[0]?.detail ?? ''), 'the row names the provider and says it is unverified')
  ok(typed.phraseTyped === 0, `a search phrase with a space offers no typed row (got ${typed.phraseTyped})`)
  const picked = await evaluate(send, `
    document.querySelector('.ai-model-menu .is-typed').click()
    for (let i = 0; i < 30 && !document.querySelector('.ai-model-menu [data-value="openai:gpt-6-ui-test"][aria-checked="true"]'); i++) await sleep(100)
    const menu = document.querySelector('.ai-model-menu')
    return {
      picked: menu?.querySelector('[data-value="openai:gpt-6-ui-test"]')?.getAttribute('aria-checked') === 'true',
      listedUnderOpenAI: !!menu?.querySelector('[data-value="openai:gpt-6-ui-test"]'),
      filterCleared: (menu?.querySelector('input')?.value ?? '') === '',
      chip: document.querySelector('.ai-model-name')?.textContent ?? ''
    }
  `, PRELUDE)
  ok(picked.picked && picked.listedUnderOpenAI, 'picking the row stores the id and keeps it listed under its provider')
  ok(picked.filterCleared, 'the pick clears the search')
  ok(/GPT-6 Ui Test/.test(picked.chip), `the header chip names the typed model (got «${picked.chip}»)`)
  const effortMenu = await evaluate(send, `
    const menu = document.querySelector('.ai-model-menu')
    const select = () => menu.querySelector('select')
    const pickModel = async (id) => {
      const row = menu.querySelector('[data-value="openai:' + id + '"]')
      row.click()
      for (let i = 0; i < 30 && row.getAttribute('aria-checked') !== 'true'; i++) await sleep(100)
    }
    await pickModel('gpt-6.3-astra')
    const levels = [...select().options].map((o) => o.value)
    select().value = 'max'
    select().dispatchEvent(new Event('change', { bubbles: true }))
    for (let i = 0; i < 30 && (await window.api.aiGetConfig()).thinking !== 'max'; i++) await sleep(100)
    await pickModel('gpt-6.2-sol')
    const kept = select().value
    // A typed id is listed only while it is the stored one: typed again
    const input = menu.querySelector('input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'gpt-6-ui-test')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    for (let i = 0; i < 30 && !menu.querySelector('.is-typed'); i++) await sleep(100)
    menu.querySelector('.is-typed').click()
    for (let i = 0; i < 30 && menu.querySelector('[data-value="openai:gpt-6-ui-test"]')?.getAttribute('aria-checked') !== 'true'; i++) await sleep(100)
    const limited = select().value === 'high' && !select().querySelector('option[value="xhigh"], option[value="max"]')
    await pickModel('gpt-6.3-astra')
    return { levels, kept, limited, restored: select().value }
  `, PRELUDE)
  ok(effortMenu.levels.join(',') === 'low,medium,high,xhigh,max', `Astra offers Low to Maximum, and no Off it cannot honour (got ${effortMenu.levels})`)
  ok(effortMenu.kept === 'max', 'GPT-6.2 Sol takes Maximum too, and shows it')
  ok(effortMenu.limited, 'a model with the four displays High and hides both extra options')
  ok(effortMenu.restored === 'max', 'switching back to Astra restores Maximum')

  // Back to the compat state the rest of the run expects — and the throwaway
  // key out of the profile
  await evaluate(send, `
    await window.api.aiSetConfig({ provider: 'compat', keys: { openai: '' } })
    await sleep(200)
  `, PRELUDE)

  // ---------- KI-tilgang (the dead-man switch) ----------
  // The settings select carries the mode; 'off' must gate the TRANSPORT (a
  // direct window.api.aiChat, no UI involved, answers ai-disabled) and swap the
  // composer for the off notice; 'confirm' must stage a send behind the strip.
  await evaluate(send, `
    document.querySelector('.ai-model-more').click()
    for (let i = 0; i < 50 && !document.querySelector('.ai-settings'); i++) await sleep(100)
  `, PRELUDE)
  const accessUi = await evaluate(send, `
    const group = [...document.querySelectorAll('.ai-settings .ai-field-group')]
      .find((g) => g.querySelector('select') && [...g.querySelectorAll('option')].some((o) => /Bekreft|Confirm/.test(o.textContent)))
    return {
      hasAccessSelect: !!group,
      options: group ? [...group.querySelectorAll('option')].map((o) => o.textContent) : [],
      hint: group?.querySelector('.ai-field-hint')?.textContent ?? ''
    }
  `, PRELUDE)
  ok(accessUi.hasAccessSelect, 'the KI-tilgang select renders in settings')
  ok(accessUi.options.length === 3, `three modes offered (got ${accessUi.options.length})`)
  ok(
    /hele dokumentteksten|whole document text/.test(accessUi.hint),
    'the hint discloses that the whole document text is sent'
  )

  // Switch OFF and save: the transport must refuse before any provider is named
  await evaluate(send, `
    const group = [...document.querySelectorAll('.ai-settings .ai-field-group')]
      .find((g) => g.querySelector('select') && [...g.querySelectorAll('option')].some((o) => /Bekreft|Confirm/.test(o.textContent)))
    const sel = group.querySelector('select')
    sel.value = 'off'
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    await sleep(100)
    document.querySelector('.ai-settings-actions .btn-primary').click()
    for (let i = 0; i < 60 && document.querySelector('.ai-settings'); i++) await sleep(200)
  `, PRELUDE)
  const off = await evaluate(send, `
    const gate = await window.api.aiChat({ requestId: 990001, system: 'x', messages: [{ role: 'user', text: 'ping' }], document: null })
    return {
      gateCode: gate.code ?? '',
      offNotice: !!document.querySelector('.ai-off-notice'),
      composerGone: !document.querySelector('.ai-composer'),
      suggestionsGone: !document.querySelector('.ai-suggestions')
    }
  `, PRELUDE)
  ok(off.gateCode === 'ai-disabled', `off gates the transport itself: aiChat answers ai-disabled (got "${off.gateCode}")`)
  ok(off.offNotice, 'the composer gives way to the off notice')
  ok(off.composerGone && off.suggestionsGone, 'composer and one-click suggestions are gone while off')

  // Switch to CONFIRM via the notice's own door, then a send must stage first
  await evaluate(send, `
    document.querySelector('.ai-off-notice button').click()
    for (let i = 0; i < 50 && !document.querySelector('.ai-settings'); i++) await sleep(100)
    const group = [...document.querySelectorAll('.ai-settings .ai-field-group')]
      .find((g) => g.querySelector('select') && [...g.querySelectorAll('option')].some((o) => /Bekreft|Confirm/.test(o.textContent)))
    const sel = group.querySelector('select')
    sel.value = 'confirm'
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    await sleep(100)
    document.querySelector('.ai-settings-actions .btn-primary').click()
    for (let i = 0; i < 60 && document.querySelector('.ai-settings'); i++) await sleep(200)
    const ta = document.querySelector('.ai-composer textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Stages, not sends')
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    await sleep(100)
    document.querySelector('.ai-composer .ai-send').click()
    await sleep(300)
  `, PRELUDE)
  const confirm = await evaluate(send, `
    return {
      strip: document.querySelector('.ai-confirm')?.textContent ?? '',
      taDisabled: document.querySelector('.ai-composer textarea')?.disabled ?? false,
      sentAlready: document.querySelectorAll('.ai-msg').length
    }
  `, PRELUDE)
  ok(/Llama3.1/.test(confirm.strip), `the strip names the receiving model (got "${confirm.strip.slice(0, 60)}")`)
  ok(confirm.taDisabled, 'the composer is held while the send is staged')
  ok(confirm.sentAlready === 0, 'nothing was sent before the strip was answered')
  // Confirming fires the real request (the offline compat server answers with
  // a named failure — which is the proof the transport was actually reached)
  const fired = await evaluate(send, `
    const go = [...document.querySelectorAll('.ai-confirm button')].find((b) => /^(Send)$/.test(b.textContent))
    go.click()
    for (let i = 0; i < 60 && !document.querySelector('.ai-msg.ai-assistant'); i++) await sleep(200)
    return { msgs: document.querySelectorAll('.ai-msg').length, stripGone: !document.querySelector('.ai-confirm') }
  `, PRELUDE)
  ok(fired.stripGone && fired.msgs >= 2, `confirming sends for real (got ${fired.msgs} messages)`)

  // «Bekreft før deling» asks ONCE per document and provider (ai-sharing.ts):
  // a follow-up to the same document with the same provider is not staged —
  // it goes straight out, strip and all skipped
  const again = await evaluate(send, `
    for (let i = 0; i < 60 && document.querySelector('.ai-composer textarea')?.disabled; i++) await sleep(200)
    const ta = document.querySelector('.ai-composer textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Follow-up, same document, same provider')
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    await sleep(100)
    const before = document.querySelectorAll('.ai-msg').length
    document.querySelector('.ai-composer .ai-send').click()
    await sleep(400)
    const strip = !!document.querySelector('.ai-confirm')
    for (let i = 0; i < 60 && document.querySelectorAll('.ai-msg').length <= before; i++) await sleep(200)
    return { strip, before, after: document.querySelectorAll('.ai-msg').length }
  `, PRELUDE)
  ok(!again.strip, 'a follow-up to the same document and provider is NOT staged again')
  ok(again.after > again.before, `…and it was sent (${again.before} -> ${again.after} messages)`)

  // ---------- the ACCOUNT's token ceiling, end to end ----------
  //
  // The failure this covers shipped for a while: a document well inside the
  // model's context window, refused because ONE request was bigger than the
  // whole per-minute quota behind the key. Waiting could never fix it, and the
  // excerpt machinery was budgeted against the context window, so it never
  // fired. Here, in the real app: the rejection is named as its own thing, the
  // provider's counts stay readable, the ceiling it published is remembered,
  // and the NEXT question attaches an excerpt cut to fit it.
  const quota = await startQuotaServer()
  try {
    await evaluate(send, `
      // Point compat at the quota server and ask again. Settings open the way
      // a reader opens them: the model chip, then its «Åpne KI-innstillinger».
      document.querySelector('.ai-model').click()
      for (let i = 0; i < 30 && !document.querySelector('.ai-model-menu'); i++) await sleep(100)
      document.querySelector('.ai-model-more').click()
      for (let i = 0; i < 50 && !document.querySelector('.ai-settings'); i++) await sleep(100)
      const g = await compatGroup()
      const inputs = [...g.querySelectorAll('.ai-field input:not([type="password"])')]
      setVal(inputs[0], ${JSON.stringify(quota.baseUrl)})
      setVal(inputs[1], 'self/quota')
      await sleep(100)
      document.querySelector('.ai-settings-actions .btn-primary').click()
      for (let i = 0; i < 60 && document.querySelector('.ai-settings'); i++) await sleep(200)
      // The chip renders the view main returned from the save, so waiting for
      // it to name the new model is waiting for the config to be LIVE — a send
      // fired before that races the save and goes to the old endpoint.
      for (let i = 0; i < 60 && !/Quota/i.test(document.querySelector('.ai-model-name')?.textContent ?? ''); i++)
        await sleep(100)
    `, PRELUDE)

    const refused = await evaluate(send, `
      const ta = document.querySelector('.ai-composer textarea')
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Hva er hovedpoenget?')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      await sleep(100)
      const before = document.querySelectorAll('.ai-msg').length
      document.querySelector('.ai-composer .ai-send').click()
      const lastErr = () => [...document.querySelectorAll('.ai-error')].at(-1)
      for (let i = 0; i < 100 && document.querySelectorAll('.ai-msg').length <= before; i++) await sleep(200)
      const err = lastErr()
      return {
        text: err?.textContent ?? '',
        detail: err?.querySelector('.ai-error-detail')?.textContent ?? '',
        note: err?.querySelector('.ai-error-note')?.textContent ?? '',
        grew: document.querySelectorAll('.ai-msg').length > before
      }
    `, PRELUDE)
    ok(
      /minuttkvoten|per-minute token quota/.test(refused.text),
      `the refusal is named as a quota, not a context overflow (got "${refused.text.slice(0, 70)}")`
    )
    ok(
      /vente hjelper ikke|Waiting does not help/.test(refused.text),
      'and it says outright that waiting cannot fix this one'
    )
    ok(
      /Requested 9000/.test(refused.detail),
      `the provider's own counts stay readable (got "${refused.detail.slice(0, 80)}")`
    )
    ok(
      /1[\s,. ]?200/.test(refused.note),
      `the ceiling the provider published is named back (got "${refused.note.slice(0, 80)}")`
    )

    // Same model, same document, asked again: the ceiling is known now, so the
    // attachment is an excerpt that fits it — the chip says so, and the server
    // sees a far shorter prompt than the refused one.
    const excerpted = await evaluate(send, `
      for (let i = 0; i < 60 && document.querySelector('.ai-composer textarea')?.disabled; i++) await sleep(200)
      const ta = document.querySelector('.ai-composer textarea')
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Hva er hovedpoenget?')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      await sleep(100)
      document.querySelector('.ai-composer .ai-send').click()
      for (let i = 0; i < 100 && !document.querySelector('.ai-excerpt-chip'); i++) await sleep(200)
      return {
        chip: document.querySelector('.ai-excerpt-chip')?.textContent ?? '',
        answered: [...document.querySelectorAll('.ai-msg.ai-assistant')].at(-1)?.textContent ?? ''
      }
    `, PRELUDE)
    ok(
      /Utdrag|Excerpt/.test(excerpted.chip),
      `the retry attaches an excerpt instead (got "${excerpted.chip}")`
    )
    ok(/Svar fra kvoteserveren/.test(excerpted.answered), 'and the retry is actually answered')
    const [first, second] = quota.promptLengths()
    ok(
      second < first,
      `the second request carried less document than the refused one (${first} -> ${second} chars)`
    )

    // ---------- «Under panseret»: what was sent, shown as it was sent ----------
    //
    // Opened from the AI settings by a REAL pointer (the row is one line under
    // the providers), the dialog lists every function with its instructions
    // and the fixed rules this provider path adds, and «Siste forespørsel»
    // shows the request the quota server just received — byte for byte.
    const shot = async (name) => {
      if (!process.env.SHOT_DIR) return
      const s = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(process.env.SHOT_DIR, name), Buffer.from(s.data, 'base64'))
    }
    const hoodLink = await evaluate(send, `
      // The panel is shut by now (the quota section ends with it folded
      // away); open it the way a reader does, from the toolbar
      const panelWidth = () => document.querySelector('.ai-panel')?.getBoundingClientRect().width ?? 0
      if (panelWidth() < 100) {
        ;(byTitle('Assistent') ?? byTitle('Assistant')).click()
        for (let i = 0; i < 40 && panelWidth() < 200; i++) await sleep(100)
        await sleep(400)
      }
      document.querySelector('.ai-model').click()
      for (let i = 0; i < 30 && !document.querySelector('.ai-model-menu'); i++) await sleep(100)
      document.querySelector('.ai-model-more').click()
      for (let i = 0; i < 50 && !document.querySelector('.ai-settings'); i++) await sleep(100)
      const b = document.querySelector('.ai-hood-open')
      if (!b) return { x: 0, y: 0, reachable: false, why: 'settings=' + !!document.querySelector('.ai-settings') + ' menu=' + !!document.querySelector('.ai-model-menu') + ' more=' + !!document.querySelector('.ai-model-more') }
      // The panel slides in: measure once it has stopped moving
      let w = -1
      for (let i = 0; i < 40; i++) {
        const now = document.querySelector('.ai-settings').getBoundingClientRect().width
        if (now === w && now > 150) break
        w = now
        await sleep(100)
      }
      b.scrollIntoView({ block: 'center' })
      await sleep(150)
      const r = b.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      const at = document.elementFromPoint(x, y)
      return { x, y, reachable: at === b, why: at === b ? '' : 'at=' + (at?.className ?? at?.tagName) + ' rect=' + [r.left, r.top, r.width, r.height].map(Math.round).join(',') + ' vh=' + innerHeight }
    `, PRELUDE)
    ok(hoodLink?.reachable === true, `the «Under panseret» link sits in the AI settings, reachable by a real pointer${hoodLink?.why ? ' (' + hoodLink.why + ')' : ''}`)
    if (hoodLink) {
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, x: hoodLink.x, y: hoodLink.y, button: 'left', clickCount: 1 })
    }
    const hood = await evaluate(send, `
      for (let i = 0; i < 30 && !document.querySelector('.hood-dialog .hood-block'); i++) await sleep(100)
      const d = document.querySelector('.hood-dialog')
      if (!d) return null
      const r = d.getBoundingClientRect()
      const labels = [...d.querySelectorAll('.hood-block-label')].map((l) => l.textContent)
      const fixed = [...d.querySelectorAll('.hood-block.is-locked .hood-block-label')].map((l) => l.textContent)
      return {
        inWindow: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        nav: [...d.querySelectorAll('.hood-nav-item')].map((b) => b.textContent),
        active: d.querySelector('.hood-nav-item.is-active')?.textContent,
        own: d.querySelector('.hood-block:not(.is-locked) .hood-text')?.textContent ?? '',
        labels,
        fixed
      }
    `, PRELUDE)
    ok(hood !== null, 'the link opens the dialog')
    ok(hood?.inWindow === true, 'inside the window')
    ok(hood?.nav.length === 13, `thirteen entries: ten functions, your own instructions, the settings sent, the last request (got ${hood?.nav.length})`)
    ok(/forskningsassistenten|research assistant/.test(hood?.own ?? ''), 'it opens on the chat, its own instructions first')
    ok(
      (hood?.fixed ?? []).some((l) => /sitater|Citation/.test(l)) && (hood?.fixed ?? []).some((l) => /Svarspråk|Answer language/.test(l)),
      `this provider path's fixed rules are shown as fixed: the citation rules and the answer language (got ${JSON.stringify(hood?.fixed)})`
    )
    await shot('hood-chat.png')

    const lastShown = await evaluate(send, `
      const d = document.querySelector('.hood-dialog')
      const item = [...d.querySelectorAll('.hood-nav-item')].at(-1)
      item.click()
      for (let i = 0; i < 20 && document.querySelector('.hood-detail')?.dataset.section !== 'last'; i++) await sleep(50)
      await sleep(100)
      return document.querySelector('.hood-detail .hood-block .hood-text')?.textContent ?? null
    `, PRELUDE)
    const sentSystem = quota.systems().at(-1)
    ok(
      typeof sentSystem === 'string' && lastShown === sentSystem.replace(/^\n+/, ''),
      '«Siste forespørsel» shows the instructions exactly as the server received them'
    )
    await shot('hood-last.png')
    const closed = await evaluate(send, `
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      for (let i = 0; i < 20 && document.querySelector('.hood-dialog'); i++) await sleep(50)
      return !document.querySelector('.hood-dialog') && !!document.querySelector('.ai-settings')
    `, PRELUDE)
    ok(closed, 'Esc closes the dialog and leaves the settings open')

    // ---------- «Under panseret»: the reader's own texts ----------
    //
    // A function's own instructions edited in place and saved by REAL input
    // (the editor takes the keyboard as it opens), the reader's own standing
    // instructions written and switched on, and «Tilbakestill alt» — each
    // checked against what the server RECEIVED: the changed text first, the
    // fixed rules still after it, the own instructions under their header
    // before the citation rules, and after the reset a request byte for byte
    // what it was before anything was changed.
    const clickReal = async (selector, label) => {
      const at = await evaluate(send, `
        for (let i = 0; i < 40 && !document.querySelector(${JSON.stringify(selector)}); i++) await sleep(50)
        const b = document.querySelector(${JSON.stringify(selector)})
        if (!b) return null
        b.scrollIntoView({ block: 'center' })
        await sleep(80)
        const r = b.getBoundingClientRect()
        const x = r.left + r.width / 2
        const y = r.top + r.height / 2
        const hit = document.elementFromPoint(x, y)
        return { x, y, reachable: hit === b || b.contains(hit) }
      `, PRELUDE)
      ok(at?.reachable === true, `${label} is reached by a real pointer`)
      if (!at) return
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 })
      await new Promise((r) => setTimeout(r, 150))
    }
    const settingsOpen = () => evaluate(send, `
      const panelWidth = () => document.querySelector('.ai-panel')?.getBoundingClientRect().width ?? 0
      if (panelWidth() < 100) {
        ;(byTitle('Assistent') ?? byTitle('Assistant')).click()
        for (let i = 0; i < 40 && panelWidth() < 200; i++) await sleep(100)
        await sleep(400)
      }
      if (!document.querySelector('.ai-settings')) {
        document.querySelector('.ai-model').click()
        for (let i = 0; i < 30 && !document.querySelector('.ai-model-menu'); i++) await sleep(100)
        document.querySelector('.ai-model-more').click()
        for (let i = 0; i < 50 && !document.querySelector('.ai-settings'); i++) await sleep(100)
      }
      let w = -1
      for (let i = 0; i < 40; i++) {
        const now = document.querySelector('.ai-settings').getBoundingClientRect().width
        if (now === w && now > 150) break
        w = now
        await sleep(100)
      }
      return true
    `, PRELUDE)
    const settingsClose = () => evaluate(send, `
      document.querySelector('.ai-settings-actions .btn-primary')?.click()
      for (let i = 0; i < 60 && document.querySelector('.ai-settings'); i++) await sleep(200)
      return !document.querySelector('.ai-settings')
    `, PRELUDE)
    const askOnce = async (q) => {
      const n = quota.systems().length
      await evaluate(send, `
        for (let i = 0; i < 60 && document.querySelector('.ai-composer textarea')?.disabled; i++) await sleep(200)
        const ta = document.querySelector('.ai-composer textarea')
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(q)})
        ta.dispatchEvent(new Event('input', { bubbles: true }))
        await sleep(100)
        document.querySelector('.ai-composer .ai-send').click()
        return true
      `, PRELUDE)
      for (let i = 0; i < 100 && quota.systems().length === n; i++) await new Promise((r) => setTimeout(r, 100))
      await evaluate(send, `
        for (let i = 0; i < 60 && document.querySelector('.ai-composer textarea')?.disabled; i++) await sleep(200)
        return true
      `, PRELUDE)
      return quota.systems().at(-1)
    }
    const hoodOpen = async () => {
      await settingsOpen()
      await clickReal('.ai-hood-open', 'the «Under panseret» link')
      await evaluate(send, `
        for (let i = 0; i < 40 && !document.querySelector('.hood-dialog .hood-block'); i++) await sleep(100)
        return true
      `, PRELUDE)
    }
    const hoodClose = () => evaluate(send, `
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      for (let i = 0; i < 20 && document.querySelector('.hood-dialog'); i++) await sleep(50)
      return !document.querySelector('.hood-dialog')
    `, PRELUDE)
    const navTo = (name) => evaluate(send, `
      const item = [...document.querySelectorAll('.hood-nav-item')].find((b) => b.textContent.startsWith(${JSON.stringify(name)}))
      item?.click()
      await sleep(150)
      return !!item
    `, PRELUDE)

    await settingsClose()
    const QUESTION = 'Hva er metoden?'
    const sys0 = await askOnce(QUESTION)
    ok(typeof sys0 === 'string' && sys0.startsWith('Du er forskningsassistenten'), 'before any change, the chat sends its default instructions')

    // 1. The chat's instructions, edited in place
    const CUSTOM = 'Du er en kortfattet assistent for samfunnsøkonomer. Svar i punktform.'
    await hoodOpen()
    await navTo('Chat')
    // Esc in the editor cancels THAT draft and nothing else: a real key press,
    // since the dialog's own Esc listener runs first in the capture phase
    await clickReal('.hood-block[data-prompt="chat"] [data-action="edit"]', '«Rediger» on the chat\'s instructions')
    await send('Input.insertText', { text: ' kladd' })
    for (const type of ['rawKeyDown', 'keyUp'])
      await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
    await new Promise((r) => setTimeout(r, 200))
    const escaped = await evaluate(send, `
      return {
        dialog: !!document.querySelector('.hood-dialog'),
        editor: !!document.querySelector('.hood-block[data-prompt="chat"] textarea'),
        shown: document.querySelector('.hood-block[data-prompt="chat"] .hood-text')?.textContent ?? '',
        stored: localStorage.getItem('pdfx.aiPrompts')
      }
    `, PRELUDE)
    ok(escaped.dialog && !escaped.editor, 'Esc in the editor closes the editor and leaves the dialog open')
    ok(escaped.shown.startsWith('Du er forskningsassistenten') && !escaped.shown.includes('kladd') && escaped.stored === null, 'the draft is dropped and nothing is kept')
    await clickReal('.hood-block[data-prompt="chat"] [data-action="edit"]', '«Rediger» again')
    const editing = await evaluate(send, `
      const ta = document.querySelector('.hood-block[data-prompt="chat"] textarea.hood-edit')
      return { open: !!ta, focused: document.activeElement === ta, prefilled: ta?.value.startsWith('Du er forskningsassistenten') }
    `, PRELUDE)
    ok(editing.open && editing.focused, 'the editor opens with the keyboard in it')
    ok(editing.prefilled, 'it holds the text as it is sent now')
    await evaluate(send, `document.querySelector('.hood-block[data-prompt="chat"] textarea.hood-edit').select(); return true`, PRELUDE)
    await send('Input.insertText', { text: CUSTOM })
    const typed = await evaluate(send, `return document.querySelector('.hood-block[data-prompt="chat"] textarea.hood-edit')?.value`, PRELUDE)
    ok(typed === CUSTOM, 'what is typed lands in the editor')
    const notYet = await askOnceGuard()
    async function askOnceGuard() {
      // Nothing is kept before «Lagre»: the store holds no change yet
      return evaluate(send, `return localStorage.getItem('pdfx.aiPrompts')`, PRELUDE)
    }
    ok(notYet === null, 'nothing is kept before «Lagre»')
    await clickReal('.hood-block[data-prompt="chat"] [data-action="save"]', '«Lagre»')
    const saved = await evaluate(send, `
      const nav = [...document.querySelectorAll('.hood-nav-item')].find((b) => b.textContent.startsWith('Chat'))
      return {
        mark: nav?.querySelector('.hood-nav-mark')?.textContent ?? '',
        shown: document.querySelector('.hood-block[data-prompt="chat"] .hood-text')?.textContent ?? '',
        tag: document.querySelector('.hood-block[data-prompt="chat"] .hood-block-tag.is-custom')?.textContent ?? ''
      }
    `, PRELUDE)
    ok(saved.shown === CUSTOM, 'the dialog shows the saved text as what is sent')
    ok(/Endret|Changed/.test(saved.mark) && /Endret|Changed/.test(saved.tag), 'the entry is marked as changed, in the list and on the text')
    await shot('hood-edited.png')
    await hoodClose()
    const note = await evaluate(send, `return document.querySelector('.ai-hood-state')?.textContent ?? ''`, PRELUDE)
    ok(/endret 1|changed 1/i.test(note), `the AI settings say a text is changed (got "${note}")`)
    await settingsClose()
    const sys1 = await askOnce(QUESTION)
    ok(typeof sys1 === 'string' && sys1.startsWith(CUSTOM), 'the next chat request sends the reader\'s text first')
    ok(!(sys1 ?? '').includes('Du er forskningsassistenten'), 'and not the default')
    ok((sys1 ?? '').includes('CITATION RULES') && (sys1 ?? '').includes('SVARSPRÅK'), 'the citation rules and the answer language still follow it')

    // 2. The reader's own instructions
    const OWN = 'Jeg er økonom i Oslo og leser mest empiriske artikler.'
    await hoodOpen()
    await navTo('Egne instruksjoner')
    await clickReal('textarea.hood-own', 'the own-instructions field')
    await send('Input.insertText', { text: OWN })
    await clickReal('[data-action="save-own"]', '«Lagre» under own instructions')
    const ownState = await evaluate(send, `
      return {
        on: document.querySelector('.hood-own-switch input')?.checked === true,
        mark: [...document.querySelectorAll('.hood-nav-item')].find((b) => b.textContent.startsWith('Egne'))?.querySelector('.hood-nav-mark')?.textContent ?? ''
      }
    `, PRELUDE)
    ok(ownState.on, 'writing own instructions and saving switches them on')
    ok(/På|On/.test(ownState.mark), 'the list says they are on')
    await shot('hood-own.png')
    await hoodClose()
    await settingsClose()
    const sys2 = await askOnce(QUESTION)
    const ownAt = (sys2 ?? '').indexOf(OWN)
    ok(ownAt > 0 && (sys2 ?? '').includes("THE READER'S OWN INSTRUCTIONS"), 'the request carries them under their header')
    ok(ownAt > (sys2 ?? '').indexOf(CUSTOM) && ownAt < (sys2 ?? '').indexOf('CITATION RULES'), 'after the function\'s text, before the citation rules')
    ok((sys2 ?? '').trimEnd().endsWith((sys0 ?? '').trimEnd().split('\n').at(-1)), 'the answer language is still the last thing in it')

    // 3. «Tilbakestill alt», behind its confirmation
    await hoodOpen()
    await clickReal('[data-action="reset-all-ask"]', '«Tilbakestill alt»')
    const asked = await evaluate(send, `return !!document.querySelector('[data-action="reset-all"]') && localStorage.getItem('pdfx.aiPrompts') !== null`, PRELUDE)
    ok(asked, 'it asks first and changes nothing yet')
    await clickReal('[data-action="reset-all"]', 'the confirmation')
    const cleared = await evaluate(send, `
      return {
        stored: localStorage.getItem('pdfx.aiPrompts'),
        marks: document.querySelectorAll('.hood-nav-mark').length
      }
    `, PRELUDE)
    ok(cleared.stored === null && cleared.marks === 0, 'everything is back to the default, nothing marked')
    await hoodClose()
    await settingsClose()
    const sys3 = await askOnce(QUESTION)
    ok(sys3 === sys0, 'and the next request is byte for byte what it was before anything was changed')
  } finally {
    await quota.close()
  }

  console.log(failures === 0 ? '\ntest-ai-settings: all checks passed' : `\ntest-ai-settings: ${failures} check(s) FAILED`)
  process.exitCode = failures === 0 ? 0 : 1
} catch (err) {
  console.error('test-ai-settings failed:', err.message)
  console.error(app.log().slice(-2000))
  process.exitCode = 1
} finally {
  await app.cleanup()
}
