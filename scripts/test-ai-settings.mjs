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
// the strip that names the receiving model. Last, the reader's personalization
// (identity + response instructions) end to end against a recording endpoint:
// saved through the settings form it reaches the panel's latest user turn,
// below the citation/language rules in the system prompt; switched off it is
// kept but unsent, re-enabled it rides again, reset empties it — and what was
// saved is what the state file holds across a restart.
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
import { readFileSync } from 'node:fs'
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
    close: () => new Promise((r) => server.close(r))
  }
}

/** A local OpenAI-compatible endpoint that RECORDS every chat request body
 *  and answers normally — the personalization section reads back what the
 *  panel actually sent (system text included), for each save state. */
async function startRecordingServer() {
  const bodies = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    if (!(req.url ?? '').includes('/chat/completions')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'self/pers' }] }))
      return
    }
    bodies.push(raw)
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Recording svar.' } }] })}\n\n`)
    res.write('data: [DONE]\n\n')
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    /** The system message of the n-th recorded chat request ('' = none seen) */
    systemAt: (n) => {
      try {
        const body = JSON.parse(bodies[n] ?? '{}')
        const first = (body.messages ?? [])[0]
        return typeof first?.content === 'string' ? first.content : ''
      } catch {
        return ''
      }
    },
    /** The latest user turn's text of the n-th recorded chat request */
    userAt: (n) => {
      try {
        const body = JSON.parse(bodies[n] ?? '{}')
        const last = [...(body.messages ?? [])].reverse().find((m) => m.role === 'user')
        const content = last?.content
        if (typeof content === 'string') return content
        if (Array.isArray(content))
          return content
            .filter((part) => typeof part?.text === 'string')
            .map((part) => part.text)
            .join('')
        return ''
      } catch {
        return ''
      }
    },
    bodyAt: (n) => bodies[n] ?? '',
    count: () => bodies.length,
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
    const setTextVal = (el, v) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    // The personalization group: its switch is the settings' only checkbox,
    // its two textareas are identity then instructions (DOM order)
    const persFields = () => {
      const box = document.querySelector('.ai-settings .theme-menu-toggle input[type="checkbox"]')
      const areas = [...document.querySelectorAll('.ai-settings textarea')]
      return { box, identity: areas[0], instructions: areas[1], areas }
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

  // Keyless factory profile: opening the assistant lands in the settings.
  // Pin the interface to English first — 'auto' follows the OS, and the
  // assertions below match Norwegian or English texts (on a Turkish
  // Windows the button would read «Asistan …» and never match).
  await evaluate(send, `
    window.api.setSettings({ language: 'en' })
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
          hint: row?.querySelector('p.ai-field-hint')?.textContent ?? ''
        }
      })()
    }
  `, PRELUDE)
  ok(settings.settingsShown, 'keyless start lands in the AI settings')
  // KI-tilgang (the access switch) sits first, then the personalization group,
  // then the ten providers, each a
  // folded row under a heading for what it needs: a key, a sign-in, or an
  // address and a model name on top (Emil, 2026-11-27 — with every field
  // stacked it was not clear which field belonged to which provider)
  ok(settings.groups === 12, `access + personalization + ten provider groups render (got ${settings.groups})`)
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
      /KI-identitet|AI identity/.test(settings.groupNames[1] ?? '') &&
      /Svarinstruksjoner|Response instructions/.test(settings.groupNames[2] ?? '') &&
      settings.groupNames[3] === 'OpenAI' &&
      /Claude/.test(settings.groupNames[4] ?? '') &&
      /Gemini/.test(settings.groupNames[5] ?? ''),
    `ranked order: access, personalization, OpenAI, Claude, Gemini (got ${settings.groupNames.slice(0, 6).join(' | ')})`
  )
  // Signed out on the desktop: a sign-in BUTTON where the others have a key
  // field, and the one-line disclosure under it (unofficial route, whose terms)
  const chatgpt = settings.chatgpt
  ok(chatgpt.button && /Logg inn med ChatGPT|Sign in with ChatGPT/.test(chatgpt.button), `ChatGPT row offers the sign-in (got ${chatgpt.button})`)
  ok(!chatgpt.hasKeyField, 'no key field for the ChatGPT row')
  ok(/vilkår|terms/.test(chatgpt.hint), `the row says whose terms apply (got ${chatgpt.hint})`)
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
    await pickModel('gpt-6.2-astra')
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
    await pickModel('gpt-6.2-astra')
    return { levels, kept, limited, restored: select().value }
  `, PRELUDE)
  ok(effortMenu.levels.join(',') === 'low,medium,high,xhigh,max', `Astra offers Low to Maximum, and no Off it cannot honour (got ${effortMenu.levels})`)
  ok(effortMenu.kept === 'max', 'GPT-6.2 Sol takes Maximum too, and shows it')
  ok(effortMenu.limited, 'a model with the four displays High and hides both extra options')
  ok(effortMenu.restored === 'max', 'switching back to Astra restores Maximum')

  // Back to the compat state the rest of the run expects. The blank key below
  // is a documented "no change", not a deletion; the whole profile is a
  // throwaway, so the typed key needs no cleanup.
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
  } finally {
    await quota.close()
  }

  // ---------- the reader's personalization, end to end ----------
  //
  // The settings form is the only door (a switch and two textareas, draft
  // state like the keys: Save sends, Cancel discards — and switching the
  // feature off must keep the texts while sending none of them). A recording
  // endpoint reads back what the panel really sent, so the clause's
  // presence, singularity and user-role placement below the citation/language
  // rules are
  // proven on the wire, not assumed from the form.
  const recording = await startRecordingServer()
  const ID_TEXT = 'PERSIDENTITYMARKER academic clinician'
  const INS_TEXT = 'PERSINSTRUCTIONSMARKER explain mechanisms first'
  const openSettings = async () => {
    await evaluate(send, `
      document.querySelector('.ai-model').click()
      for (let i = 0; i < 30 && !document.querySelector('.ai-model-menu'); i++) await sleep(100)
      document.querySelector('.ai-model-more').click()
      for (let i = 0; i < 50 && !document.querySelector('.ai-settings'); i++) await sleep(100)
    `, PRELUDE)
  }
  const closeSettingsBySave = async () => {
    await evaluate(send, `
      document.querySelector('.ai-settings-actions .btn-primary').click()
      for (let i = 0; i < 60 && document.querySelector('.ai-settings'); i++) await sleep(200)
    `, PRELUDE)
  }
  const sendQuestion = async (text) => {
    await evaluate(send, `
      for (let i = 0; i < 60 && document.querySelector('.ai-composer textarea')?.disabled; i++) await sleep(200)
      const ta = document.querySelector('.ai-composer textarea')
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(text)})
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      await sleep(100)
      const before = document.querySelectorAll('.ai-msg').length
      document.querySelector('.ai-composer .ai-send').click()
      for (let i = 0; i < 100 && document.querySelectorAll('.ai-msg').length <= before; i++) await sleep(200)
    `, PRELUDE)
  }
  const lastSystem = () => recording.systemAt(recording.count() - 1)
  const lastUser = () => recording.userAt(recording.count() - 1)
  const lastBody = () => recording.bodyAt(recording.count() - 1)
  try {
    // Point compat at the recording server and fill the personalization in
    // the same save a reader would make
    await openSettings()
    await evaluate(send, `
      const g = await compatGroup()
      const inputs = [...g.querySelectorAll('.ai-field input:not([type="password"])')]
      setVal(inputs[0], ${JSON.stringify(recording.baseUrl)})
      setVal(inputs[1], 'self/pers')
      const f = persFields()
      if (!f.box.checked) f.box.click()
      await sleep(100)
      setTextVal(f.identity, ${JSON.stringify(ID_TEXT)})
      setTextVal(f.instructions, ${JSON.stringify(INS_TEXT)})
      await sleep(100)
    `, PRELUDE)
    await closeSettingsBySave()
    const savedPers = await evaluate(send, `
      for (let i = 0; i < 30 && !(await window.api.aiGetConfig()).personalization.enabled; i++) await sleep(100)
      return (await window.api.aiGetConfig()).personalization
    `, PRELUDE)
    ok(
      savedPers.enabled === true && savedPers.identity === ID_TEXT && savedPers.instructions === INS_TEXT,
      `the saved personalization comes back through aiGetConfig (got ${JSON.stringify(savedPers)})`
    )
    // What a restart would load is what saveState wrote: the state file's
    // ai.personalization, in the throwaway profile
    const stateOnDisk = JSON.parse(readFileSync(join(app.profile, 'pdfx-state.json'), 'utf8'))
    ok(
      stateOnDisk.ai?.personalization?.enabled === true &&
        stateOnDisk.ai?.personalization?.identity === ID_TEXT &&
        stateOnDisk.ai?.personalization?.instructions === INS_TEXT,
      'and it is what the state file holds, so it survives a restart'
    )

    await sendQuestion('Personalization question one')
    const sys1 = lastSystem()
    const user1 = lastUser()
    ok(
      !sys1.includes('PERSIDENTITYMARKER') && !sys1.includes('PERSINSTRUCTIONSMARKER'),
      'neither text is promoted into the system prompt'
    )
    ok(
      user1.split('PERSIDENTITYMARKER').length === 2 &&
        user1.split('PERSINSTRUCTIONSMARKER').length === 2,
      'both texts reach the panel request’s latest user turn, once each'
    )
    ok(lastBody().split('PERSIDENTITYMARKER').length === 2, 'and nowhere else in the request (no copy in system or document)')
    ok(user1.startsWith('Personalization question one'), 'appended after the reader’s own question')
    ok(
      /ANSWER LANGUAGE/.test(sys1) && /CITATION RULES/.test(sys1),
      'the app’s answer-language and citation rules stay in the system prompt'
    )

    // A provider switch must not lose the texts (they live in the config, not
    // in a provider row): flip to openai and back through the API
    const keptPers = await evaluate(send, `
      await window.api.aiSetConfig({ provider: 'openai' })
      const away = (await window.api.aiGetConfig()).personalization
      await window.api.aiSetConfig({ provider: 'compat' })
      return away
    `, PRELUDE)
    ok(
      keptPers.enabled === true && keptPers.identity === ID_TEXT,
      'switching provider away and back keeps the personalization intact'
    )

    // Switch OFF in the form: the texts stay in the fields, the next request
    // carries neither
    await openSettings()
    const keptFields = await evaluate(send, `
      const f = persFields()
      const before = { checked: f.box.checked, identity: f.identity.value, instructions: f.instructions.value }
      if (f.box.checked) f.box.click()
      await sleep(100)
      return before
    `, PRELUDE)
    ok(
      keptFields.checked && keptFields.identity === ID_TEXT && keptFields.instructions === INS_TEXT,
      'reopening the settings shows the switch on and both texts as saved'
    )
    await closeSettingsBySave()
    await evaluate(send, `
      for (let i = 0; i < 30 && (await window.api.aiGetConfig()).personalization.enabled; i++) await sleep(100)
    `, PRELUDE)
    await openSettings()
    const offFields = await evaluate(send, `
      const f = persFields()
      const got = { checked: f.box.checked, identity: f.identity.value, instructions: f.instructions.value }
      document.querySelector('.ai-settings-actions .btn-secondary').click()
      return got
    `, PRELUDE)
    ok(
      !offFields.checked && offFields.identity === ID_TEXT && offFields.instructions === INS_TEXT,
      'switched off, the texts are kept in the reopened form'
    )
    await evaluate(send, `
      for (let i = 0; i < 60 && document.querySelector('.ai-settings'); i++) await sleep(100)
    `, PRELUDE)
    await sendQuestion('Personalization question two')
    ok(
      !lastBody().includes('PERSIDENTITYMARKER') && !lastBody().includes('PERSINSTRUCTIONSMARKER'),
      '…but the next request sends neither text'
    )

    // Back ON: the kept texts ride again
    await openSettings()
    await evaluate(send, `
      const f = persFields()
      if (!f.box.checked) f.box.click()
      await sleep(100)
    `, PRELUDE)
    await closeSettingsBySave()
    await sendQuestion('Personalization question three')
    ok(
      lastUser().split('PERSIDENTITYMARKER').length === 2,
      're-enabled, the identity is in the user turn again'
    )

    // Reset to default: draft emptied and switched off, saved as such
    await openSettings()
    await evaluate(send, `
      const reset = [...document.querySelectorAll('.ai-settings button')]
        .find((b) => /Tilbakestill til standard|Reset to default/.test(b.textContent))
      reset?.click()
      await sleep(100)
    `, PRELUDE)
    await closeSettingsBySave()
    await openSettings()
    const resetFields = await evaluate(send, `
      const f = persFields()
      const got = { checked: f.box.checked, identity: f.identity.value, instructions: f.instructions.value }
      document.querySelector('.ai-settings-actions .btn-secondary').click()
      return got
    `, PRELUDE)
    ok(
      !resetFields.checked && resetFields.identity === '' && resetFields.instructions === '',
      'after reset and save, the reopened form is the empty default'
    )
    await evaluate(send, `
      for (let i = 0; i < 60 && document.querySelector('.ai-settings'); i++) await sleep(100)
    `, PRELUDE)
    await sendQuestion('Personalization question four')
    ok(!lastBody().includes('PERSIDENTITYMARKER'), 'and the next request is back to the unpersonalized prompt')

    // Main is the source of truth for the stored personalization, exactly as
    // it already is for the access switch: a stale renderer (another window,
    // a panel opened before the settings changed) cannot send texts the
    // settings no longer hold.
    const staleAnswered = await evaluate(send, `
      const r = await window.api.aiChat({
        requestId: Date.now(),
        system: 'STALE OVERRIDE TEST',
        messages: [{ role: 'user', text: 'stale personalization' }],
        document: null,
        webSearch: 'off',
        personalization: { enabled: true, identity: 'STALEMARKER', instructions: 'STALEINSTRUCTIONS' }
      })
      return r.ok === true
    `, PRELUDE)
    ok(staleAnswered, 'a direct request with a stale personalization is answered')
    ok(
      !lastBody().includes('STALEMARKER') && !lastBody().includes('STALEINSTRUCTIONS'),
      'main ignores renderer-supplied personalization and uses the stored (off) setting'
    )
  } finally {
    await recording.close()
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
