import { useEffect, useState } from "react"
import type { CodeHeaderProps, SyntaxHighlighterProps } from "@assistant-ui/react-markdown"
import { Check, Copy } from "lucide-react"
import type { BundledLanguage, Highlighter, ThemedToken } from "shiki"

export function CodeHeader({ language, code }: CodeHeaderProps) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="flex items-center justify-between rounded-t-lg border border-b-0 border-border/60 bg-muted/60 px-4 py-1 font-mono text-[10px] text-muted-foreground">
      <span>{language && language !== "unknown" ? language : "code"}</span>
      <button
        type="button"
        onClick={copy}
        className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:text-foreground"
      >
        {copied ? <Check size={11} /> : <Copy size={11} />}
        {copied ? "Copied" : "Copy code"}
      </button>
    </div>
  )
}

const THEMES = { light: "github-light-high-contrast", dark: "github-dark-high-contrast" } as const

// Loaded with the first code block, then one file per language. The JavaScript
// engine spares the download of Shiki's default one, in WebAssembly.
let shiki: Promise<{ highlighter: Highlighter; languages: object }> | undefined

async function loadShiki() {
  const [{ createHighlighter, bundledLanguages }, { createJavaScriptRegexEngine }] = await Promise.all([
    import("shiki"),
    import("shiki/engine/javascript"),
  ])
  const engine = createJavaScriptRegexEngine({ forgiving: true })
  const highlighter = await createHighlighter({ themes: Object.values(THEMES), langs: [], engine })
  return { highlighter, languages: bundledLanguages }
}

async function highlight(code: string, language: string): Promise<ThemedToken[][] | null> {
  const { highlighter, languages } = await (shiki ??= loadShiki())
  if (!Object.hasOwn(languages, language)) return null
  await highlighter.loadLanguage(language as BundledLanguage)
  return highlighter.codeToTokens(code, {
    lang: language as BundledLanguage,
    themes: THEMES,
    defaultColor: false,
  }).tokens
}

/** Plain text until the colours are ready, and for languages Shiki does not know. */
export function SyntaxHighlighter({ language, code: source }: SyntaxHighlighterProps) {
  const code = source.trimEnd()
  const [result, setResult] = useState<{ code: string; lines: ThemedToken[][] } | null>(null)

  useEffect(() => {
    let current = true
    highlight(code, language)
      .then((lines) => current && setResult(lines && { code, lines }))
      .catch(() => {}) // the plain text stays
    return () => {
      current = false
    }
  }, [code, language])

  return (
    // Not the `Pre` and `Code` from the props: those are memoized by Markdown node
    // and would keep the uncoloured text.
    <pre
      tabIndex={0}
      className="mb-3 overflow-x-auto rounded-b-lg border border-border/60 bg-card px-4 py-3 leading-5 last:mb-0"
    >
      {/* The theme's "mono" is Inter; code needs fixed widths. */}
      <code className="text-xs [font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace]">
        {result?.code === code
          ? result.lines.map((line, i) => (
              <span key={i}>
                {line.map((token, j) => (
                  <span key={j} className="shiki-token" style={token.htmlStyle as React.CSSProperties}>
                    {token.content}
                  </span>
                ))}
                {"\n"}
              </span>
            ))
          : code}
      </code>
    </pre>
  )
}
