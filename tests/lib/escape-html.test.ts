import { escapeHtml } from '../../src/lib/escape-html';

it('escapes the five HTML-significant characters', () => {
  expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});
