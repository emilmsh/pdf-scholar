// Who carries a command out. keymap.ts names the commands and their keys; the
// shell, the viewer in front and its toolbar each run the ones that are theirs.
// Each says so here, so that the command palette can offer exactly what the
// keyboard could do right now, and run it the same way.
import type { CommandId } from './keymap'

export interface CommandHost {
  /** Would running it do something now? What it answers no to is not offered. */
  can(id: CommandId): boolean
  run(id: CommandId): void
  /** On or off, for a command that switches something; undefined for the rest */
  isOn?(id: CommandId): boolean | undefined
  /** Things that have no command of their own: a dialog, a setting kept here */
  extras?(): PaletteItem[]
  /** Opens what must be open for the control with this palette id to be seen
   *  (locate.ts); undefined when this host has no such control */
  place?(id: string): (() => void) | undefined
}

/** One row of the palette */
export interface PaletteItem {
  id: string
  group: string
  label: string
  aliases?: string
  /** What it stands at now («På», «Middels») */
  value?: string | undefined
  shortcut?: string | null
  /** The choice in force, in a list of choices */
  current?: boolean
  run?(): void
  /** Chosen, it opens these instead of running */
  options?: PaletteItem[]
  /** Its new value is said once it is chosen: nothing on screen shows it */
  announce?: string
  /** Shows where in the app it lives, changing nothing */
  locate?: (() => void) | undefined
}

const hosts = new Set<CommandHost>()

export function registerCommandHost(host: CommandHost): () => void {
  hosts.add(host)
  return () => hosts.delete(host)
}

export function commandHost(id: CommandId): CommandHost | undefined {
  return [...hosts].find((h) => h.can(id))
}

export function hostExtras(): PaletteItem[] {
  return [...hosts].flatMap((h) => h.extras?.() ?? [])
}

export function hostPlace(id: string): (() => void) | undefined {
  for (const h of hosts) {
    const open = h.place?.(id)
    if (open) return open
  }
  return undefined
}
