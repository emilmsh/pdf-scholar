// Build the browser-extension target into dist-extension/ as a loadable
// unpacked extension. Two entries: the viewer page (React, shares the whole
// renderer) and the background service worker. manifest.json is copied verbatim.
//
// Load the result via edge://extensions or chrome://extensions → "Load unpacked"
// → pick dist-extension/. See docs/BROWSER-EXTENSION.md.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { pdfjsAssets } from './vite.pdfjs-assets'

const extensionDir = resolve(__dirname, '../src/extension')
const outDir = resolve(__dirname, '../dist-extension')

// Copy the static manifest, its _locales and the extension icons
// (icons/*.png, shared with the desktop app — regenerate via
// scripts/render-extension-icons.cjs) into the build output after the
// bundle is written. The manifest version is stamped from package.json so
// the extension can never drift from the app version.
function copyManifest(): Plugin {
  return {
    name: 'pdfx-copy-manifest',
    writeBundle() {
      const manifest = JSON.parse(readFileSync(resolve(extensionDir, 'manifest.json'), 'utf8'))
      manifest.version = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')).version
      writeFileSync(resolve(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
      const iconsSrc = resolve(extensionDir, 'icons')
      const iconsOut = resolve(outDir, 'icons')
      mkdirSync(iconsOut, { recursive: true })
      // Ship ONLY the manifest-referenced PNGs — never brand/design sources
      // (svg/pdf) that may sit alongside them in the source folder.
      for (const file of readdirSync(iconsSrc)) {
        if (!/^icon-\d+\.png$/.test(file)) continue
        copyFileSync(resolve(iconsSrc, file), resolve(iconsOut, file))
      }
      // The manifest's __MSG_ strings, one messages.json per locale. `no` is
      // the default_locale Chrome falls back to; zh_CN and tr ride alongside.
      // Only folders are locales — a stray file here must not break the build.
      const localesSrc = resolve(extensionDir, '_locales')
      for (const entry of readdirSync(localesSrc, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const locOut = resolve(outDir, '_locales', entry.name)
        mkdirSync(locOut, { recursive: true })
        copyFileSync(
          resolve(localesSrc, entry.name, 'messages.json'),
          resolve(locOut, 'messages.json')
        )
      }
    }
  }
}

// Edge Add-ons refuses a package that holds a compressed file
// («PackageValidationError | The uploaded package consists of a compressed
// file», v0.73.0's submission, 2026-10-25) — and the OCR models arrive from
// @tesseract.js-data as .traineddata.gz. So the extension build ships them
// unpacked: the ?url import of a .traineddata.gz is answered with an emitted
// .traineddata asset instead. ocr.worker.ts's gunzip passes bytes without the
// gzip magic through untouched, so nothing at runtime changes. The store zip
// is no bigger for it — zip's own deflate brings each model back to its gzip
// size. Build only: `vite serve` keeps the .gz, which the worker unpacks.
function unpackOcrModels(): Plugin {
  const suffix = '.traineddata.gz?url'
  return {
    name: 'pdfx-unpack-ocr-models',
    apply: 'build',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!source.endsWith(suffix)) return null
      const file = await this.resolve(source.slice(0, -'?url'.length), importer, { skipSelf: true })
      return file ? `\0ocr-model:${file.id}` : null
    },
    load(id) {
      if (!id.startsWith('\0ocr-model:')) return null
      const file = id.slice('\0ocr-model:'.length)
      const ref = this.emitFile({
        type: 'asset',
        name: basename(file, '.gz'),
        source: gunzipSync(readFileSync(file))
      })
      return `export default import.meta.ROLLUP_FILE_URL_${ref}`
    }
  }
}

export default defineConfig({
  root: extensionDir,
  base: './',
  plugins: [unpackOcrModels(), react(), copyManifest(), pdfjsAssets()],
  build: {
    outDir,
    emptyOutDir: true,
    target: 'es2022',
    // Extension pages have a strict CSP (script-src 'self'); the module-preload
    // polyfill injects an inline script, so turn it off.
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        viewer: resolve(extensionDir, 'viewer.html'),
        // The empty frame extension-ai.ts opens to reach connectNative once
        // the optional permission is granted (see that file)
        'host-frame': resolve(extensionDir, 'host-frame.html'),
        background: resolve(extensionDir, 'background.ts')
      },
      output: {
        // Stable name for the service worker so manifest.json can reference it;
        // everything else lands in assets/ (declared web-accessible).
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]'
      }
    }
  }
})
