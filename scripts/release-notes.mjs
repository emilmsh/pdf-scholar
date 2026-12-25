// One version's text out of docs/WHATS-NEW.md, for the draft release
// (.github/workflows/release.yml). No dependencies: that job installs none.
//
//   node scripts/release-notes.mjs v0.97.0
import { readFileSync } from 'node:fs'

const version = (process.argv[2] ?? '').replace(/^v/, '')
const page = readFileSync(new URL('../docs/WHATS-NEW.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const section = page.split(/^## /m).find((s) => s.startsWith(`${version} `))
const text = section?.split('\n').filter((l) => l.startsWith('- ')).join('\n')
if (!version || !text) {
  console.error(`docs/WHATS-NEW.md has nothing for «${version}» — see docs/RELEASE.md § 2`)
  process.exit(1)
}
console.log(text)
