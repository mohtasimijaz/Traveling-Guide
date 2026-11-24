/** A whole phrase typed twice in a row ("Civic Center Bahria Town Civic Center Bahria Town"). */
function undouble(part: string): string {
  const words = part.split(/\s+/);
  if (words.length >= 2 && words.length % 2 === 0) {
    const half = words.length / 2;
    const a = words.slice(0, half).join(' ');
    if (a.toLowerCase() === words.slice(half).join(' ').toLowerCase()) return a;
  }
  return part;
}

/**
 * Tidies an address for display: removes empty pieces (",,"), phrases typed twice and pieces that
 * repeat an earlier one. The stored address is left as it is.
 */
export function cleanAddress(address: string | undefined | null): string {
  if (!address) return '';
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of address.split(',')) {
    const part = undouble(raw.replace(/\s+/g, ' ').trim());
    const key = part.toLowerCase();
    if (!part || seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  return out.join(', ');
}
