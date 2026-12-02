import { textLinks } from './text-links';

describe('textLinks (F-030: links in a reported value open)', () => {
  it('splits a value into text and http(s) links, keeping every character', () => {
    const value = 'Link: https://cgspace.cgiar.org/handle/10568/1 · Where to find it: page 3';
    const parts = textLinks(value);
    expect(parts).toEqual([
      { text: 'Link: ', href: null },
      { text: 'https://cgspace.cgiar.org/handle/10568/1', href: 'https://cgspace.cgiar.org/handle/10568/1' },
      { text: ' · Where to find it: page 3', href: null },
    ]);
    expect(parts.map((p) => p.text).join('')).toBe(value);
  });

  it('leaves the private tag and a closing sentence mark out of the link', () => {
    expect(textLinks('Link: http://example.org/a.pdf (Private)')).toEqual([
      { text: 'Link: ', href: null },
      { text: 'http://example.org/a.pdf', href: 'http://example.org/a.pdf' },
      { text: ' (Private)', href: null },
    ]);
    expect(textLinks('See https://example.org/x.').map((p) => p.href)).toEqual([null, 'https://example.org/x', null]);
    expect(textLinks('(https://example.org/y)').map((p) => p.text)).toEqual(['(', 'https://example.org/y', ')']);
  });

  it('links one entry per line in a list value', () => {
    const parts = textLinks('Link: https://a.org/1\nLink: https://b.org/2');
    expect(parts.filter((p) => p.href).map((p) => p.href)).toEqual(['https://a.org/1', 'https://b.org/2']);
  });

  it('never links another scheme, and a value without links stays one text part', () => {
    expect(textLinks('javascript:alert(1) ftp://x.org mailto:a@b.org')).toEqual([
      { text: 'javascript:alert(1) ftp://x.org mailto:a@b.org', href: null },
    ]);
    expect(textLinks('—')).toEqual([{ text: '—', href: null }]);
    expect(textLinks('')).toEqual([]);
  });
});
