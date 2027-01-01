// The tablet trial (docs/PLATFORMS.md): the renderer as a plain web page for an
// iPad or an Android tablet, with the documents kept in the browser
// (src/renderer/src/web-tablet-api.ts). `npm run build:tablet` writes
// dist-tablet/, static files that work from any folder on any host.
import { readdirSync, renameSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { unpackOcrModels } from './vite.ocr-models'
import { pdfjsAssets } from './vite.pdfjs-assets'

const outDir = resolve(__dirname, '../dist-tablet')

export default defineConfig({
  root: resolve(__dirname, '../src/renderer'),
  base: './',
  mode: 'tablet',
  // Safari on iPadOS 18, where an iPad that has not been updated stays: pdf.js's
  // modern build calls what Safari got in 26.2 (Map.getOrInsertComputed,
  // Math.sumPrecise), its legacy build brings them along; and WebKit has no
  // relaxed SIMD, so Tesseract runs on the plain kind.
  resolve: {
    alias: [
      { find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
      { find: /^pdfjs-dist\/build\//, replacement: 'pdfjs-dist/legacy/build/' },
      { find: /^tesseract\.js-core\/tesseract-core-relaxedsimd-lstm/, replacement: 'tesseract.js-core/tesseract-core-simd-lstm' }
    ]
  },
  plugins: [
    unpackOcrModels(),
    react(),
    pdfjsAssets(),
    {
      name: 'pdfx-tablet-index',
      closeBundle() {
        renameSync(resolve(outDir, 'tablet.html'), resolve(outDir, 'index.html'))
        rmSync(resolve(outDir, 'sample.pdf'), { force: true })
        // KaTeX's fonts come in three formats; every browser here takes woff2
        for (const file of readdirSync(resolve(outDir, 'assets')))
          if (/^KaTeX_.*\.(woff|ttf)$/.test(file)) rmSync(resolve(outDir, 'assets', file))
      }
    }
  ],
  server: { port: Number(process.env.PORT) || 5198, strictPort: true },
  build: {
    outDir,
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: { input: resolve(__dirname, '../src/renderer/tablet.html') }
  }
})
