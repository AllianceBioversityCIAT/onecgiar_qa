/**
 * F-030 (QA Lead, 2-dic-2026): a reported value read as text, cut into plain parts and `http(s)` links, so the page
 * can draw each link as an anchor that opens in a new tab (evidence links above all). Joining every part's `text`
 * gives the value back unchanged. Only `http://` and `https://` are links: any other scheme stays text.
 */
export interface TextPart {
  readonly text: string;
  /** The link target, or null for plain text. */
  readonly href: string | null;
}

/** A URL runs to the next space (a no-break space included, so "(Private)" stays out of it). */
const URL = /https?:\/\/[^\s<>"]+/gi;
/** Sentence marks a URL rarely ends with: left as text after it. */
const TRAILING = /[.,;:!?'"]+$/;

/** Drops a closing mark the URL does not hold: trailing punctuation, or a ")" with no "(" inside the URL. */
function trimUrl(raw: string): string {
  let url = raw.replace(TRAILING, '');
  while (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) {
    url = url.slice(0, -1).replace(TRAILING, '');
  }
  return url;
}

export function textLinks(value: string): readonly TextPart[] {
  const parts: TextPart[] = [];
  const push = (text: string, href: string | null) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (!href && last && !last.href) parts[parts.length - 1] = { text: last.text + text, href: null };
    else parts.push({ text, href });
  };
  let at = 0;
  for (const match of value.matchAll(URL)) {
    const url = trimUrl(match[0]);
    const start = match.index ?? 0;
    push(value.slice(at, start), null);
    push(url, url);
    at = start + url.length;
  }
  push(value.slice(at), null);
  return parts;
}
