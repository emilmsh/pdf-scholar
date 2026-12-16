// Which theme is on: the model behind the theme menu, the stored settings and
// the native title bar. Pure — the colours live in the renderer's
// theme-tune.ts, unit-tested together by scripts/test-theme-tune.mjs.
//
// The model (Emil, 2026-12-16): light, dark or auto is one choice and the theme
// another, and every theme exists in both — ONE list, instead of a light
// list and a dark list with different names. Each half still remembers its
// own pick: a half nothing was picked in follows the other one, so Gruvbox
// chosen by day is Gruvbox at night until something else is chosen at night.
// Locking the two together was considered and dropped — tinted paper by day and
// a neutral dark by night is a common pair, and a tint that is fine as light
// paper can be wrong as dark.
import { CUSTOM_COLORS_MAX, cleanCustomColors, normalizeHex } from './custom-colors'
import { DEFAULT_SETTINGS } from './defaults'
import type { NamedTheme, Settings, ThemeChoice, ThemeMode, ToneHex } from './types'

/** The list in menu order. 'black' is offered in the dark half only: in the
 *  light one it would be Standard — white paper, black text. */
export const LIGHT_THEMES: readonly NamedTheme[] = [
  'standard',
  'sepia',
  'gray',
  'green',
  'blue',
  'gruvbox',
  'nord',
  'solarized'
]
export const DARK_THEMES: readonly NamedTheme[] = [...LIGHT_THEMES, 'black']

/** How many own colours the menu keeps: two rows of three used to be split
 *  between a light list and a dark one */
export const THEME_TINTS_MAX = 2 * CUSTOM_COLORS_MAX

/** A stored choice → one we can draw, or null for «nothing chosen here» */
export function cleanThemeChoice(value: unknown): ThemeChoice | null {
  if (typeof value !== 'string') return null
  if (value.startsWith('#')) return normalizeHex(value) as ToneHex | null
  return (DARK_THEMES as readonly string[]).includes(value) ? (value as NamedTheme) : null
}

type ThemePicks = Pick<Settings, 'lightTheme' | 'darkTheme'>

/** The theme one half shows: its own pick, else the other half's, else
 *  Standard */
export function themeFor(settings: ThemePicks, dark: boolean): ThemeChoice {
  const light = cleanThemeChoice(settings.lightTheme)
  const night = cleanThemeChoice(settings.darkTheme)
  const choice = (dark ? (night ?? light) : (light ?? night)) ?? 'standard'
  return choice === 'black' && !dark ? 'standard' : choice
}

/** Which half is on screen */
export function isDarkMode(mode: ThemeMode, systemDark: boolean): boolean {
  return mode === 'auto' ? systemDark : mode === 'dark'
}

/** The settings as they were stored before 2026-12-16 */
interface LegacyTheme {
  theme?: unknown
  autoLight?: unknown
  autoDark?: unknown
  customTone?: unknown
  nightTone?: unknown
  customTints?: unknown
  nightTints?: unknown
  themeTune?: unknown
}
const LEGACY_KEYS = [
  'theme',
  'autoLight',
  'autoDark',
  'customTone',
  'nightTone',
  'customTints',
  'nightTints'
] as const

/** The old «Sand» paper. It left the list (a near twin of Sepia); whoever
 *  reads on it keeps it, as a colour of their own. */
const OLD_SAND = '#f2ecdc'

function migrateTheme(old: LegacyTheme): Partial<Settings> {
  const tune = (old.themeTune ?? {}) as Record<string, unknown>
  const strength = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 1)

  const themeMode: ThemeMode =
    old.theme === 'auto' ? 'auto' : old.theme === 'night' || old.theme === 'nightHc' ? 'dark' : 'light'

  // The light half: the theme that was on, else what Auto would have shown
  const lightBase = themeMode === 'light' && old.theme !== undefined ? old.theme : old.autoLight
  const lightTone = old.customTone === 'sand' ? OLD_SAND : (cleanThemeChoice(old.customTone) ?? 'sepia')
  const light: ThemeChoice =
    lightBase === 'sepia' ? 'sepia' : lightBase === 'custom' ? lightTone : 'standard'

  // The dark half, the same way
  const darkBase = themeMode === 'dark' ? old.theme : old.autoDark
  const whitePage = darkBase !== 'nightHc' && old.nightTone === 'paper'
  const dark: ThemeChoice =
    darkBase === 'nightHc' ? 'black' : (cleanThemeChoice(old.nightTone) ?? 'standard')

  // A profile that never left the defaults has chosen nothing, and gets the
  // rule a new one has. Any other has seen both halves as they are and keeps
  // both, so an update never shows a theme the reader did not pick.
  const chosen = light !== 'standard' || dark !== 'standard' || whitePage

  const tints = cleanCustomColors(
    [light, dark, ...cleanCustomColors(old.customTints), ...cleanCustomColors(old.nightTints)],
    THEME_TINTS_MAX
  )
  return {
    themeMode,
    lightTheme: chosen ? light : null,
    darkTheme: chosen ? dark : null,
    whitePage,
    themeTints: tints,
    themeTune: {
      light: strength(lightBase === 'sepia' ? tune.sepia : tune.custom),
      dark: strength(tune.night)
    }
  }
}

/**
 * A stored settings object → the settings, defaults filled in. The ONE reader
 * for all three stores (desktop, extension, plain browser): it has to see what
 * was actually stored, since after a merge with the defaults «the new keys are
 * missing» can no longer be told.
 */
export function settingsFromStored(stored: unknown): Settings {
  const raw = (stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}) as Record<
    string,
    unknown
  >
  const { ...rest } = raw
  const legacy = raw.themeMode === undefined && LEGACY_KEYS.some((k) => k in raw)
  for (const k of LEGACY_KEYS) delete rest[k]
  const settings = { ...DEFAULT_SETTINGS, ...rest, ...(legacy ? migrateTheme(raw) : {}) } as Settings
  if (!['light', 'dark', 'auto'].includes(settings.themeMode)) settings.themeMode = DEFAULT_SETTINGS.themeMode
  settings.lightTheme = cleanThemeChoice(settings.lightTheme)
  settings.darkTheme = cleanThemeChoice(settings.darkTheme)
  settings.whitePage = settings.whitePage === true
  settings.themeTints = cleanCustomColors(settings.themeTints, THEME_TINTS_MAX)
  const tune = (settings.themeTune ?? {}) as Partial<Settings['themeTune']>
  settings.themeTune = {
    light: Number.isFinite(tune.light) ? tune.light! : 1,
    dark: Number.isFinite(tune.dark) ? tune.dark! : 1
  }
  return settings
}
