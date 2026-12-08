// NIAT fictional campus locations & proximity aliases
export const CAMPUS_LOCATION_ALIASES = {
  'niat-library': ['library', 'central library', 'reading room', 'niat library', 'study hall', 'lrc'],
  'niat-innovation-hub': ['innovation hub', 'makerspace', 'robotics lab', 'tech lab', 'incubation center', 'hub'],
  'niat-cafeteria': ['cafeteria', 'canteen', 'food court', 'mess', 'coffee kiosk', 'bistro'],
  'niat-auditorium': ['auditorium', 'main hall', 'seminar hall', 'lecture theater', 'audi'],
  'niat-academic-block-a': ['block a', 'academic block a', 'cs block', 'floor 1', 'lecture hall a'],
  'niat-academic-block-b': ['block b', 'academic block b', 'engineering block', 'lab block', 'block-b'],
  'niat-sports-complex': ['sports complex', 'gym', 'basketball court', 'badminton court', 'turf'],
  'niat-hostel-quad': ['hostel quad', 'courtyard', 'dorm quad', 'west quad', 'hostel'],
};

const ADJACENT_LOCATIONS = new Map([
  ['niat-library', ['niat-academic-block-a', 'niat-innovation-hub']],
  ['niat-innovation-hub', ['niat-library', 'niat-academic-block-b']],
  ['niat-cafeteria', ['niat-auditorium', 'niat-hostel-quad']],
  ['niat-auditorium', ['niat-cafeteria', 'niat-academic-block-a']],
  ['niat-academic-block-a', ['niat-library', 'niat-auditorium', 'niat-academic-block-b']],
  ['niat-academic-block-b', ['niat-innovation-hub', 'niat-academic-block-a']],
  ['niat-sports-complex', ['niat-hostel-quad']],
  ['niat-hostel-quad', ['niat-cafeteria', 'niat-sports-complex']],
]);

export function canonicalizeLocation(loc) {
  const raw = String(loc || '').trim().toLowerCase();
  if (!raw) return null;
  for (const [canonical, aliases] of Object.entries(CAMPUS_LOCATION_ALIASES)) {
    if (canonical === raw || aliases.some((a) => raw.includes(a))) {
      return canonical;
    }
  }
  return raw;
}

export function locationSimilarity(locA, locB) {
  const a = canonicalizeLocation(locA);
  const b = canonicalizeLocation(locB);
  if (!a || !b) return null;
  if (a === b) return 1.0;
  const adj = ADJACENT_LOCATIONS.get(a) || [];
  if (adj.includes(b)) return 0.65;
  return 0.2;
}

export function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return null;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  const raw = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.max(0, Math.min(1, (raw + 1) / 2)); // normalize cosine [-1,1] -> [0,1] or clamp
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'in', 'on', 'at', 'near', 'with', 'without', 'my', 'lost', 'found',
  'item', 'thing', 'around', 'campus', 'niat', 'yesterday', 'today', 'please', 'help', 'it', 'is', 'was',
]);

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function lexicalSimilarity(textA, textB) {
  const tokensA = new Set(tokenize(textA));
  const tokensB = new Set(tokenize(textB));
  if (tokensA.size === 0 || tokensB.size === 0) return null;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  if (union === 0) return 0;
  const jaccard = intersection / union;
  const overlapCoeff = intersection / Math.min(tokensA.size, tokensB.size);
  return Math.min(1, 0.45 * jaccard + 0.55 * overlapCoeff);
}

export function timeSimilarity(lostTime, lostUncertaintyHours, foundTime, foundUncertaintyHours) {
  if (!lostTime || !foundTime) return null;
  const lostMs = new Date(lostTime).getTime();
  const foundMs = new Date(foundTime).getTime();
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return null;
  const diffHours = Math.abs(foundMs - lostMs) / (1000 * 60 * 60);
  const tolerance = Math.max(4, (lostUncertaintyHours || 2) + (foundUncertaintyHours || 2));
  if (diffHours <= tolerance) return 1.0;
  if (diffHours <= 24) return 0.8;
  if (diffHours <= 72) return 0.55;
  if (diffHours <= 168) return 0.3;
  return 0.1;
}
