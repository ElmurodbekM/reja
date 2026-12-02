import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from './Markdown'

const html = (md: string) => renderToStaticMarkup(<Markdown>{md}</Markdown>)

describe('Markdown', () => {
  it('renders block-level raw HTML as a paragraph of literal text', () => {
    const out = html('<img src=x onerror="window.__xss=1">')
    expect(out).not.toContain('<img')
    expect(out).toContain('<p>&lt;img src=x onerror=&quot;window.__xss=1&quot;&gt;</p>')
  })
  it('keeps inline raw HTML as text inside its paragraph', () => {
    expect(html('a <b>b</b> **c**')).toContain('<p>a &lt;b&gt;b&lt;/b&gt; <strong>c</strong></p>')
  })
  it('drops javascript: links and opens others in a new tab', () => {
    expect(html('[x](javascript:alert(1))')).not.toContain('javascript:')
    expect(html('[x](https://example.com)')).toContain('href="https://example.com" target="_blank" rel="noopener noreferrer"')
  })
})
