import { Report } from '../models/Report.js';
import { generateStructuredJson } from '../config/gemini.js';
import { AGENT_PROMPTS } from './prompts/agentPrompts.js';
import {
  investigationActionSchema,
  investigationResponseSchema,
  normalizeGenericAgentPayload,
} from '../schemas/agent.schema.js';

const FEATURE_SPECS = [
  {
    key: 'primaryColor',
    sensitivity: 0.1,
    question: 'What is the primary color or finish of the item you lost?',
    extract: (r) => normalizeFeatureVal(r.publicAttributes?.primaryColor),
  },
  {
    key: 'brand',
    sensitivity: 0.15,
    question: 'What brand or manufacturer name appears on the item?',
    extract: (r) => normalizeFeatureVal(r.publicAttributes?.brand),
  },
  {
    key: 'model',
    sensitivity: 0.2,
    question: 'Do you recall the specific model name or size/edition of the item?',
    extract: (r) => normalizeFeatureVal(r.publicAttributes?.model),
  },
  {
    key: 'distinguishing_mark',
    sensitivity: 0.25,
    question: 'Are there any visible stickers, scratches, case details, keychains, or surface marks on the item?',
    extract: (r) => {
      const marks = r.publicAttributes?.distinguishingMarks || [];
      return marks.length > 0 ? marks[0].toLowerCase().slice(0, 24) : 'unknown';
    },
  },
  {
    key: 'shape_material',
    sensitivity: 0.15,
    question: 'How would you describe the item material, texture, or protective sleeve/case?',
    extract: (r) => normalizeFeatureVal(r.publicAttributes?.shape),
  },
];

function normalizeFeatureVal(v) {
  const s = String(v || '').trim().toLowerCase();
  return !s || s === 'unknown' || s === 'none' ? 'unknown' : s;
}

function entropy(counts) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total <= 1) return 0;
  let h = 0;
  for (const c of Object.values(counts)) {
    if (c > 0) {
      const p = c / total;
      h -= p * Math.log2(p);
    }
  }
  return h;
}

// Expected entropy reduction: H_before - sum(p_group * H_group)
export function selectBestEntropyFeature(candidateReports, alreadyAsked = []) {
  if (!candidateReports || candidateReports.length === 0) return null;
  const n = candidateReports.length;
  const hBefore = Math.log2(Math.max(1, n));

  let best = null;
  for (const spec of FEATURE_SPECS) {
    if (alreadyAsked.includes(spec.key)) continue;

    const groups = {};
    let missingCount = 0;
    for (const rep of candidateReports) {
      const val = spec.extract(rep);
      if (val === 'unknown') missingCount += 1;
      groups[val] = (groups[val] || 0) + 1;
    }

    // Equal-prior partition entropy
    let hAfter = 0;
    for (const count of Object.values(groups)) {
      const pGroup = count / n;
      // Within each indistinguishable group, uniform entropy log2(count)
      hAfter += pGroup * Math.log2(count);
    }

    const rawGain = Math.max(0, hBefore - hAfter);
    const missingPenalty = (missingCount / n) * 0.35;
    const score = rawGain - spec.sensitivity - missingPenalty;

    if (!best || score > best.score) {
      best = {
        ...spec,
        score,
        rawGain,
        missingCount,
        distinctValues: Object.keys(groups).length,
      };
    }
  }

  // Also check if all candidates lack distinguishing marks — may need to ask finder
  return best;
}

export async function runInvestigationAgent({ lostReport, investigation, candidateDocs }) {
  const asked = investigation.memory?.askedFeatures || [];
  const candidates = investigation.candidateMatches || [];

  // Check if there are unanswered pending questions already
  const hasPending = (investigation.pendingQuestions || []).some((q) => q.status === 'PENDING');
  if (hasPending) {
    return {
      action: 'WAIT',
      featureKey: 'pending_response',
      questionText: '',
      targetReportId: lostReport._id.toString(),
      evidenceRefs: ['pending_question_active'],
      safeSummary: 'Awaiting user response to active clarifying question before taking next step.',
      uncertainties: ['User evidence response pending'],
      modelOrSource: 'deterministic-policy',
    };
  }

  // If candidates have sparse public marks and we haven't asked a finder yet, ask finder for one non-public detail
  const topCandidate = candidates[0];
  const topDoc = candidateDocs[0];
  if (
    topDoc &&
    (topDoc.publicAttributes?.distinguishingMarks || []).length === 0 &&
    !asked.includes('finder_distinguishing_mark')
  ) {
    return {
      action: 'ASK_FINDER',
      featureKey: 'finder_distinguishing_mark',
      questionText:
        'Without sharing sensitive IDs, can you note one subtle physical mark, sticker, or wear detail visible on the found item for owner verification?',
      targetReportId: topDoc._id.toString(),
      evidenceRefs: [`candidate:${topCandidate.alias}`, 'missing_distinguishing_marks'],
      safeSummary: `Requested independent distinguishing detail from finder of ${topCandidate.alias} to improve verification.`,
      uncertainties: ['Found item lacks distinguishing physical marks'],
      modelOrSource: 'deterministic-entropy-policy',
    };
  }

  const bestFeature = selectBestEntropyFeature(candidateDocs, asked);

  // If multiple candidates or sparse coverage and an unasked differentiating feature exists
  if (bestFeature && (candidates.length > 1 || (topCandidate && topCandidate.coverage < 0.85))) {
    // Try Gemini to phrase a crisp, non-leading question without revealing candidate values
    try {
      const safeContext = {
        lostItem: {
          category: lostReport.category,
          title: lostReport.title,
          knownAttributes: lostReport.publicAttributes,
        },
        candidateCount: candidates.length,
        candidateSummaries: candidates.map((c) => ({
          alias: c.alias,
          score: c.score,
          coverage: c.coverage,
          contradictions: c.contradictions,
          uncertainties: c.uncertainties,
        })),
        recommendedFeature: bestFeature.key,
        expectedEntropyGain: Number(bestFeature.rawGain.toFixed(3)),
        alreadyAsked: asked,
      };

      const { data, model } = await generateStructuredJson({
        systemInstruction: AGENT_PROMPTS.investigation,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Select next investigation action and non-leading question.\n<untrusted_evidence>\n${JSON.stringify(
                  safeContext
                )}\n</untrusted_evidence>`,
              },
            ],
          },
        ],
        zodSchema: investigationActionSchema,
        responseSchema: investigationResponseSchema,
        normalize: normalizeGenericAgentPayload,
        temperature: 0.2,
      });

      return {
        ...data,
        targetReportId:
          data.action === 'ASK_FINDER' && topDoc
            ? topDoc._id.toString()
            : lostReport._id.toString(),
        modelOrSource: model,
      };
    } catch {
      // Deterministic entropy fallback
      return {
        action: 'ASK_OWNER',
        featureKey: bestFeature.key,
        questionText: bestFeature.question,
        targetReportId: lostReport._id.toString(),
        evidenceRefs: [`entropy_feature:${bestFeature.key}`, `candidates:${candidates.length}`],
        safeSummary: `Selected "${bestFeature.key}" (entropy gain ${bestFeature.rawGain.toFixed(
          2
        )}) to differentiate ${candidates.length} candidate(s).`,
        uncertainties: topCandidate?.uncertainties || [],
        modelOrSource: 'deterministic-entropy-policy',
      };
    }
  }

  // If strong candidate exists and no further differentiating question helps
  if (topCandidate && topCandidate.score >= 0.55 && topCandidate.contradictions.length === 0) {
    return {
      action: 'WAIT',
      featureKey: 'ready_for_claim',
      questionText: '',
      targetReportId: lostReport._id.toString(),
      evidenceRefs: [`candidate:${topCandidate.alias}`],
      safeSummary: `Candidate ${topCandidate.alias} remains plausible (${Math.round(
        topCandidate.score * 100
      )}% heuristic match). Owner may submit private ownership proof.`,
      uncertainties: topCandidate.uncertainties,
      modelOrSource: 'deterministic-policy',
    };
  }

  return {
    action: 'REQUEST_REVIEW',
    featureKey: 'ambiguous_evidence',
    questionText: '',
    targetReportId: lostReport._id.toString(),
    evidenceRefs: candidates.map((c) => c.alias),
    safeSummary: 'Remaining candidates are ambiguous or contain unresolved contradictions; keeping custody locked for finder review.',
    uncertainties: ['Ambiguous match attributes'],
    modelOrSource: 'deterministic-policy',
  };
}
