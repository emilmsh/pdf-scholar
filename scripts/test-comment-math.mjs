// LaTeX in a comment (src/shared/comment-math.ts, issue #248): what is read as
// a formula, what is left as the text it is, and how the comment is drawn.
// Run: node scripts/test-comment-math.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const path = (p) => fileURLToPath(new URL(p, import.meta.url)).replaceAll('\\', '/')
const dir = mkdtempSync(join(tmpdir(), 'comment-math-'))
try {
  // One bundle, so the context, the hook and the renderer share one React
  const entry = join(dir, 'entry.tsx')
  writeFileSync(
    entry,
    `import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CommentBody, CommentSourceContext, useCommentView } from '${path('../src/renderer/src/components/CommentSources.tsx')}'
export { mathSpans } from '${path('../src/shared/comment-math.ts')}'
export { plainAnswer } from '${path('../src/shared/answer-comment.ts')}'
function Comment({ text }) {
  const view = useCommentView(text)
  return view ? createElement(CommentBody, { parsed: view }) : createElement('i', null, text)
}
export const draw = (text) =>
  renderToStaticMarkup(createElement(CommentSourceContext.Provider, { value: () => {} }, createElement(Comment, { text })))
`
  )
  const outfile = join(dir, 'out.mjs')
  await build({
    entryPoints: [entry], outfile, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic',
    loader: { '.css': 'empty' }, nodePaths: [path('../node_modules')], logLevel: 'error',
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }
  })
  const { mathSpans, plainAnswer, draw } = await import(pathToFileURL(outfile).href)
  const tex = (text) => mathSpans(text).map((s) => s.tex)
  const r = String.raw

  // ---- Formulas
  for (const [text, want] of [
    [r`$\beta$`, [r`\beta`]],
    [r`We set $\alpha = 0.05$, so $\beta$.`, [r`\alpha = 0.05`, r`\beta`]],
    ['H$_2$O and x$^2$', ['_2', '^2']],
    ['$x$ and $n = 5$ and $O(n)$', ['x', 'n = 5', 'O(n)']],
    ['the $n$th and $k$-means', ['n', 'k']],
    ['($x_i$)', ['x_i']],
    [r`\(a+b\) and \[c\] and $$d$$`, ['a+b', 'c', 'd']],
    [r`$\text{5\$ each}$`, [r`\text{5\$ each}`]],
    ['$$\na\n= b\n$$', ['a\n= b']]
  ]) assert.deepEqual(tex(text), want, text)

  // ---- Text
  for (const text of [
    '', '$', '$$', '$$$$', r`\(\)`, '$ $',
    '$5 and $10', '$5-$10k', 'a $5 fee and a US$ price', 'US$ and NZ$ are', 'costs $5, or 5$ here',
    r`\beta`, r`C:\beta\alpha\(x`, r`\$x_i\$`, '$HOME_DIR/$USER', 'pay in $ or in € or $',
    '$x_i', 'one $x_\nand$ two', '$the whole phrase$', '$$a\n\nb$$', '[s. 4]'
  ]) assert.deepEqual(tex(text), [], JSON.stringify(text))

  // An amount does not hide the formula after it
  assert.deepEqual(tex(r`It costs $5 and $\beta$ is large`), [r`\beta`])
  // The spans address the text itself
  const whole = r`a $x_i$ b`
  const [span] = mathSpans(whole)
  assert.equal(whole.slice(span.start, span.end), '$x_i$')
  // Display only on a line of its own, and never a single dollar
  const displays = (t) => mathSpans(t).map((s) => s.display)
  assert.deepEqual(displays('$$a$$'), [true])
  assert.deepEqual(displays('So\n$$a$$\nthen \\[b\\] and\n$c$'), [true, false, false])
  // A comment full of opening marks is read in no time
  const t0 = performance.now()
  mathSpans('$a '.repeat(50_000) + '$$b '.repeat(50_000) + '\\(c '.repeat(50_000))
  assert.ok(performance.now() - t0 < 3000, 'opening marks without an end stay cheap')

  // ---- Drawn
  assert.equal(draw('Plain $5 and $10'), '<i>Plain $5 and $10</i>', 'a comment without math is not touched')
  const beta = draw(r`so $\beta$ is`)
  assert.match(beta, /^so <span class="ai-math"><span class="katex">.*β.*<\/span> is$/s)
  assert.match(draw('a\n$$x$$\nb'), /^a\n<span class="ai-math-block">.*<\/span>b$/s)
  // What KaTeX cannot read is shown as it was written
  assert.equal(draw(r`see $\nosuchcommand{x}$ here`), r`see $\nosuchcommand{x}$ here`)
  assert.equal(draw('see $x_{$ here'), 'see $x_{$ here')
  // The text is a stranger's: markup is text, and no command reaches outside
  assert.doesNotMatch(draw(r`$x_i$ <img src=x onerror=alert(1)>`), /<img/)
  assert.doesNotMatch(draw(r`$\href{javascript:alert(1)}{x}$`), /href=/)
  assert.doesNotMatch(draw(r`$\includegraphics{https://example.com/a.png}$`), /<img/)
  // Beside a source chip, which stays a chip
  const both = draw(r`Here $\beta$ holds [p. 4].`)
  assert.match(both, /class="katex"/)
  assert.match(both, /<button[^>]*comment-source/)

  // ---- An AI answer kept as a comment keeps its formulas whole
  for (const formula of [
    r`\(\bar{x}_i + \bar{y}_{j}\)`, r`$a*b*c_{i}$`, '\\[\n  a\n  = b * c * d\n\\]', '$$\n\\sum_i x_i\n$$'
  ]) assert.equal(plainAnswer(`**So** ${formula} *holds*`), `So ${formula} holds`, formula)
  console.log('comment-math: all checks passed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
