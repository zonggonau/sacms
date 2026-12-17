import ReactMarkdown, { type Components } from "react-markdown"
import { inlineHtml, looksHtml, looksMarkdown } from "./sanitize"

// Needs the optional peer dependency react-markdown.

/** A markdown field (raw Markdown source). Raw HTML inside it is not rendered. */
export function Markdown({ source, className }: { source: unknown; className?: string }) {
  if (typeof source !== "string" || !source.trim()) return null
  return (
    <div className={className ?? "cms-markdown"}>
      <ReactMarkdown>{source}</ReactMarkdown>
    </div>
  )
}

const line = ({ children }: { children?: React.ReactNode }) => <span className="cms-line">{children}</span>
const MD: Components = {
  p: line, h1: line, h2: line, h3: line, h4: line, h5: line, h6: line, blockquote: line, pre: line,
  li: ({ children }) => <span className="cms-line cms-li">{children}</span>,
  ul: ({ children }) => <>{children}</>,
  ol: ({ children }) => <>{children}</>,
  img: () => null,
  hr: () => null,
}

/**
 * A short CMS field (textarea, or a text field that holds HTML or Markdown),
 * safe inside any parent including <p>. The SaCMS editor can store a
 * textarea as HTML ("<p>Konten&nbsp;Beranda</p>"):
 * - HTML is sanitized; each paragraph becomes <span class="cms-line">.
 * - Markdown renders with the same inline-safe elements.
 * - Plain text keeps its line breaks (style .cms-text-plain with white-space: pre-line).
 */
export function CmsText({ value, className }: { value: unknown; className?: string }) {
  const s = typeof value === "string" ? value.trim() : ""
  if (!s) return null
  const cls = className ? `cms-text ${className}` : "cms-text"
  if (looksHtml(s)) {
    const html = inlineHtml(s)
    return html ? <span className={cls} dangerouslySetInnerHTML={{ __html: html }} /> : null
  }
  if (looksMarkdown(s)) {
    return (
      <span className={cls}>
        <ReactMarkdown components={MD}>{s}</ReactMarkdown>
      </span>
    )
  }
  return <span className={`${cls} cms-text-plain`} style={{ whiteSpace: "pre-line" }}>{s}</span>
}
