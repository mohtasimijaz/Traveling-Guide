/**
 * Free, openly licensed photos for landmarks via Wikidata's "image" property (P18), from Wikimedia
 * Commons. Only places with a wikidata tag get one.
 *
 * Photos are loaded from Wikimedia's file server (upload.wikimedia.org), never from the Commons page
 * address (commons.wikimedia.org): some networks in Pakistan block that address, and then every photo
 * linked through it stays blank.
 */
import { md5 } from './md5';

const FILE_SERVER = 'https://upload.wikimedia.org/wikipedia/commons';

export function wikidataEntityUrl(qid: string): string {
  return `https://www.wikidata.org/wiki/Special:EntityData/${encodeURIComponent(qid)}.json`;
}

/** Wikimedia's own form of a file name: underscores for spaces and a capital first letter. */
export function normaliseFileName(name: string): string {
  const n = name.trim().replace(/ /g, '_');
  return n.charAt(0).toUpperCase() + n.slice(1);
}

function filePath(name: string): { path: string; encoded: string } {
  const n = normaliseFileName(name);
  const h = md5(n);
  const encoded = encodeURIComponent(n);
  return { path: `${h[0]}/${h.slice(0, 2)}/${encoded}`, encoded };
}

/**
 * A Commons photo resized by Wikimedia, from the file server. Wikimedia only serves a few fixed widths
 * (330, 500, 960, 1280), so `width` should be one of those.
 */
export function commonsFileUrl(fileName: string, width = 960): string {
  const { path, encoded } = filePath(fileName);
  // Drawings and TIFFs are served as PNG/JPEG thumbnails.
  const suffix = /\.svg$/i.test(fileName) ? '.png' : /\.tiff?$/i.test(fileName) ? '.jpg' : '';
  return `${FILE_SERVER}/thumb/${path}/${width}px-${encoded}${suffix}`;
}

/** The original Commons file, from the file server (for photos smaller than the resized width). */
export function commonsOriginalUrl(fileName: string): string {
  return `${FILE_SERVER}/${filePath(fileName).path}`;
}

/** The Commons file name a photo link points to, from either address, or null for other links. */
export function commonsFileNameFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname === 'commons.wikimedia.org') {
      const m = /\/wiki\/Special:FilePath\/(.+)$/.exec(u.pathname);
      return m ? normaliseFileName(decodeURIComponent(m[1])) : null;
    }
    if (u.hostname === 'upload.wikimedia.org') {
      const m = /\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(u.pathname);
      return m ? normaliseFileName(decodeURIComponent(m[1])) : null;
    }
  } catch {
    // Not a valid link.
  }
  return null;
}

/**
 * Where to load a photo from, best first. Wikimedia photos come from the file server: the resized
 * copy, then the original (a photo smaller than the resized width has no resized copy). Other photos
 * load from their own link.
 */
export function photoUrlsFor(url: string): string[] {
  const file = commonsFileNameFromUrl(url);
  return file ? [commonsFileUrl(file), commonsOriginalUrl(file)] : [url];
}

/** Pulls the P18 image file name out of a Wikidata entity JSON response. */
export function imageFromEntity(json: unknown, qid: string): string | null {
  const entity = (json as any)?.entities?.[qid];
  const value = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  return typeof value === 'string' && value.length > 0 && value.length < 300 ? value : null;
}
