// The theme part of the reading-mode menu: light, dark or auto, and under it one
// list of themes that is the same for both (shared/themes.ts has the model).
// A tile is a small page in the theme's own paper and ink; the document behind
// the open menu is the real preview, so nothing is previewed on hover.
import { useState } from 'react'
import {
  DARK_THEMES,
  LIGHT_THEMES,
  THEME_TINTS_MAX,
  themeFor
} from '../../../shared/themes'
import { forgetColor, normalizeHex, rememberColor } from '../../../shared/custom-colors'
import type { NamedTheme, Settings, ThemeChoice, ThemeMode, ToneHex } from '../../../shared/types'
import { t, type MsgKey } from '../i18n'
import { TUNE_RANGE, applyTheme, themeLook, themePair, type ThemeLook } from '../theme-tune'
import { CustomSwatch } from './ColorSwatches'
import { ResetLink } from './ResetLink'
import { CustomColorPicker } from './SelectionMenu'

/** Gruvbox, Nord and Solarized are names and read the same in every language */
const THEME_LABELS: Record<NamedTheme, MsgKey | { name: string }> = {
  standard: 'tb.themeStandard',
  sepia: 'tb.themeSepia',
  gray: 'tb.toneGray',
  green: 'tb.toneGreen',
  blue: 'tb.toneBlue',
  gruvbox: { name: 'Gruvbox' },
  nord: { name: 'Nord' },
  solarized: { name: 'Solarized' },
  black: 'tb.themeBlack'
}

export const MODE_LABELS: Record<ThemeMode, MsgKey> = {
  light: 'tb.modeLight',
  dark: 'tb.modeDark',
  auto: 'tb.themeAuto'
}

export function themeLabel(choice: ThemeChoice): string {
  if (choice.startsWith('#')) return t('tb.themeOwn')
  const label = THEME_LABELS[choice as NamedTheme]
  return typeof label === 'string' ? t(label) : label.name
}

const pct = (v: number): string => `${Math.round(v * 100)} %`

export function ThemePicker({
  settings,
  look,
  onChange
}: {
  settings: Settings
  look: ThemeLook
  onChange(patch: Partial<Settings>): void
}): React.JSX.Element {
  /** Under Auto: the half the list is for, when it is not the one on screen */
  const [otherHalf, setOtherHalf] = useState(false)
  /** The slider mid-drag: previewed live, committed on release */
  const [draft, setDraft] = useState<number | null>(null)

  const auto = settings.themeMode === 'auto'
  const dark = auto && otherHalf ? !look.dark : look.dark
  const onScreen = dark === look.dark
  const half = dark ? 'dark' : 'light'
  const active = themeFor(settings, dark)
  const choose = (choice: ThemeChoice, more: Partial<Settings> = {}): void =>
    onChange({ [dark ? 'darkTheme' : 'lightTheme']: choice, ...more })

  const tints = settings.themeTints
  const stored = settings.themeTune[half]
  const value = draft ?? stored
  const commit = (v: number): void => {
    setDraft(null)
    if (v !== stored) onChange({ themeTune: { ...settings.themeTune, [half]: v } })
  }
  // Nothing to dial on white paper, light or dark, nor on Black
  const hasStrength = dark ? active !== 'black' && !settings.whitePage : active !== 'standard'

  return (
    <div className="theme-picker">
      <div className="theme-auto-choices theme-modes" data-place="settings.mode" role="group" aria-label={t('tb.readingMode')}>
        {(['light', 'dark', 'auto'] as const).map((mode) => (
          <button
            key={mode}
            className={`theme-chip theme-mode-${mode}${settings.themeMode === mode ? ' selected' : ''}`}
            aria-pressed={settings.themeMode === mode}
            title={mode === 'auto' ? t('tb.autoHint') : undefined}
            onClick={() => {
              setOtherHalf(false)
              onChange({ themeMode: mode })
            }}
          >
            {t(MODE_LABELS[mode])}
          </button>
        ))}
      </div>

      {/* Auto shows two themes over a day: say both, and let either be chosen
          now rather than when the system has switched */}
      {auto && (
        <div className="theme-halves" role="group" aria-label={t('tb.themeAuto')}>
          {[false, true].map((d) => (
            <button
              key={String(d)}
              className={`theme-half${d === dark ? ' selected' : ''}`}
              aria-pressed={d === dark}
              onClick={() => setOtherHalf(d !== look.dark)}
            >
              {t(MODE_LABELS[d ? 'dark' : 'light'])}: {themeLabel(themeFor(settings, d))}
            </button>
          ))}
        </div>
      )}

      <div className="theme-options" data-place="settings.theme view.cycleTheme">
        {(dark ? DARK_THEMES : LIGHT_THEMES).map((id) => {
          const { paper, ink } = themePair(id, dark)
          return (
            <button
              key={id}
              className={`theme-option theme-${id}${active === id ? ' selected' : ''}`}
              style={{ background: paper, color: ink }}
              aria-pressed={active === id}
              title={id === 'black' ? t('tb.themeBlackTip') : undefined}
              onClick={() => choose(id)}
            >
              Aa
              <span>{themeLabel(id)}</span>
            </button>
          )
        })}
      </div>

      {/* The reader's own colours: one list for both halves, each chip showing
          what the colour becomes in the half being chosen */}
      <div className="theme-auto-row tone-tints">
        <span className="theme-auto-label">{t('tb.customTints')}</span>
        <div className="theme-auto-choices">
          {tints.map((tint) => (
            <CustomSwatch
              key={tint}
              hex={tint}
              onForget={(hex) => {
                // A forgotten colour leaves both halves: it is off the list,
                // so a half still wearing it could not be explained
                onChange({
                  themeTints: forgetColor(tints, hex),
                  ...(settings.lightTheme === hex ? { lightTheme: 'standard' } : {}),
                  ...(settings.darkTheme === hex ? { darkTheme: 'standard' } : {})
                })
              }}
            >
              <button
                className={`tone-chip-tint${active === tint ? ' selected' : ''}`}
                style={{ background: themePair(tint as ToneHex, dark).paper }}
                title={tint.toUpperCase()}
                aria-label={tint.toUpperCase()}
                aria-pressed={active === tint}
                onClick={() => choose(tint as ToneHex)}
              />
            </CustomSwatch>
          ))}
          <CustomColorPicker
            onPick={(picked) => {
              const hex = normalizeHex(picked)
              if (hex) choose(hex as ToneHex, { themeTints: rememberColor(tints, hex, THEME_TINTS_MAX) })
            }}
          />
        </div>
      </div>

      {hasStrength && (
        <div className="theme-tune">
          <div className="slider-label">
            <span title={t(dark ? 'tb.tuneBrightnessTip' : 'tb.tuneTintTip')}>
              {t(dark ? 'tb.tuneBrightness' : 'tb.tuneTint')}
            </span>
            <output>{pct(value)}</output>
          </div>
          <input
            type="range"
            aria-label={t(dark ? 'tb.tuneBrightness' : 'tb.tuneTint')}
            min={TUNE_RANGE[half].min}
            max={TUNE_RANGE[half].max}
            step={0.05}
            value={value}
            onChange={(e) => {
              const v = Number(e.target.value)
              setDraft(v)
              if (onScreen) {
                applyTheme(
                  themeLook({ ...settings, themeTune: { ...settings.themeTune, [half]: v } }, look.dark)
                )
              }
            }}
            onPointerUp={() => draft != null && commit(draft)}
            onKeyUp={() => draft != null && commit(draft)}
            onBlur={() => draft != null && commit(draft)}
          />
          <ResetLink hidden={value === 1} onClick={() => commit(1)} />
        </div>
      )}

      {dark && (
        <label className="theme-menu-toggle" data-place="settings.whitePage" title={t('tb.tonePaperTip')}>
          <input
            type="checkbox"
            checked={settings.whitePage}
            onChange={(e) => onChange({ whitePage: e.target.checked })}
          />
          {t('tb.whitePage')}
        </label>
      )}
    </div>
  )
}
