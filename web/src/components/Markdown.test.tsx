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
  it('never emits executable HTML from nested or tricky input', () => {
    const cases = [
      '- item <img src=x onerror=alert(1)>',
      '> quote <img src=x onerror=alert(1)>\n\n> <div onclick="alert(1)">x</div>',
      '[<img src=x onerror=alert(1)>](https://example.com)',
      '<script>alert(1)</script>',
      '![x](javascript:alert(1))',
    ]
    // Inspect real tags only (escaped text like &lt;img onerror=…&gt; is inert).
    const SAFE = new Set(['div', 'p', 'ul', 'ol', 'li', 'blockquote', 'a', 'img', 'strong', 'em', 'code', 'pre'])
    for (const md of cases) {
      for (const [, name, attrs] of html(md).matchAll(/<([a-z0-9]+)([^>]*)>/gi)) {
        expect(SAFE.has(name.toLowerCase()), `${md}: <${name}>`).toBe(true)
        expect(attrs, md).not.toMatch(/\son\w+=/i)
        expect(attrs, md).not.toMatch(/javascript:/i)
      }
    }
    expect(html('<script>alert(1)</script>')).toContain('&lt;script&gt;')
    expect(html('- item <b>x</b>')).toContain('<li>item &lt;b&gt;x&lt;/b&gt;</li>')
    expect(html('> <b>x</b>')).toContain('<blockquote>')
  })
})
