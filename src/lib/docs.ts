const DOCS_HOSTS = ['docs.edificioelite.com'];

export function sanitizeDocsPath(value: string | null): string {
  if (!value) return '/';
  if (!value.startsWith('/')) return '/';
  if (value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

export function docsNextFromSearch(search: string): string | null {
  const next = new URLSearchParams(search).get('next');
  if (!next) return null;
  try {
    const url = new URL(next);
    if (!DOCS_HOSTS.includes(url.hostname)) return null;
    return `${url.pathname}${url.search}${url.hash}` || '/';
  } catch {
    return next.startsWith('/') && !next.startsWith('//') ? next : null;
  }
}
