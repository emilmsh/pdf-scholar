// Render the same Markdown as AssistantBody, without a window or provider.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { renderToStaticMarkup } from 'react-dom/server'

const dir = mkdtempSync(join(tmpdir(), 'ai-markdown-'))
try {
  const outfile = join(dir, 'markdown.mjs')
  await build({
    entryPoints: [fileURLToPath(new URL('../src/renderer/src/components/ai-markdown.tsx', import.meta.url))],
    outfile, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', loader: { '.css': 'empty' }
  })
  const { renderMarkdown } = await import(pathToFileURL(outfile).href)
  const chip = { kind: 'web', url: 'https://example.com/paper', title: 'A paper' }
  const ctx = { chips: [chip], doc: null, onCitation() {} }
  const render = (text) => renderToStaticMarkup(renderMarkdown(text, ctx))
  const formula = String.raw`\(a*b\)`
  const plain = render(formula)
  assert.match(plain, /class="katex"/)
  for (const [mark, open, close] of [
    ['*', '<em>', '</em>'],
    ['**', '<strong>', '</strong>'],
    ['***', '<strong><em>', '</em></strong>']
  ]) {
    const html = render(`${mark}Before ${formula} after${mark}`)
    assert.equal(html, plain.replace('<p>', `<p>${open}Before `).replace('</p>', ` after${close}</p>`),
      `${mark}: keep the surrounding emphasis and render the complete formula`)
  }
  assert.equal(render('**Use `' + formula + '` here**'), `<p><strong>Use <code>${formula}</code> here</strong></p>`)
  assert.equal(render(String.raw`*Unfinished \(x*`), String.raw`<p><em>Unfinished \(x</em></p>`)
  // $$…$$ set inline is math inside emphasis too, a star in it included
  // (alone on its line it is display math, hence the word in front)
  assert.equal(render('So $$a*b$$'), plain.replace('<p>', '<p>So '))
  assert.equal(
    render('*Before $$a*b$$ after*'),
    plain.replace('<p>', '<p><em>Before ').replace('</p>', ' after</em></p>')
  )
  // A citation chip on an emphasized sentence is a chip, inside the emphasis
  // or after it — never the raw sentinel
  const button = render('0').slice(3, -4)
  assert.match(button, /^<button class="ai-chip ai-chip-web"[^>]*>example\.com<\/button>$/)
  assert.equal(render('*Claim.0*'), `<p><em>Claim.${button}</em></p>`)
  assert.equal(render('**Claim.0** More.'), `<p><strong>Claim.${button}</strong> More.</p>`)
  assert.equal(render('*Claim.*0'), `<p><em>Claim.</em>${button}</p>`)
  // A sentinel naming no chip draws nothing
  assert.equal(render('*Claim.7*'), '<p><em>Claim.</em></p>')
  // Reduced from a real derivation: blank lines separate steps, not lists.
  // Each equation must render exactly as it does outside the list.
  const steps = [
    [String.raw`Start with \(Q\):`, String.raw`\[
D_{\mathrm{KL}}(Q\|P)=\sum_r Q(r)\log\frac{Q(r)}{P(r)}.
\]`],
    ['Split the logarithm:', String.raw`\[
\log(ab)
=\log a+\log b.
\]`],
    ['Average the first piece:', '$$x+y$$'],
    ['Average the second piece:', '$$\nx-y\n$$']
  ]
  const derivation = steps.map(([lead, math], i) =>
    `${i + 1}. ${lead}\n   ${math.replaceAll('\n', '\n   ')}`
  ).join('\n\n')
  const expectedItems = steps.map(([lead, math]) => `<li>${render(lead)}${render(math)}</li>`)
  const html = render(`${derivation}\n\nAfter the derivation.`)
  assert.equal(html.match(/class="ai-math-block"/g)?.length, 4)
  assert.equal(html, `<ol>${expectedItems.join('')}</ol><p>After the derivation.</p>`)

  // A nested equation belongs to the child; subsequent prose and a chip
  // belong to the parent. Fenced math-looking text must remain literal.
  assert.equal(render('- Parent\n  - Child\n    $$x$$\n\n  Back to parent.0\n  ```\n  $$y$$\n  ```'),
    `<ul><li><p>Parent</p><ul><li><p>Child</p>${render('$$x$$')}</li></ul>` +
    `<p>Back to parent.${button}</p><pre><code>$$y$$</code></pre></li></ul>`)
  console.log('ai-markdown: all passed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
