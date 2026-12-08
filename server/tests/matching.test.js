import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { scoreCandidatePair } from '../src/agents/tools/searchCandidates.js';
import { selectBestEntropyFeature } from '../src/agents/investigation.agent.js';
import {
  normalizeVisionPayload,
  visionOutputSchema,
  EVIDENCE_SOURCES,
  REPORT_CATEGORIES,
} from '../src/schemas/agent.schema.js';

describe('Matching & Adaptive Questioning', () => {
  it('supports found-before-lost-report and flags hard contradictions rather than hiding them', () => {
    const now = Date.now();
    const lost = {
      _id: 'lost1',
      category: 'electronics',
      title: 'Black wireless earbuds case',
      description: 'Lost near NIAT Innovation Hub',
      location: 'innovation hub',
      occurredAt: new Date(now - 2 * 3600 * 1000),
      occurredAtUncertaintyHours: 2,
      publicAttributes: {
        brand: 'SoundCore',
        primaryColor: 'black',
        extractedTags: ['earbuds', 'case'],
        distinguishingMarks: [],
      },
    };

    const matchingFound = {
      _id: 'found1',
      category: 'electronics',
      title: 'Earbuds charging case',
      description: 'Found on workbench in NIAT Innovation Hub',
      location: 'NIAT Innovation Hub',
      occurredAt: new Date(now - 5 * 3600 * 1000), // found before lost report creation
      occurredAtUncertaintyHours: 2,
      publicAttributes: {
        brand: 'SoundCore',
        primaryColor: 'black',
        extractedTags: ['earbuds', 'charging', 'case'],
        distinguishingMarks: ['scuff on hinge'],
      },
    };

    const contradictingFound = {
      _id: 'found2',
      category: 'electronics',
      title: 'Earbuds charging case',
      description: 'Found in NIAT Innovation Hub',
      location: 'NIAT Innovation Hub',
      occurredAt: new Date(now - 4 * 3600 * 1000),
      occurredAtUncertaintyHours: 2,
      publicAttributes: {
        brand: 'Apple',
        primaryColor: 'white',
        extractedTags: ['earbuds', 'case'],
        distinguishingMarks: [],
      },
    };

    const goodScore = scoreCandidatePair(lost, matchingFound);
    const badScore = scoreCandidatePair(lost, contradictingFound);

    assert.equal(goodScore.contradictions.length, 0);
    assert.ok(badScore.contradictions.length >= 2);
    assert.ok(goodScore.score > badScore.score);
    assert.equal(goodScore.signals.semanticSource, 'lexical-baseline');
  });

  it('selects highest entropy-reduction feature without repeating asked features', () => {
    const candidates = [
      { publicAttributes: { primaryColor: 'black', brand: 'SoundCore', model: 'A1' } },
      { publicAttributes: { primaryColor: 'silver', brand: 'SoundCore', model: 'A1' } },
      { publicAttributes: { primaryColor: 'blue', brand: 'SoundCore', model: 'A1' } },
    ];

    const first = selectBestEntropyFeature(candidates, []);
    assert.equal(first.key, 'primaryColor');
    assert.ok(first.rawGain > 1.0);

    const second = selectBestEntropyFeature(candidates, ['primaryColor']);
    assert.notEqual(second.key, 'primaryColor');
  });

  it('normalizes recoverable Gemini wrapper objects without inventing evidence and enforces strict enums', () => {
    const recoverableRaw = {
      category: { value: 'electronics', source: 'image and user report', confidence: 'medium' },
      brand: { value: 'SoundCore', source: 'observed' },
      model: 'Liberty 4',
      primaryColor: 'black',
      secondaryColor: 'unknown',
      shape: 'pebble case',
      distinguishingMarks: 'small scuff on hinge',
      ocrText: '',
      extractedTags: ['earbuds', 'case'],
      unknownFields: [],
      provenance: {
        category: 'image and user report',
        brand: 'visual inspection',
        model: 'user report',
      },
      safeSummary: 'Matte black SoundCore charging case extracted.',
    };

    const normalized = normalizeVisionPayload(recoverableRaw);
    const parsed = visionOutputSchema.safeParse(normalized);
    assert.equal(parsed.success, true);
    assert.equal(parsed.data.category, 'electronics');
    assert.equal(parsed.data.confidence, 'medium');
    assert.deepEqual(parsed.data.distinguishingMarks, ['small scuff on hinge']);
    for (const src of Object.values(parsed.data.provenance)) {
      assert.ok(EVIDENCE_SOURCES.includes(src));
    }
    assert.ok(REPORT_CATEGORIES.includes(parsed.data.category));

    // Unrecoverable invalid category/enum must still fail Zod validation
    const badNormalized = normalizeVisionPayload({
      category: 'spaceship',
      provenance: { brand: 'medium' },
      safeSummary: 'invalid',
    });
    const badParsed = visionOutputSchema.safeParse(badNormalized);
    assert.equal(badParsed.success, false);
  });
});
