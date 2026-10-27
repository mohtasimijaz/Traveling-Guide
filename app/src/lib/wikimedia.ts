/**
 * Free, openly licensed photos for landmarks via Wikidata's "image" property (P18),
 * served from Wikimedia Commons. Only places with a wikidata tag get one.
 */

export function wikidataEntityUrl(qid: string): string {
  return `https://www.wikidata.org/wiki/Special:EntityData/${encodeURIComponent(qid)}.json`;
}

export function commonsFileUrl(fileName: string, width = 1000): string {
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName.replace(/ /g, '_'))}?width=${width}`;
}

/** Pulls the P18 image file name out of a Wikidata entity JSON response. */
export function imageFromEntity(json: unknown, qid: string): string | null {
  const entity = (json as any)?.entities?.[qid];
  const value = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  return typeof value === 'string' && value.length > 0 && value.length < 300 ? value : null;
}
