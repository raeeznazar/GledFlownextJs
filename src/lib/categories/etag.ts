const ETAG_TOKEN = /\s*(\*|(?:W\/)?"[^"]*")\s*(?:,|$)/y;

/**
 * Parses an If-None-Match header into opaque entity tags (weak `W/` prefix stripped, quotes
 * kept). `*` is returned as-is. Malformed fragments are skipped rather than failing the request.
 */
export function parseIfNoneMatch(header: string | null): string[] {
  if (!header) {
    return [];
  }
  const tags: string[] = [];
  let index = 0;
  while (index < header.length) {
    ETAG_TOKEN.lastIndex = index;
    const match = ETAG_TOKEN.exec(header);
    if (match?.[1]) {
      tags.push(match[1].startsWith('W/') ? match[1].slice(2) : match[1]);
      index = ETAG_TOKEN.lastIndex;
    } else {
      // Skip to the next comma and carry on.
      const comma = header.indexOf(',', index);
      if (comma === -1) {
        break;
      }
      index = comma + 1;
    }
  }
  return tags;
}

/** RFC 9110 weak comparison: true when the client's cached representation is current. */
export function ifNoneMatchHit(header: string | null, currentEtag: string): boolean {
  const tags = parseIfNoneMatch(header);
  return tags.includes('*') || tags.includes(currentEtag);
}
