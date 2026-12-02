import ReactMarkdown, { type Components } from 'react-markdown'

type MdNode = { type: string; value?: string; children?: MdNode[] }

const BLOCK_PARENTS = new Set(['root', 'blockquote', 'listItem'])

/**
 * Remark plugin: raw HTML becomes literal text, so `<img onerror=…>` reads exactly as typed.
 * Block-level HTML gets its own paragraph; inline HTML stays inline.
 */
function rawHtmlAsText() {
  const walk = (node: MdNode) => {
    node.children = node.children?.map((child) => {
      if (child.type !== 'html') {
        walk(child)
        return child
      }
      const text = { type: 'text', value: child.value ?? '' }
      return BLOCK_PARENTS.has(node.type) ? { type: 'paragraph', children: [text] } : text
    })
  }
  return (tree: MdNode) => walk(tree)
}

// Links leave the app in a new tab. There is no rehype-raw, and react-markdown's default
// urlTransform drops javascript: URLs.
const components: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
}

/** Renders user Markdown (task descriptions) as safe, styled HTML. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[rawHtmlAsText]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  )
}
