import { MarkdownTextPrimitive, unstable_memoizeMarkdownComponents as memoize } from "@assistant-ui/react-markdown"
import remarkGfm from "remark-gfm"
import { CodeHeader, SyntaxHighlighter } from "./CodeBlock"

const components = memoize({
  p: (props) => <p className="mb-3 last:mb-0" {...props} />,
  h1: (props) => <h1 className="text-xl font-semibold mt-5 mb-2" {...props} />,
  h2: (props) => <h2 className="text-lg font-semibold mt-4 mb-2" {...props} />,
  h3: (props) => <h3 className="text-base font-semibold mt-3 mb-1" {...props} />,
  ul: (props) => <ul className="list-disc pl-5 mb-3 space-y-1" {...props} />,
  ol: (props) => <ol className="list-decimal pl-5 mb-3 space-y-1" {...props} />,
  li: (props) => <li className="leading-7" {...props} />,
  // Inline only: blocks go through SyntaxHighlighter.
  code: (props) => (
    <code className="bg-muted/60 border border-border/50 rounded px-1.5 py-0.5 font-mono text-xs" {...props} />
  ),
  blockquote: (props) => (
    <blockquote className="border-l-2 border-[#2a9d8f]/50 pl-4 text-foreground/70 italic mb-3" {...props} />
  ),
  a: (props) => (
    <a
      target="_blank"
      rel="noopener noreferrer"
      className="text-[#2a9d8f] underline underline-offset-2 hover:text-[#2a9d8f]/80"
      {...props}
    />
  ),
  hr: (props) => <hr className="border-border/40 my-4" {...props} />,
  table: (props) => (
    <div className="overflow-x-auto mb-3">
      <table className="w-full text-sm border-collapse" {...props} />
    </div>
  ),
  th: (props) => (
    <th className="border border-border/60 px-3 py-2 bg-muted/40 font-semibold text-left" {...props} />
  ),
  td: (props) => <td className="border border-border/60 px-3 py-2" {...props} />,
  CodeHeader,
  SyntaxHighlighter,
})

const remarkPlugins = [remarkGfm]

/** The text of the surrounding message part, as Markdown. */
export function MarkdownText() {
  return <MarkdownTextPrimitive remarkPlugins={remarkPlugins} components={components} />
}
