// What the command palette offers: every command something in the window can
// run right now (command-host.ts), and the settings of the app itself. A
// setting is one row — a switch flips, a choice opens its options — and says
// what it stands at.
import type { Settings } from '../../shared/types'
import { DARK_THEMES, LIGHT_THEMES, themeFor } from '../../shared/themes'
import { bridge, isElectron } from './bridge'
import { commandHost, hostExtras } from './command-host'
import type { PaletteItem } from './command-host'
import { LANGUAGES, englishText, t } from './i18n'
import type { MsgKey } from './i18n'
import { CATEGORY_LABELS, CATEGORY_ORDER, COMMANDS, commandLabel, shortcutLabel } from './keymap'
import { MODE_LABELS, themeLabel } from './components/ThemePicker'
import { openAiTools } from './components/AiToolsDialog'
import { openNews } from './components/News'
import { placeOf } from './locate'
import type { ThemeLook } from './theme-tune'

/** Other words a reader may look for a thing by, in both languages whatever
 *  the interface is in. The English name itself is always searched. */
const OTHER_WORDS: Record<string, string> = {
  'file.saveAs': 'lagre som eksporter export kopi',
  'file.print': 'utskrift printer skriver',
  'doc.copyPath': 'filsti mappe plassering location folder',
  'doc.bookmark': 'favoritt favorite',
  'nav.gotoPage': 'hopp sidetall jump number',
  'nav.hand': 'dra panorere pan drag',
  'view.present': 'lysbilde slideshow',
  'view.rotateRight': 'snu turn',
  'view.rotateLeft': 'snu turn',
  'view.spread': 'tosiders oppslag spread facing',
  'view.paged': 'enkeltside single page',
  'view.pageOverview': 'miniatyrer rutenett alle sider thumbnails grid all pages',
  'view.split': 'del vindu split kolonner columns sammenlign compare',
  'view.marginNotes': 'marg merknader annotations',
  'view.togglePin': 'verktøylinje toolbar gjem hide',
  'panel.toc': 'sidepanel sidebar bokmerker miniatyrer outline bookmarks thumbnails',
  'panel.ai': 'ki ai chat spør ask claude chatgpt',
  'search.open': 'finn find ctrl+f',
  'tool.highlight': 'gul marker highlighter utheve',
  'tool.pen': 'tegne draw frihånd freehand',
  'tool.eraser': 'slett erase',
  'tool.text': 'skrive tekstboks textbox write',
  'tool.note': 'kommentar comment lapp sticky',
  'tool.signature': 'signere underskrift sign',
  'tool.snip': 'ki ai figur figure utklipp',
  'annot.toggleHidden': 'skjul hide markeringer highlights',
  'edit.redo': 'gjenta repeat',
  'settings.mode': 'tema theme dag natt day night system',
  'settings.theme': 'farge farger color colour sepia',
  'settings.whitePage': 'papir paper natt night',
  'settings.keepImages': 'inverter invert figurer figures',
  'settings.keepAwake': 'skjermsparer dvale sleep screensaver',
  'settings.language': 'språk norsk english',
  'settings.linkPreview': 'henvisning referanse hover sitat citation reference',
  'settings.ocr': 'ocr skannet scan gjenkjenn recognize',
  'settings.selectionMenu': 'popup markert selection',
  'settings.compactMenu': 'popup markert selection liten small',
  'settings.restoreSession': 'økt session oppstart startup',
  'settings.updates': 'oppdatering versjon version',
  'open.keys': 'tastatur snarveier keyboard',
  'open.guide': 'hjelp help manual',
  'open.news': 'endringer versjon changelog release',
  'open.aiSettings': 'ki ai openai anthropic claude chatgpt modell model',
  'open.aiTools': 'mcp codex',
  'open.reset': 'tilbakestill',
  'open.author': 'forfatter author signatur',
  'open.font': 'font skrifttype typeface'
}

/** A row's hidden words: its English names, and the list above */
export const aliasesFor = (id: string, ...names: MsgKey[]): string =>
  [...names.map((k) => englishText(k)), OTHER_WORDS[id] ?? ''].join(' ')

const onOff = (on: boolean): string => t(on ? 'palette.on' : 'palette.off')

/** Eight rows of «Gå til fane {n}» would say nothing the tab search does not,
 *  and the palette does not list itself */
const LEFT_OUT = /^(tab\.goto\d|app\.palette)$/

function commandItems(): PaletteItem[] {
  return CATEGORY_ORDER.flatMap((category) =>
    COMMANDS.filter((c) => c.category === category && !LEFT_OUT.test(c.id)).flatMap((c): PaletteItem[] => {
      const host = commandHost(c.id)
      if (!host) return []
      const on = host.isOn?.(c.id)
      return [
        {
          id: c.id,
          group: t(CATEGORY_LABELS[c.category]),
          label: commandLabel(c),
          aliases: aliasesFor(c.id, c.labelKey, CATEGORY_LABELS[c.category]),
          shortcut: shortcutLabel(c.id),
          value: on === undefined ? undefined : onOff(on),
          run: () => host.run(c.id)
        }
      ]
    })
  )
}

function settingItems(settings: Settings, look: ThemeLook, change: (patch: Partial<Settings>) => void): PaletteItem[] {
  const group = t('palette.settings')
  const toggle = (id: string, key: MsgKey, on: boolean, patch: (on: boolean) => Partial<Settings>): PaletteItem => ({
    id,
    group,
    label: t(key),
    aliases: aliasesFor(id, key),
    value: onOff(on),
    announce: `${t(key)}: ${onOff(!on)}`,
    run: () => change(patch(!on))
  })
  const choice = <T extends string>(
    id: string,
    key: MsgKey,
    now: T,
    all: readonly T[],
    name: (v: T) => string,
    patch: (v: T) => Partial<Settings>
  ): PaletteItem => ({
    id,
    group,
    label: t(key),
    aliases: aliasesFor(id, key),
    value: name(now),
    options: all.map((v) => ({
      id: `${id}.${v}`,
      group,
      label: name(v),
      current: v === now,
      announce: `${t(key)}: ${name(v)}`,
      run: () => change(patch(v))
    }))
  })
  return [
    choice('settings.mode', 'palette.mode', settings.themeMode, ['light', 'dark', 'auto'] as const, (m) => (m === 'auto' ? t('palette.modeAuto') : t(MODE_LABELS[m])), (themeMode) => ({ themeMode })),
    choice('settings.theme', 'palette.theme', themeFor(settings, look.dark), look.dark ? DARK_THEMES : LIGHT_THEMES, themeLabel, (v) =>
      look.dark ? { darkTheme: v } : { lightTheme: v }
    ),
    ...(look.dark ? [toggle('settings.whitePage', 'tb.whitePage', settings.whitePage, (whitePage) => ({ whitePage }))] : []),
    ...(look.inverted ? [toggle('settings.keepImages', 'tb.keepImageColors', settings.nightKeepImages, (nightKeepImages) => ({ nightKeepImages }))] : []),
    toggle('settings.keepAwake', 'tb.keepAwake', settings.keepAwake, (keepAwake) => ({ keepAwake })),
    choice(
      'settings.language',
      'tb.language',
      settings.language,
      LANGUAGES.map((l) => l.id),
      (id) => (id === 'auto' ? t('tb.langAuto') : (LANGUAGES.find((l) => l.id === id)?.label ?? id)),
      (language) => ({ language })
    ),
    toggle('settings.selectionMenu', 'settings.selectionMenuAuto', settings.selectionMenuTrigger === 'auto', (on) => ({
      selectionMenuTrigger: on ? 'auto' : 'contextMenu'
    })),
    toggle('settings.compactMenu', 'settings.selectionMenuCompact', settings.selectionMenuCompact, (selectionMenuCompact) => ({ selectionMenuCompact })),
    toggle('settings.linkPreview', 'settings.linkPreview', settings.linkPreview, (linkPreview) => ({ linkPreview })),
    ...(settings.linkPreview
      ? [
          choice('settings.linkPreviewDelay', 'palette.linkPreviewDelay', settings.linkPreviewDelay, ['short', 'medium', 'long'] as const, (d) => t(`settings.linkPreviewDelay.${d}`), (linkPreviewDelay) => ({ linkPreviewDelay }))
        ]
      : []),
    toggle('settings.ocr', 'settings.ocrAuto', settings.ocrAuto, (ocrAuto) => ({ ocrAuto })),
    ...(isElectron ? [toggle('settings.restoreSession', 'settings.restoreSession', settings.restoreSession, (restoreSession) => ({ restoreSession }))] : [])
  ]
}

export function paletteItems(settings: Settings, look: ThemeLook, change: (patch: Partial<Settings>) => void): PaletteItem[] {
  const app = t('palette.app')
  const items: PaletteItem[] = [
    ...commandItems(),
    ...hostExtras(),
    ...settingItems(settings, look, change),
    ...(isElectron ? [{ id: 'open.aiTools', group: app, label: t('mcp.menu'), aliases: aliasesFor('open.aiTools', 'mcp.menu'), run: () => openAiTools() }] : []),
    { id: 'open.news', group: app, label: t('news.open'), aliases: aliasesFor('open.news', 'news.open'), run: openNews },
    {
      id: 'open.feedback',
      group: app,
      label: t('app.feedback'),
      aliases: `${aliasesFor('open.feedback', 'app.feedback')} feil bug github issue`,
      run: () => bridge.openExternal('https://github.com/emilmsh/pdf-scholar/issues/new')
    }
  ]
  // An option is found where its setting is
  return items.map((item) => {
    const locate = placeOf(item.id)
    return { ...item, locate, ...(item.options ? { options: item.options.map((o) => ({ ...o, locate })) } : {}) }
  })
}

/** With something typed, a choice's options can be found directly: «svart»
 *  gives «Tema: Svart» without opening «Tema» first */
export function withOptions(items: readonly PaletteItem[]): PaletteItem[] {
  return items.flatMap((item) => [
    item,
    ...(item.options ?? []).map((o) => ({ ...o, label: `${item.label}: ${o.label}`, aliases: `${item.aliases ?? ''} ${o.aliases ?? ''}` }))
  ])
}
