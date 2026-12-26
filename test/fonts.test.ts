import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGoogleFontUrl,
  filterFonts,
  GOOGLE_FONTS_CATALOG,
  mergeFontCatalogs,
  parseCustomGoogleFontInput,
  sanitizeFontFamily,
} from '../src/mods/fonts.ts';

test('sanitizeFontFamily strips unsafe characters and normalizes spaces', () => {
  assert.equal(sanitizeFontFamily('  Playfair   Display!! '), 'Playfair Display');
  assert.equal(sanitizeFontFamily('Font<script>123'), 'Fontscript123');
});

test('buildGoogleFontUrl creates valid Google Fonts CSS2 URLs', () => {
  assert.equal(
    buildGoogleFontUrl('Bebas Neue'),
    'https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap'
  );
  assert.equal(
    buildGoogleFontUrl('Montserrat'),
    'https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700;800&display=swap'
  );
});

test('filterFonts filters by category and search query', () => {
  assert.equal(filterFonts('', 'all').length, GOOGLE_FONTS_CATALOG.length);
  const serifs = filterFonts('play', 'serif');
  assert.equal(serifs.length, 1);
  assert.equal(serifs[0].family, 'Playfair Display');
});

test('parseCustomGoogleFontInput handles name, weights spec, CSS2 URL, and link tag', () => {
  const plain = parseCustomGoogleFontInput('Press Start 2P');
  assert.equal(plain?.family, 'Press Start 2P');
  assert.match(plain?.url ?? '', /family=Press\+Start\+2P/);

  const withWeights = parseCustomGoogleFontInput('Rubik:400,700');
  assert.equal(withWeights?.family, 'Rubik');
  assert.deepEqual(withWeights?.weights, [400, 700]);

  const fromUrl = parseCustomGoogleFontInput(
    'https://fonts.googleapis.com/css2?family=Silkscreen:wght@400;700&display=swap'
  );
  assert.equal(fromUrl?.family, 'Silkscreen');
  assert.deepEqual(fromUrl?.weights, [400, 700]);

  const fromTag = parseCustomGoogleFontInput(
    '<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&amp;display=swap" rel="stylesheet">'
  );
  assert.equal(fromTag?.family, 'Space Grotesk');
  assert.deepEqual(fromTag?.weights, [500, 700]);

  assert.equal(parseCustomGoogleFontInput('   '), null);
  assert.equal(parseCustomGoogleFontInput('!!!'), null);
});

test('mergeFontCatalogs puts custom fonts first and deduplicates case-insensitively', () => {
  const merged = mergeFontCatalogs([
    { family: 'Silkscreen', category: 'display', weights: [400, 700] },
    { family: 'montserrat', category: 'sans', weights: [400, 700] },
  ]);
  assert.equal(merged[0].family, 'Silkscreen');
  assert.equal(merged[0].isCustom, true);
  const montserratEntries = merged.filter((f) => f.family.toLowerCase() === 'montserrat');
  assert.equal(montserratEntries.length, 1);
  assert.equal(merged.length, GOOGLE_FONTS_CATALOG.length + 1);
});

