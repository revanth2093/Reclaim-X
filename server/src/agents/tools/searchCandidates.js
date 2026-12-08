import { Report } from '../../models/Report.js';
import {
  cosineSimilarity,
  lexicalSimilarity,
  locationSimilarity,
  timeSimilarity,
} from '../../utils/similarity.js';

const BASE_WEIGHTS = {
  semantic: 0.45,
  attributes: 0.35,
  location: 0.1,
  time: 0.1,
};

function normAttr(val) {
  const s = String(val || '').trim().toLowerCase();
  if (!s || s === 'unknown' || s === 'n/a' || s === 'none') return null;
  return s;
}

function compareAttributes(lostReport, foundReport) {
  const lostAttrs = lostReport.publicAttributes || {};
  const foundAttrs = foundReport.publicAttributes || {};

  const checks = [];
  const contradictions = [];
  const evidenceRefs = [];

  // Category check
  if (
    lostReport.category &&
    foundReport.category &&
    lostReport.category !== 'unknown' &&
    foundReport.category !== 'unknown'
  ) {
    if (lostReport.category === foundReport.category) {
      checks.push(1.0);
      evidenceRefs.push(`category:${lostReport.category}`);
    } else {
      checks.push(0.0);
      contradictions.push(`Category mismatch (${lostReport.category} vs ${foundReport.category})`);
    }
  }

  // Color check
  const lColor = normAttr(lostAttrs.primaryColor);
  const fColor = normAttr(foundAttrs.primaryColor);
  if (lColor && fColor) {
    if (lColor === fColor || lColor.includes(fColor) || fColor.includes(lColor)) {
      checks.push(1.0);
      evidenceRefs.push(`color:${fColor}`);
    } else {
      checks.push(0.0);
      contradictions.push(`Primary color differs (reported "${lColor}" vs candidate "${fColor}")`);
    }
  }

  // Brand check
  const lBrand = normAttr(lostAttrs.brand);
  const fBrand = normAttr(foundAttrs.brand);
  if (lBrand && fBrand) {
    if (lBrand === fBrand || lBrand.includes(fBrand) || fBrand.includes(lBrand)) {
      checks.push(1.0);
      evidenceRefs.push(`brand:${fBrand}`);
    } else {
      checks.push(0.0);
      contradictions.push(`Brand differs (reported "${lBrand}" vs candidate "${fBrand}")`);
    }
  }

  // Model check
  const lModel = normAttr(lostAttrs.model);
  const fModel = normAttr(foundAttrs.model);
  if (lModel && fModel) {
    if (lModel === fModel || lModel.includes(fModel) || fModel.includes(lModel)) {
      checks.push(1.0);
      evidenceRefs.push(`model:${fModel}`);
    } else {
      checks.push(0.15);
      contradictions.push(`Model differs (reported "${lModel}" vs candidate "${fModel}")`);
    }
  }

  // Tags / marks lexical overlap
  const lTags = [
    ...(lostAttrs.extractedTags || []),
    ...(lostAttrs.distinguishingMarks || []),
    lostAttrs.shape || '',
  ]
    .filter(Boolean)
    .join(' ');
  const fTags = [
    ...(foundAttrs.extractedTags || []),
    ...(foundAttrs.distinguishingMarks || []),
    foundAttrs.shape || '',
  ]
    .filter(Boolean)
    .join(' ');

  const tagSim = lexicalSimilarity(lTags, fTags);
  if (tagSim !== null) {
    checks.push(tagSim);
    if (tagSim >= 0.35) evidenceRefs.push('tags_overlap');
  }

  if (checks.length === 0) {
    return { score: null, contradictions, evidenceRefs };
  }
  const avg = checks.reduce((a, b) => a + b, 0) / checks.length;
  return { score: avg, contradictions, evidenceRefs };
}

export function scoreCandidatePair(lostReport, foundReport) {
  // Semantic signal: use embedding cosine only when both vectors share model & dimensions
  let semanticScore = null;
  let semanticSource = 'lexical-baseline';

  const lEmb = lostReport.embedding;
  const fEmb = foundReport.embedding;
  if (
    lEmb?.model &&
    fEmb?.model &&
    lEmb.model === fEmb.model &&
    lEmb.dimensions > 0 &&
    lEmb.dimensions === fEmb.dimensions
  ) {
    semanticScore = cosineSimilarity(lEmb.vector, fEmb.vector);
    semanticSource = `embedding:${lEmb.model}`;
  } else {
    const lText = `${lostReport.title} ${lostReport.description} ${(lostReport.publicAttributes?.extractedTags || []).join(' ')}`;
    const fText = `${foundReport.title} ${foundReport.description} ${(foundReport.publicAttributes?.extractedTags || []).join(' ')}`;
    semanticScore = lexicalSimilarity(lText, fText);
  }

  const attrResult = compareAttributes(lostReport, foundReport);
  const locScore = locationSimilarity(lostReport.location, foundReport.location);
  const tScore = timeSimilarity(
    lostReport.occurredAt,
    lostReport.occurredAtUncertaintyHours,
    foundReport.occurredAt,
    foundReport.occurredAtUncertaintyHours
  );

  const signalValues = {
    semantic: semanticScore,
    attributes: attrResult.score,
    location: locScore,
    time: tScore,
  };

  let weightedSum = 0;
  let activeWeight = 0;
  for (const [key, weight] of Object.entries(BASE_WEIGHTS)) {
    if (signalValues[key] !== null && signalValues[key] !== undefined) {
      weightedSum += signalValues[key] * weight;
      activeWeight += weight;
    }
  }

  const coverage = activeWeight;
  let finalScore = activeWeight > 0 ? weightedSum / activeWeight : 0;

  // Hard contradictions prevent inflated score; still flagged transparently
  if (attrResult.contradictions.length > 0) {
    finalScore = Math.max(0, finalScore - 0.18 * attrResult.contradictions.length);
  }

  const uncertainties = [];
  if (coverage < 0.7) uncertainties.push('Sparse evidence coverage; missing comparison signals.');
  if (!normAttr(lostReport.publicAttributes?.brand) || !normAttr(foundReport.publicAttributes?.brand)) {
    uncertainties.push('Brand unconfirmed on at least one report.');
  }
  if ((foundReport.publicAttributes?.distinguishingMarks || []).length === 0) {
    uncertainties.push('No public distinguishing marks recorded yet.');
  }

  const evidenceRefs = [...attrResult.evidenceRefs];
  if (locScore !== null && locScore >= 0.65) evidenceRefs.push(`location:${foundReport.location}`);
  if (tScore !== null && tScore >= 0.8) evidenceRefs.push('time_window:aligned');

  return {
    foundReportId: foundReport._id,
    score: Number(finalScore.toFixed(3)),
    coverage: Number(coverage.toFixed(2)),
    signals: {
      semantic: semanticScore !== null ? Number(semanticScore.toFixed(3)) : null,
      attributes: attrResult.score !== null ? Number(attrResult.score.toFixed(3)) : null,
      location: locScore !== null ? Number(locScore.toFixed(3)) : null,
      time: tScore !== null ? Number(tScore.toFixed(3)) : null,
      semanticSource,
    },
    evidenceRefs,
    contradictions: attrResult.contradictions,
    uncertainties,
    category: foundReport.category,
  };
}

export async function searchCompatibleFoundCandidates(lostReport, limit = 5) {
  const allowedCategories =
    lostReport.category && lostReport.category !== 'unknown'
      ? [lostReport.category, 'unknown']
      : undefined;

  const query = {
    type: 'FOUND',
    campusId: lostReport.campusId,
    'custody.state': { $ne: 'RECOVERED' },
    state: { $nin: ['RECOVERED', 'CLOSED'] },
    userId: { $ne: lostReport.userId },
  };
  if (allowedCategories) {
    query.category = { $in: allowedCategories };
  }

  // Broad 45-day window around occurredAt (found-before-lost-report is valid)
  const baseDate = new Date(lostReport.occurredAt || Date.now());
  const windowStart = new Date(baseDate.getTime() - 14 * 24 * 60 * 60 * 1000);
  const windowEnd = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  query.occurredAt = { $gte: windowStart, $lte: windowEnd };

  const candidates = await Report.find(query).limit(40);
  const scored = candidates
    .map((found) => {
      const result = scoreCandidatePair(lostReport, found);
      return {
        ...result,
        foundReport: found,
      };
    })
    .filter((c) => c.score >= 0.25)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  const labels = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return scored.map((item, idx) => ({
    foundReportId: item.foundReportId,
    alias: `Candidate ${labels[idx] || idx + 1}`,
    score: item.score,
    coverage: item.coverage,
    signals: item.signals,
    evidenceRefs: item.evidenceRefs,
    contradictions: item.contradictions,
    uncertainties: item.uncertainties,
    // Sanitized non-secret overview — never reveals hidden marks or finder identity
    safeOverview: `${item.foundReport.category} item reported near ${item.foundReport.location}`,
    category: item.category,
  }));
}
