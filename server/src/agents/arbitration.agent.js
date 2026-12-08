import { generateStructuredJson } from '../config/gemini.js';
import { AGENT_PROMPTS } from './prompts/agentPrompts.js';
import {
  arbitrationOutputSchema,
  arbitrationResponseSchema,
  normalizeGenericAgentPayload,
} from '../schemas/agent.schema.js';

function applyDeterministicArbitrationPolicy(claims) {
  if (!claims || claims.length === 0) {
    return {
      recommendation: 'HOLD',
      safeSummary: 'No active claims to arbitrate.',
      uncertainties: ['No claims submitted'],
    };
  }

  const supported = claims.filter((c) => c.evidenceAssessment?.overallStatus === 'SUPPORTED');
  const insufficient = claims.filter((c) => c.evidenceAssessment?.overallStatus === 'INSUFFICIENT');
  const contradicted = claims.filter((c) => c.evidenceAssessment?.overallStatus === 'CONTRADICTED');

  // Multiple supported claims -> ownership is not distinguishable -> HOLD
  if (supported.length > 1) {
    return {
      recommendation: 'HOLD',
      safeSummary: `${supported.length} competing claims show consistent details without decisive differentiation. Deterministic policy mandates HOLD.`,
      uncertainties: ['Multiple plausible claimants without unique differentiating proof'],
    };
  }

  // Multiple claims, none supported (or all insufficient) -> HOLD
  if (claims.length > 1 && supported.length === 0) {
    return {
      recommendation: 'HOLD',
      safeSummary: `${claims.length} competing claims lack decisive independent proof (${insufficient.length} insufficient, ${contradicted.length} contradicted). Hold item pending verification.`,
      uncertainties: ['Competing claims lack distinguishing independent evidence'],
    };
  }

  // Exactly 1 supported claim and any other claims are contradicted or clearly weaker
  if (supported.length === 1 && insufficient.length === 0) {
    return {
      recommendation: 'ELIGIBLE_FOR_STAFF_REVIEW',
      safeSummary: `One claim has independent private evidence support while ${contradicted.length} competing claim(s) show contradictions. Eligible for finder review.`,
      uncertainties: [],
    };
  }

  // 1 supported + 1 insufficient remains unresolved and cannot be approved.
  if (supported.length === 1 && insufficient.length > 0) {
    return {
      recommendation: 'REVIEW',
      safeSummary: `One claim has support while ${insufficient.length} competing claim(s) remain inconclusive. More evidence is required.`,
      uncertainties: ['One competing claim remains unverified rather than contradicted'],
    };
  }

  // Single claim with insufficient or contradicted proof -> HOLD
  return {
    recommendation: 'HOLD',
    safeSummary: 'Claim evidence is insufficient or contradicted against stored private marks. Holding custody pending stronger proof.',
    uncertainties: ['Insufficient independent proof'],
  };
}

export async function runArbitrationAgent({ foundReport, claims }) {
  const policyResult = applyDeterministicArbitrationPolicy(claims);

  try {
    const safeSummaryPayload = {
      foundItemCategory: foundReport.category,
      claimCount: claims.length,
      claims: claims.map((c, idx) => ({
        claimAlias: `Claimant ${idx + 1}`,
        overallStatus: c.evidenceAssessment?.overallStatus,
        items: c.evidenceAssessment?.items || [],
        summary: c.evidenceAssessment?.summary || '',
      })),
    };

    const { data, model } = await generateStructuredJson({
      systemInstruction: AGENT_PROMPTS.arbitration,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Arbitrate competing claims using verified assessments.\n<untrusted_evidence>\n${JSON.stringify(
                safeSummaryPayload
              )}\n</untrusted_evidence>`,
            },
          ],
        },
      ],
      zodSchema: arbitrationOutputSchema,
      responseSchema: arbitrationResponseSchema,
      normalize: normalizeGenericAgentPayload,
      temperature: 0.1,
    });

    // AI may conservatively downgrade a clear case, but cannot promote uncertain evidence.
    const finalRecommendation =
      policyResult.recommendation === 'ELIGIBLE_FOR_STAFF_REVIEW'
        ? data.recommendation
        : policyResult.recommendation;

    return {
      recommendation: finalRecommendation,
      evidenceRefs: data.evidenceRefs,
      safeSummary:
        policyResult.recommendation !== 'ELIGIBLE_FOR_STAFF_REVIEW'
          ? policyResult.safeSummary
          : data.safeSummary,
      uncertainties: [...new Set([...(data.uncertainties || []), ...policyResult.uncertainties])],
      modelOrSource: model,
    };
  } catch {
    return {
      ...policyResult,
      evidenceRefs: claims.map((c) => `claim:${c._id}:${c.evidenceAssessment?.overallStatus}`),
      modelOrSource: 'deterministic-arbitration-policy',
    };
  }
}
