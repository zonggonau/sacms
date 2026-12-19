"use client"

import { useEffect, useState } from "react"
import { CheckCircle2, Circle, Loader2 } from "lucide-react"

// The shape the public content API really returns (meta shortened), see
// src/app/api/public/[tenant]/content/[contentType]/route.ts.
const REQUEST = `GET /api/public/kopi/content/articles
x-api-key: $SACMS_API_KEY`

const RESPONSE = `{
  "data": [
    {
      "title": "Panen raya Arabika",
      "slug": "panen-raya-arabika",
      "locale": "id",
      "status": "PUBLISHED"
    }
  ],
  "meta": {
    "pagination": { "page": 1, "total": 1 }
  }
}`

type Phase = "request" | "sending" | "response" | "done"

const STATUS: Record<Phase, string> = {
  request: "Menulis permintaan",
  sending: "Mengirim ke SaCMS",
  response: "Menerima jawaban",
  done: "Jawaban diterima",
}

/** Types the request, "sends" it, then types the response, over and over. */
function useApiDemo() {
  // Starts complete, so the server HTML and reduced-motion visitors get the full example.
  const [state, setState] = useState({ phase: "done" as Phase, request: REQUEST.length, response: RESPONSE.length })

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    let cancelled = false
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

    async function run() {
      await sleep(1800)
      while (!cancelled) {
        while (document.hidden && !cancelled) await sleep(500)
        for (let i = 0; i <= REQUEST.length && !cancelled; i += 2) {
          setState({ phase: "request", request: i, response: 0 })
          await sleep(40)
        }
        if (cancelled) return
        setState({ phase: "sending", request: REQUEST.length, response: 0 })
        await sleep(900)
        for (let i = 0; i <= RESPONSE.length && !cancelled; i += 6) {
          setState({ phase: "response", request: REQUEST.length, response: i })
          await sleep(36)
        }
        if (cancelled) return
        setState({ phase: "done", request: REQUEST.length, response: RESPONSE.length })
        await sleep(4000)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [])

  return state
}

/* eslint-disable no-restricted-syntax -- The terminal is dark in both themes
 * so its syntax colours keep their contrast. */
function colorize(line: string) {
  const header = line.match(/^(GET|x-api-key:)(.*)$/)
  if (header) {
    return (
      <>
        <span className="text-sky-300">{header[1]}</span>
        <span className="text-zinc-100">{header[2]}</span>
      </>
    )
  }
  const pair = line.match(/^(\s*)("[^"]*"?)(:?)(.*)$/)
  if (pair) {
    return (
      <>
        {pair[1]}
        <span className="text-violet-300">{pair[2]}</span>
        <span className="text-zinc-400">{pair[3]}</span>
        <span className="text-emerald-300">{pair[4]}</span>
      </>
    )
  }
  return <span className="text-zinc-300">{line}</span>
}

/** The full text is laid out invisibly, so the box never changes size while typing. */
function TypedCode({ text, length, typing }: { text: string; length: number; typing: boolean }) {
  const lines = text.slice(0, length).split("\n")
  return (
    <div className="grid overflow-x-auto px-5 py-4 font-mono text-[12.5px] sm:text-[13px] leading-relaxed">
      <pre className="invisible col-start-1 row-start-1">{text}</pre>
      <pre className="col-start-1 row-start-1">
        {lines.map((line, i) => (
          <span key={i}>
            {colorize(line)}
            {typing && i === lines.length - 1 && <span className="ml-0.5 inline-block h-[1em] w-[2px] animate-pulse bg-primary align-middle" />}
            {"\n"}
          </span>
        ))}
      </pre>
    </div>
  )
}

export function ApiDemo() {
  const { phase, request, response } = useApiDemo()

  return (
    <div className="relative min-w-0">
      <div aria-hidden className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-primary/15 blur-2xl" />
      <p className="sr-only">
        Contoh: website meminta daftar artikel lewat REST API, lalu SaCMS menjawab dengan data JSON berisi judul, slug, bahasa, dan status artikel.
      </p>
      <div aria-hidden className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900 px-4 py-3">
          <div className="flex gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-red-400/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
          </div>
          <span className="text-xs font-medium text-zinc-400">REST API</span>
        </div>

        <TypedCode text={REQUEST} length={request} typing={phase === "request"} />

        <div className="flex h-11 items-center gap-2 border-y border-zinc-800 bg-zinc-900/70 px-5 text-xs font-medium text-zinc-300">
          {phase === "sending" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
          ) : phase === "done" ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Circle className="h-3.5 w-3.5 animate-pulse fill-current text-zinc-500" />
          )}
          {STATUS[phase]}
          {phase === "done" && (
            <span className="ml-auto rounded-full border border-emerald-500/40 px-2 py-0.5 text-[11px] text-emerald-300">200 OK</span>
          )}
        </div>

        <TypedCode text={RESPONSE} length={response} typing={phase === "response"} />
      </div>
    </div>
  )
}
/* eslint-enable no-restricted-syntax */
