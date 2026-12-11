// Read aloud: speak the document sentence by sentence and follow along on the
// page.
//
// This is the one part of the viewer that drives an outside engine — the
// platform speech synthesiser — and it is the one part hidden behind a flag
// (READ_ALOUD, see flags.ts: Chromium on Windows only exposes the robotic SAPI5
// voices). Its own file is what lets the flag stay off, and lets a local neural
// TTS replace the engine, without either touching the component.
//
// It borrows rather than owns. The sentence being spoken is drawn with the
// SEARCH hit overlay — one highlight mechanism for the page, so the two can
// never fight over it — and the sentence offsets come from the page texts search
// and the AI panel already cache. That is why the caller hands in `setSearchHits`
// and `pageTextsRef` instead of this hook keeping either.
//
// Two invariants to keep whatever else changes here: a reading session is
// identified by the object in `readSessionRef`, and every utterance callback
// re-checks that it is still the current one before speaking on (a stopped
// session must not resurrect itself from a queued `onend`); and speech must never
// outlive the tab it started in, which is what the `active` teardown and the
// unmount cancel are for.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PageRect } from '../../../shared/types'
import { getLanguage } from '../i18n'
import { buildPageTexts, resolveMatchRects } from '../search'
import type { PageText } from '../search'
import { detectDocLanguage, voicePrefixes } from '../read-language'
import {
  beginReadRun,
  invalidateReadRun,
  readRunIsCurrent,
  sameReadSession,
  type ReadRunGate
} from '../read-session'
import type { RowLayout } from '../rotation'
// Type-only, so no runtime cycle back into the component. Importing the alias
// rather than restating `'a' | 'b'` keeps the two from drifting apart.
import type { PaneId } from '../components/PdfViewer'

interface ReadAloudDeps {
  pdf: PDFDocumentProxy | null
  /** This tab is the visible one. Speech is stopped when it stops being true. */
  active: boolean
  /** Reading starts at the page the reader is on, not at page 1 */
  currentPage: number
  containerRef: React.RefObject<HTMLDivElement | null>
  layoutRef: React.RefObject<RowLayout | null>
  /** The document's text, built once and shared with search and the AI panel */
  pageTextsRef: React.RefObject<PageText[] | null>
  scaleRef: React.RefObject<number>
  updateRange: () => void
  waitForTextLayer: (
    pane: PaneId,
    pageNumber: number,
    timeoutMs?: number
  ) => Promise<HTMLElement | null>
  /** The search-hit overlay, reused to mark the sentence being spoken */
  setSearchHits: (hits: { pageNumber: number; rects: PageRect[] } | null) => void
}

interface ReadAloud {
  readAloud: 'closed' | 'playing' | 'paused'
  readRate: number
  setReadRate: React.Dispatch<React.SetStateAction<number>>
  readVoice: string
  setReadVoice: React.Dispatch<React.SetStateAction<string>>
  voices: SpeechSynthesisVoice[]
  /** Set by the voice picker so per-document auto-selection stops overriding it */
  voiceManualRef: React.RefObject<boolean>
  startReadAloud: () => Promise<void>
  stopReadAloud: () => void
  toggleReadPause: () => void
}

interface ReadSentence {
  pageNumber: number
  start: number
  end: number
  text: string
}

export function useReadAloud({
  pdf,
  active,
  currentPage,
  containerRef,
  layoutRef,
  pageTextsRef,
  scaleRef,
  updateRange,
  waitForTextLayer,
  setSearchHits
}: ReadAloudDeps): ReadAloud {
  const [readAloud, setReadAloud] = useState<'closed' | 'playing' | 'paused'>('closed')
  const [readRate, setReadRate] = useState(1)
  const [readVoice, setReadVoice] = useState<string>('')
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const readSessionRef = useRef<{
    sentences: ReadSentence[]
    index: number
    stopped: boolean
  } | null>(null)
  const readPrefsRef = useRef({ rate: 1, voiceURI: '' })
  readPrefsRef.current = { rate: readRate, voiceURI: readVoice }
  /** Bumped by every start, stop and unmount. `startReadAloud` awaits text
   *  extraction; anything that happens in that gap (stop, tab switch, a new
   *  read, unmount) invalidates the token, so the late continuation cannot
   *  create a session or start speaking for a reader who already moved on.
   *  The gate is a pure module so the race invariants have a test. */
  const readRunRef = useRef<ReadRunGate>({ token: 0, active })
  readRunRef.current.active = active

  useEffect(() => {
    const synth = window.speechSynthesis
    if (!synth) return
    const load = (): void => setVoices(synth.getVoices())
    load()
    synth.addEventListener('voiceschanged', load)
    return () => synth.removeEventListener('voiceschanged', load)
  }, [])

  // Default voice: match the app language when such a voice exists
  useEffect(() => {
    if (readVoice || voices.length === 0) return
    const wanted = voicePrefixes(getLanguage())
    const match = voices.find((v) => wanted.some((p) => v.lang.toLowerCase().startsWith(p)))
    setReadVoice((match ?? voices.find((v) => v.default) ?? voices[0]).voiceURI)
  }, [voices, readVoice])

  // A stored voiceURI the OS no longer offers (a removed language pack) would
  // leave the picker blank and every utterance on the engine default. Clear it
  // so the effect above can choose again.
  useEffect(() => {
    if (!readVoice || voices.length === 0) return
    if (!voices.some((v) => v.voiceURI === readVoice)) setReadVoice('')
  }, [voices, readVoice])

  /** The user picked a voice by hand — stop auto-selecting per document */
  const voiceManualRef = useRef(false)

  /** Best available voice for a language ("Natural" Windows voices first) */
  const pickVoiceFor = useCallback(
    (lang: 'nb' | 'en' | 'tr'): SpeechSynthesisVoice | null => {
      const prefixes = voicePrefixes(lang)
      const candidates = voices.filter((v) =>
        prefixes.some((p) => v.lang.toLowerCase().startsWith(p))
      )
      if (candidates.length === 0) return null
      return candidates.find((v) => /natural/i.test(v.name)) ?? candidates[0]
    },
    [voices]
  )

  /** Follow the spoken sentence: highlight it and keep it comfortably in view.
   *  Takes the session it belongs to, not just the sentence: a delayed text
   *  layer can arrive after a stop or a new start, and must not scroll or
   *  highlight into the session that replaced it. */
  const highlightSentence = useCallback(
    async (session: { stopped: boolean }, s: ReadSentence) => {
      if (!sameReadSession(readSessionRef.current, session) || session.stopped) return
      const el = containerRef.current
      const lay = layoutRef.current
      const texts = pageTextsRef.current
      if (!el || !lay || !texts) return
      const pageTop = lay.tops[s.pageNumber - 1]
      if (Math.abs(el.scrollTop - pageTop) > el.clientHeight * 2) {
        el.scrollTop = Math.max(0, pageTop - 8)
        updateRange()
      }
      const pageEl = await waitForTextLayer('a', s.pageNumber)
      if (!pageEl || !sameReadSession(readSessionRef.current, session) || session.stopped) return
      const rects = resolveMatchRects(
        pageEl,
        texts[s.pageNumber - 1],
        { start: s.start, end: s.end },
        scaleRef.current
      )
      if (!rects || rects.length === 0) return
      setSearchHits({ pageNumber: s.pageNumber, rects })
      const lay2 = layoutRef.current
      if (!lay2) return
      const y = lay2.tops[s.pageNumber - 1] + rects[0].y * scaleRef.current
      const viewTop = el.scrollTop
      if (y < viewTop + 70 || y > viewTop + el.clientHeight - 150) {
        el.scrollTo({ top: Math.max(0, y - el.clientHeight * 0.3), behavior: 'smooth' })
      }
    },
    [updateRange, waitForTextLayer]
  )

  const speakFrom = useCallback(
    (index: number) => {
      const session = readSessionRef.current
      const synth = window.speechSynthesis
      if (!session || session.stopped || !synth) return
      if (index >= session.sentences.length) {
        session.stopped = true
        readSessionRef.current = null
        setReadAloud('closed')
        setSearchHits(null)
        return
      }
      session.index = index
      const s = session.sentences[index]
      const utterance = new SpeechSynthesisUtterance(s.text)
      utterance.rate = readPrefsRef.current.rate
      const voice = synth.getVoices().find((v) => v.voiceURI === readPrefsRef.current.voiceURI)
      if (voice) utterance.voice = voice
      utterance.onstart = () => {
        if (
          sameReadSession(readSessionRef.current, session) &&
          !session.stopped &&
          session.index === index
        )
          void highlightSentence(session, s)
      }
      utterance.onend = () => {
        if (sameReadSession(readSessionRef.current, session) && !session.stopped) speakFrom(index + 1)
      }
      utterance.onerror = (event) => {
        if (!sameReadSession(readSessionRef.current, session) || session.stopped) return
        // A stop/next action reports itself as interrupted or canceled; those
        // are not engine failures. Anything else (a voice that vanished, a
        // synthesis error) would otherwise race through the rest of the
        // document in silence — stop and show the closed state instead.
        const error = (event as SpeechSynthesisErrorEvent).error
        if (error === 'interrupted' || error === 'canceled') return
        session.stopped = true
        readSessionRef.current = null
        synth.cancel()
        setReadAloud('closed')
        setSearchHits(null)
      }
      synth.speak(utterance)
    },
    [highlightSentence]
  )

  /** Split page texts into sentences with char offsets (from a given page) */
  const buildSentences = useCallback((texts: PageText[], fromPage: number): ReadSentence[] => {
    const out: ReadSentence[] = []
    for (let p = fromPage - 1; p < texts.length; p++) {
      const text = texts[p].text
      const regex = /[^.!?\n]+[.!?]*[\s]*/g
      let match: RegExpExecArray | null
      while ((match = regex.exec(text)) !== null) {
        const raw = match[0]
        const trimmed = raw.trim()
        if (trimmed.length < 2) continue
        const leading = raw.indexOf(trimmed[0])
        out.push({
          pageNumber: p + 1,
          start: match.index + leading,
          end: match.index + leading + trimmed.length,
          text: trimmed
        })
      }
    }
    return out
  }, [])

  const stopReadAloud = useCallback(() => {
    // Invalidate any start still waiting for text, then stop the live session.
    invalidateReadRun(readRunRef.current)
    const session = readSessionRef.current
    if (session) session.stopped = true
    readSessionRef.current = null
    window.speechSynthesis?.cancel()
    setReadAloud('closed')
    setSearchHits(null)
  }, [])

  const startReadAloud = useCallback(async () => {
    if (!pdf || !window.speechSynthesis) return
    const token = beginReadRun(readRunRef.current)
    // A restart while a session is still speaking: mark the old one dead
    // BEFORE cancel(), so the cancellation's own onend cannot advance it
    // during the extraction below.
    const previous = readSessionRef.current
    if (previous) previous.stopped = true
    readSessionRef.current = null
    window.speechSynthesis.cancel()
    let texts: PageText[]
    try {
      texts = (pageTextsRef.current ??= await buildPageTexts(pdf))
    } catch {
      // Extraction failed (a broken file): stay closed rather than start a
      // session with no sentences and an unhandled rejection.
      return
    }
    // Stop, a tab switch, a second start or unmount while extraction ran:
    // that reader is gone, so this continuation must not start a session.
    if (!readRunIsCurrent(readRunRef.current, token)) return
    const sentences = buildSentences(texts, currentPage)
    if (sentences.length === 0) {
      // Nothing readable from this page (a scan before OCR has run, say):
      // do not leave a playing bar with no session behind it.
      setReadAloud('closed')
      setSearchHits(null)
      return
    }
    // Read English papers with an English voice even when the UI is Norwegian
    // (and vice versa) — unless the user picked a voice themselves
    if (!voiceManualRef.current) {
      const voice = pickVoiceFor(detectDocLanguage(texts))
      if (voice) {
        setReadVoice(voice.voiceURI)
        readPrefsRef.current.voiceURI = voice.voiceURI
      }
    }
    readSessionRef.current = { sentences, index: 0, stopped: false }
    setReadAloud('playing')
    speakFrom(0)
  }, [pdf, currentPage, buildSentences, speakFrom, pickVoiceFor])

  const toggleReadPause = useCallback(() => {
    const synth = window.speechSynthesis
    if (!synth) return
    // Side effects stay outside the state updater: React may invoke an updater
    // twice (StrictMode), which would call pause()/resume() twice.
    if (readAloud === 'playing') {
      synth.pause()
      setReadAloud('paused')
    } else if (readAloud === 'paused') {
      synth.resume()
      setReadAloud('playing')
    }
  }, [readAloud])

  // Never keep speaking from a background tab / after close — and invalidate a
  // start still waiting for text, which has no session to stop yet.
  useEffect(() => {
    if (active) return
    invalidateReadRun(readRunRef.current)
    if (readSessionRef.current) stopReadAloud()
  }, [active, stopReadAloud])
  // Unmount: cancel speech AND mark the session dead, so a queued onend cannot
  // call speakFrom into an unmounted component. A start mid-extraction is
  // invalidated the same way.
  useEffect(
    () => () => {
      invalidateReadRun(readRunRef.current)
      const session = readSessionRef.current
      if (session) session.stopped = true
      readSessionRef.current = null
      window.speechSynthesis?.cancel()
    },
    []
  )

  return {
    readAloud,
    readRate,
    setReadRate,
    readVoice,
    setReadVoice,
    voices,
    voiceManualRef,
    startReadAloud,
    stopReadAloud,
    toggleReadPause
  }
}
