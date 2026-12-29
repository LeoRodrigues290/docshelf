import type { Annotation, TextAnchor } from '@/lib/db/types';

export const CONTEXT_WINDOW = 32;
const MAX_FUZZY_QUOTE_LENGTH = 400;

export interface ResolvedAnchor {
  start: number;
  end: number;
  confidence: 'exact-offset' | 'quote-context' | 'fuzzy';
}

export function createAnchorFromOffsets(
  fullText: string,
  rawStart: number,
  rawEnd: number,
): TextAnchor {
  const start = Math.max(0, Math.min(rawStart, fullText.length));
  const end = Math.max(start, Math.min(rawEnd, fullText.length));
  return {
    start,
    end,
    quote: fullText.slice(start, end),
    prefix: fullText.slice(Math.max(0, start - CONTEXT_WINDOW), start),
    suffix: fullText.slice(end, Math.min(fullText.length, end + CONTEXT_WINDOW)),
  };
}

function suffixMatchScore(actual: string, expected: string): number {
  let score = 0;
  const len = Math.min(actual.length, expected.length);
  for (let i = 1; i <= len; i++) {
    if (actual[actual.length - i] === expected[expected.length - i]) score++;
    else break;
  }
  return score;
}

function prefixMatchScore(actual: string, expected: string): number {
  let score = 0;
  const len = Math.min(actual.length, expected.length);
  for (let i = 0; i < len; i++) {
    if (actual[i] === expected[i]) score++;
    else break;
  }
  return score;
}

function normalizeWhitespaceWithMap(text: string): { normalized: string; indexMap: number[] } {
  let normalized = '';
  const indexMap: number[] = [];
  let inSpace = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      if (!inSpace && normalized.length > 0) {
        normalized += ' ';
        indexMap.push(i);
        inSpace = true;
      }
    } else {
      normalized += ch.toLowerCase();
      indexMap.push(i);
      inSpace = false;
    }
  }
  return { normalized, indexMap };
}

function trigramSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 3 || b.length < 3) return 0;
  const setA = new Set<string>();
  for (let i = 0; i <= a.length - 3; i++) setA.add(a.slice(i, i + 3));
  let hits = 0;
  let totalB = 0;
  for (let i = 0; i <= b.length - 3; i++) {
    totalB++;
    if (setA.has(b.slice(i, i + 3))) hits++;
  }
  return (2 * hits) / (setA.size + totalB);
}

export function resolveAnchor(fullText: string, anchor: TextAnchor): ResolvedAnchor | null {
  if (!anchor.quote || !fullText) return null;

  // 1. Exact offset match (verified against surrounding context when available).
  if (
    anchor.start >= 0 &&
    anchor.end <= fullText.length &&
    fullText.slice(anchor.start, anchor.end) === anchor.quote
  ) {
    const actualPrefix = fullText.slice(
      Math.max(0, anchor.start - anchor.prefix.length),
      anchor.start,
    );
    const actualSuffix = fullText.slice(
      anchor.end,
      Math.min(fullText.length, anchor.end + anchor.suffix.length),
    );
    const prefixMatches = !anchor.prefix || actualPrefix === anchor.prefix;
    const suffixMatches = !anchor.suffix || actualSuffix === anchor.suffix;
    if (prefixMatches && suffixMatches) {
      return { start: anchor.start, end: anchor.end, confidence: 'exact-offset' };
    }
  }

  // 2. Exact quote search disambiguated by surrounding context and proximity.
  const occurrences: number[] = [];
  let pos = fullText.indexOf(anchor.quote);
  while (pos !== -1) {
    occurrences.push(pos);
    pos = fullText.indexOf(anchor.quote, pos + 1);
  }

  if (occurrences.length > 0) {
    let bestPos = occurrences[0]!;
    let bestScore = -Infinity;

    for (const idx of occurrences) {
      const actualPrefix = fullText.slice(Math.max(0, idx - CONTEXT_WINDOW), idx);
      const actualSuffix = fullText.slice(
        idx + anchor.quote.length,
        Math.min(fullText.length, idx + anchor.quote.length + CONTEXT_WINDOW),
      );
      const ctxScore =
        suffixMatchScore(actualPrefix, anchor.prefix) +
        prefixMatchScore(actualSuffix, anchor.suffix);
      const distPenalty = Math.abs(idx - anchor.start) / Math.max(1, fullText.length);
      const score = ctxScore - distPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestPos = idx;
      }
    }

    return {
      start: bestPos,
      end: bestPos + anchor.quote.length,
      confidence: 'quote-context',
    };
  }

  // 3. Normalized whitespace / case-insensitive match.
  const normText = normalizeWhitespaceWithMap(fullText);
  const normQuote = normalizeWhitespaceWithMap(anchor.quote).normalized.trim();
  if (normQuote.length >= 3) {
    const normIdx = normText.normalized.indexOf(normQuote);
    if (normIdx !== -1) {
      const origStart = normText.indexMap[normIdx] ?? 0;
      const lastNormIdx = normIdx + normQuote.length - 1;
      const origEnd = (normText.indexMap[lastNormIdx] ?? origStart) + 1;
      return { start: origStart, end: origEnd, confidence: 'fuzzy' };
    }

    // 4. Local sliding-window trigram search around original offset for minor edits.
    if (normQuote.length <= MAX_FUZZY_QUOTE_LENGTH && normQuote.length >= 6) {
      const windowRadius = 600;
      const searchStart = Math.max(
        0,
        Math.min(anchor.start, normText.normalized.length) - windowRadius,
      );
      const searchEnd = Math.min(
        normText.normalized.length,
        Math.max(anchor.end, searchStart) + windowRadius,
      );
      const step = Math.max(1, Math.floor(normQuote.length / 8));
      let bestSim = 0;
      let bestStart = -1;

      for (let i = searchStart; i + normQuote.length <= searchEnd; i += step) {
        const candidate = normText.normalized.slice(i, i + normQuote.length);
        const sim = trigramSimilarity(candidate, normQuote);
        if (sim > bestSim) {
          bestSim = sim;
          bestStart = i;
        }
      }

      if (bestSim >= 0.78 && bestStart >= 0) {
        // Refine +/- step around best match.
        let refinedStart = bestStart;
        for (
          let j = Math.max(searchStart, bestStart - step);
          j <= Math.min(searchEnd - normQuote.length, bestStart + step);
          j++
        ) {
          const sim = trigramSimilarity(
            normText.normalized.slice(j, j + normQuote.length),
            normQuote,
          );
          if (sim > bestSim) {
            bestSim = sim;
            refinedStart = j;
          }
        }
        const origStart = normText.indexMap[refinedStart] ?? 0;
        const origEnd = (normText.indexMap[refinedStart + normQuote.length - 1] ?? origStart) + 1;
        return { start: origStart, end: origEnd, confidence: 'fuzzy' };
      }
    }
  }

  return null;
}

export function reanchorSectionAnnotations(
  plainText: string,
  annotations: Annotation[],
): Annotation[] {
  return annotations.map((ann) => {
    const resolved = resolveAnchor(plainText, ann.anchor);
    if (!resolved) {
      return { ...ann, status: 'orphaned' };
    }
    return {
      ...ann,
      status: 'anchored',
      anchor: createAnchorFromOffsets(plainText, resolved.start, resolved.end),
    };
  });
}
