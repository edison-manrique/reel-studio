export type FontCategory = 'display' | 'sans' | 'serif' | 'handwriting' | 'mono';

export interface GoogleFontEntry {
  family: string;
  category: FontCategory;
  weights: number[];
  isCustom?: boolean;
  customUrl?: string;
}

export interface ParsedFontInput {
  family: string;
  weights: number[];
  url: string;
}

export const CUSTOM_FONTS_STORAGE_KEY = 'reel-studio:custom-fonts';

export const GOOGLE_FONTS_CATALOG: ReadonlyArray<GoogleFontEntry> = [
  { family: 'Montserrat', category: 'sans', weights: [400, 600, 700, 800] },
  { family: 'Playfair Display', category: 'serif', weights: [400, 600, 700, 800] },
  { family: 'Bebas Neue', category: 'display', weights: [400] },
  { family: 'Oswald', category: 'display', weights: [400, 500, 600, 700] },
  { family: 'Poppins', category: 'sans', weights: [400, 600, 700, 800] },
  { family: 'Anton', category: 'display', weights: [400] },
  { family: 'Manrope', category: 'sans', weights: [400, 500, 600, 700, 800] },
  { family: 'Cinzel', category: 'serif', weights: [400, 600, 700, 800] },
  { family: 'Cormorant Garamond', category: 'serif', weights: [400, 600, 700] },
  { family: 'Lora', category: 'serif', weights: [400, 600, 700] },
  { family: 'Bricolage Grotesque', category: 'sans', weights: [400, 600, 700, 800] },
  { family: 'Syne', category: 'display', weights: [500, 700, 800] },
  { family: 'Archivo Black', category: 'display', weights: [400] },
  { family: 'Righteous', category: 'display', weights: [400] },
  { family: 'Bangers', category: 'display', weights: [400] },
  { family: 'Abril Fatface', category: 'display', weights: [400] },
  { family: 'Barlow Condensed', category: 'display', weights: [500, 600, 700, 800] },
  { family: 'DM Sans', category: 'sans', weights: [400, 500, 700] },
  { family: 'Plus Jakarta Sans', category: 'sans', weights: [400, 600, 700, 800] },
  { family: 'Outfit', category: 'sans', weights: [400, 600, 700, 800] },
  { family: 'Urbanist', category: 'sans', weights: [400, 600, 700, 800] },
  { family: 'Work Sans', category: 'sans', weights: [400, 600, 700] },
  { family: 'Merriweather', category: 'serif', weights: [400, 700] },
  { family: 'Fraunces', category: 'serif', weights: [400, 600, 700] },
  { family: 'Bodoni Moda', category: 'serif', weights: [400, 600, 700] },
  { family: 'Libre Baskerville', category: 'serif', weights: [400, 700] },
  { family: 'Pacifico', category: 'handwriting', weights: [400] },
  { family: 'Dancing Script', category: 'handwriting', weights: [400, 600, 700] },
  { family: 'Caveat', category: 'handwriting', weights: [400, 600, 700] },
  { family: 'Great Vibes', category: 'handwriting', weights: [400] },
  { family: 'Permanent Marker', category: 'handwriting', weights: [400] },
  { family: 'Satisfy', category: 'handwriting', weights: [400] },
  { family: 'JetBrains Mono', category: 'mono', weights: [400, 500, 600, 700] },
  { family: 'IBM Plex Mono', category: 'mono', weights: [400, 600, 700] },
  { family: 'Space Mono', category: 'mono', weights: [400, 700] },
  { family: 'Fira Code', category: 'mono', weights: [400, 600, 700] },
];

export const FONT_CATEGORY_LABELS: Record<'all' | FontCategory, string> = {
  all: 'Todas',
  display: 'Títulos',
  sans: 'Sans',
  serif: 'Serif',
  handwriting: 'Manuscritas',
  mono: 'Mono',
};

const loadedFonts = new Set<string>(['Manrope', 'JetBrains Mono']);
const pendingLoads = new Map<string, Promise<boolean>>();

export function sanitizeFontFamily(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9\s\-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

export function buildGoogleFontUrl(family: string, weights: number[] = [400, 600, 700]): string {
  const clean = sanitizeFontFamily(family);
  if (!clean) return '';
  const encodedFamily = clean.replace(/ /g, '+');
  const uniqueWeights = Array.from(new Set(weights.filter((w) => w >= 100 && w <= 900))).sort(
    (a, b) => a - b
  );
  if (uniqueWeights.length === 0) {
    return `https://fonts.googleapis.com/css2?family=${encodedFamily}&display=swap`;
  }
  const entry = GOOGLE_FONTS_CATALOG.find(
    (f) => f.family.toLowerCase() === clean.toLowerCase()
  );
  const finalWeights = entry ? entry.weights : uniqueWeights;
  if (finalWeights.length === 1 && finalWeights[0] === 400) {
    return `https://fonts.googleapis.com/css2?family=${encodedFamily}&display=swap`;
  }
  return `https://fonts.googleapis.com/css2?family=${encodedFamily}:wght@${finalWeights.join(';')}&display=swap`;
}

/**
 * Parses a custom Google Font input given as:
 *  - Plain family name: "Press Start 2P"
 *  - Family + weights: "Silkscreen:wght@400;700" or "Rubik:400,700"
 *  - Full Google Fonts CSS2 URL or <link href="..."> snippet
 */
export function parseCustomGoogleFontInput(raw: string): ParsedFontInput | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Case 1: Full URL or <link href="https://fonts.googleapis.com/css2?...">
  const urlMatch = trimmed.match(/https:\/\/fonts\.googleapis\.com\/css2\?[^"'\s>]+/i);
  if (urlMatch) {
    const rawUrl = urlMatch[0].replace(/&amp;/g, '&');
    try {
      const parsed = new URL(rawUrl);
      const familyParam = parsed.searchParams.get('family');
      if (!familyParam) return null;
      const [rawFamily, rawSpec] = familyParam.split(':');
      const family = sanitizeFontFamily(rawFamily.replace(/\+/g, ' '));
      if (!family) return null;
      const weights = parseWeightsFromSpec(rawSpec);
      return {
        family,
        weights: weights.length > 0 ? weights : [400, 700],
        url: parsed.toString(),
      };
    } catch {
      return null;
    }
  }

  // Case 2: Family name with optional weights spec (e.g. "Rubik:wght@400;700")
  if (trimmed.includes(':')) {
    const [rawFamily, rawSpec] = trimmed.split(':');
    const family = sanitizeFontFamily(rawFamily);
    if (!family) return null;
    const weights = parseWeightsFromSpec(rawSpec);
    const url = buildGoogleFontUrl(family, weights.length > 0 ? weights : [400, 600, 700]);
    return { family, weights: weights.length > 0 ? weights : [400, 600, 700], url };
  }

  // Case 3: Plain font family name (including Google Fonts URL pasted without protocol)
  const family = sanitizeFontFamily(trimmed);
  if (!family) return null;
  const weights = [400, 600, 700];
  return {
    family,
    weights,
    url: buildGoogleFontUrl(family, weights),
  };
}

function parseWeightsFromSpec(rawSpec?: string): number[] {
  if (!rawSpec) return [];
  const nums = rawSpec.match(/\b([1-9]00)\b/g);
  if (!nums) return [];
  return Array.from(new Set(nums.map((n) => Number(n)).filter((w) => w >= 100 && w <= 900))).sort(
    (a, b) => a - b
  );
}

export function loadSavedCustomFonts(): GoogleFontEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_FONTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is GoogleFontEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as GoogleFontEntry).family === 'string' &&
          sanitizeFontFamily((item as GoogleFontEntry).family).length > 0
      )
      .map((item) => ({
        family: sanitizeFontFamily(item.family),
        category: item.category || 'display',
        weights: Array.isArray(item.weights) && item.weights.length > 0 ? item.weights : [400, 700],
        isCustom: true,
        customUrl: typeof item.customUrl === 'string' ? item.customUrl : undefined,
      }));
  } catch {
    return [];
  }
}

export function saveCustomFonts(customFonts: GoogleFontEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_FONTS_STORAGE_KEY, JSON.stringify(customFonts));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeFontCatalogs(
  customFonts: ReadonlyArray<GoogleFontEntry>
): GoogleFontEntry[] {
  const seen = new Set<string>();
  const merged: GoogleFontEntry[] = [];
  for (const entry of customFonts) {
    const key = entry.family.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({ ...entry, isCustom: true });
  }
  for (const entry of GOOGLE_FONTS_CATALOG) {
    const key = entry.family.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(entry);
  }
  return merged;
}

export function isFontLoaded(family: string): boolean {
  return loadedFonts.has(sanitizeFontFamily(family));
}

export async function loadGoogleFont(
  family: string,
  weights: number[] = [400, 600, 700],
  customUrl?: string
): Promise<boolean> {
  const clean = sanitizeFontFamily(family);
  if (!clean) return false;
  if (loadedFonts.has(clean)) return true;
  if (typeof document === 'undefined') return false;

  const existing = pendingLoads.get(clean);
  if (existing) return existing;

  const url =
    customUrl && customUrl.startsWith('https://fonts.googleapis.com/css2?')
      ? customUrl
      : buildGoogleFontUrl(clean, weights);
  if (!url) return false;

  const promise = new Promise<boolean>((resolve) => {
    const linkId = `gf-${clean.toLowerCase().replace(/\s+/g, '-')}`;
    let link = document.getElementById(linkId) as HTMLLinkElement | null;

    const finalize = async (ok: boolean) => {
      if (ok && 'fonts' in document) {
        try {
          await Promise.race([
            Promise.allSettled([
              document.fonts.load(`400 32px "${clean}"`),
              document.fonts.load(`700 32px "${clean}"`),
            ]),
            new Promise((r) => setTimeout(r, 2500)),
          ]);
        } catch {
          // Non-fatal: fallback font will render on canvas
        }
        loadedFonts.add(clean);
      }
      pendingLoads.delete(clean);
      resolve(ok);
    };

    if (!link) {
      link = document.createElement('link');
      link.id = linkId;
      link.rel = 'stylesheet';
      link.crossOrigin = 'anonymous';
      link.href = url;
      link.onload = () => {
        void finalize(true);
      };
      link.onerror = () => {
        link?.remove();
        void finalize(false);
      };
      document.head.appendChild(link);
    } else {
      void finalize(true);
    }
  });

  pendingLoads.set(clean, promise);
  return promise;
}

export function getCanvasFontFallback(
  family: string,
  extraCatalog: ReadonlyArray<GoogleFontEntry> = []
): string {
  const entry =
    extraCatalog.find((f) => f.family.toLowerCase() === family.toLowerCase()) ??
    GOOGLE_FONTS_CATALOG.find((f) => f.family.toLowerCase() === family.toLowerCase());
  if (!entry) return 'sans-serif';
  switch (entry.category) {
    case 'serif':
      return 'Georgia, serif';
    case 'mono':
      return 'monospace';
    case 'handwriting':
      return 'cursive';
    default:
      return 'sans-serif';
  }
}

export function filterFonts(
  query: string,
  category: 'all' | FontCategory,
  catalog: ReadonlyArray<GoogleFontEntry> = GOOGLE_FONTS_CATALOG
): GoogleFontEntry[] {
  const q = query.trim().toLowerCase();
  return catalog.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false;
    if (q && !entry.family.toLowerCase().includes(q)) return false;
    return true;
  });
}
