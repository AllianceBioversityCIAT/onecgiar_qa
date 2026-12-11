/** `attachment; filename="result-123-qa-comments.csv"` → `result-123-qa-comments.csv`. */
export function fileNameFrom(disposition: string | null, fallback: string): string {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition ?? '');
  const name = match?.[1]?.trim();
  if (!name) return fallback;
  try {
    return decodeURIComponent(name).replace(/[\\/]/g, '_');
  } catch {
    return name.replace(/[\\/]/g, '_');
  }
}

/** Hands a file to the browser through a short-lived object URL (the API needs the bearer, so a plain link cannot fetch it). */
export function saveBlob(document: Document, blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Give the browser a tick to start the download before the URL goes away.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
