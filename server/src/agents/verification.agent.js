import { generateStructuredJson } from '../config/gemini.js';
import { AGENT_PROMPTS } from './prompts/agentPrompts.js';
import {
  normalizeGenericAgentPayload,
  verificationOutputSchema,
  verificationResponseSchema,
} from '../schemas/agent.schema.js';
import { lexicalSimilarity, tokenize } from '../utils/similarity.js';

function deterministicVerify(claim, foundReport, lostReport) {
  const fPriv = foundReport.privateEvidence || {};
  const fPub = foundReport.publicAttributes || {};
  const sub = claim.submittedEvidence || {};
  const items = [];

  // 1. Serial / identifier hint check
  const foundSerial = String(fPriv.serialOrIdentifierHint || '').trim().toUpperCase();
  const claimSerial = String(sub.serialHint || '').trim().toUpperCase();
  if (claimSerial && foundSerial) {
    const cleanF = foundSerial.replace(/[^A-Z0-9]/g, '');
    const cleanC = claimSerial.replace(/[^A-Z0-9]/g, '');
    if (cleanF && cleanC && (cleanF.includes(cleanC) || cleanC.includes(cleanF))) {
      items.push({
        claimField: 'serialHint',
        verdict: 'SUPPORTED',
        reliability: 'HIGH',
        safeNote: 'Submitted serial/identifier fragment matches stored private finder record.',
      });
    } else {
      items.push({
        claimField: 'serialHint',
        verdict: 'CONTRADICTED',
        reliability: 'HIGH',
        safeNote: 'Submitted serial/identifier fragment does not match stored private finder record.',
      });
    }
  } else if (claimSerial) {
    items.push({
      claimField: 'serialHint',
      verdict: 'UNKNOWN',
      reliability: 'LOW',
      safeNote: 'No serial fragment was recorded on the found item for comparison.',
    });
  }

  // 2. Distinguishing marks & hidden marks comparison
  const finderEvidenceCorpus = [
    fPriv.hiddenMarks || '',
    fPriv.finderSecretNotes || '',
    ...(fPriv.finderAnswers || []).map((a) => a.answer),
    ...(fPub.distinguishingMarks || []),
    fPub.ocrText || '',
  ]
    .filter(Boolean)
    .join(' ');

  const claimantCorpus = [
    sub.distinguishingDetails || '',
    sub.receiptNote || '',
    ...(sub.answers || []).map((a) => a.answer),
    lostReport?.privateEvidence?.hiddenMarks || '',
  ]
    .filter(Boolean)
    .join(' ');

  const sim = lexicalSimilarity(claimantCorpus, finderEvidenceCorpus);

  // Check explicit negative contradictions (only when claimant states a color not present in found primaryColor, secondaryColor, or hidden marks)
  const foundColor = String(fPub.primaryColor || '').toLowerCase();
  const foundSecondary = String(fPub.secondaryColor || '').toLowerCase();
  const finderTokens = new Set(tokenize(finderEvidenceCorpus));
  const claimTokens = tokenize(claimantCorpus);
  const colorWords = ['black', 'white', 'silver', 'gold', 'blue', 'red', 'green', 'brown', 'gray', 'grey', 'pink', 'purple', 'orange', 'yellow'];
  const mentionedColors = claimTokens.filter((t) => colorWords.includes(t) && !finderTokens.has(t));
  const colorContradiction =
    foundColor &&
    foundColor !== 'unknown' &&
    mentionedColors.length > 0 &&
    !mentionedColors.some(
      (c) => foundColor.includes(c) || c.includes(foundColor) || foundSecondary.includes(c)
    );

  if (colorContradiction) {
    items.push({
      claimField: 'distinguishingDetails',
      verdict: 'CONTRADICTED',
      reliability: 'HIGH',
      safeNote: 'Claimant color description conflicts with observed found-item color.',
    });
  } else if (finderEvidenceCorpus.trim().length > 0 && sim !== null && sim >= 0.32) {
    items.push({
      claimField: 'distinguishingDetails',
      verdict: 'SUPPORTED',
      reliability: sim >= 0.5 ? 'HIGH' : 'MEDIUM',
      safeNote: 'Claimant distinguishing details align with independent private finder evidence.',
    });
  } else if (finderEvidenceCorpus.trim().length === 0) {
    items.push({
      claimField: 'distinguishingDetails',
      verdict: 'UNKNOWN',
      reliability: 'LOW',
      safeNote: 'Found item lacks recorded private marks; independent proof cannot be confirmed automatically.',
    });
  } else {
    items.push({
      claimField: 'distinguishingDetails',
      verdict: 'UNKNOWN',
      reliability: 'LOW',
      safeNote: 'Submitted details do not clearly confirm the stored private marks on the found item.',
    });
  }

  // 3. Receipt / proof note
  if (sub.receiptNote && sub.receiptNote.trim().length >= 5) {
    items.push({
      claimField: 'receiptNote',
      verdict: 'UNKNOWN',
      reliability: 'MEDIUM',
      safeNote: 'Claimant provided a purchase/receipt reference for finder review.',
    });
  }

  const hasContradiction = items.some((i) => i.verdict === 'CONTRADICTED');
  const hasHighSupport = items.some((i) => i.verdict === 'SUPPORTED' && i.reliability !== 'LOW');

  let overallStatus = 'INSUFFICIENT';
  if (hasContradiction) overallStatus = 'CONTRADICTED';
  else if (hasHighSupport) overallStatus = 'SUPPORTED';

  return {
    overallStatus,
    items,
    evidenceRefs: items.map((i) => `${i.claimField}:${i.verdict}`),
    safeSummary: `Verification verdict: ${overallStatus}. ${items.map((i) => i.safeNote).join(' ')}`.slice(0, 380),
    uncertainties:
      overallStatus === 'INSUFFICIENT'
        ? ['Independent private evidence did not conclusively verify or refute this claim.']
        : [],
    modelOrSource: 'deterministic-verification-fallback',
  };
}

export async function runVerificationAgent({ claim, foundReport, lostReport }) {
  try {
    const context = {
      foundItemPublic: {
        category: foundReport.category,
        publicAttributes: foundReport.publicAttributes,
      },
      foundItemPrivate: {
        hiddenMarks: foundReport.privateEvidence?.hiddenMarks || '',
        serialOrIdentifierHint: foundReport.privateEvidence?.serialOrIdentifierHint || '',
        finderSecretNotes: foundReport.privateEvidence?.finderSecretNotes || '',
        finderAnswers: foundReport.privateEvidence?.finderAnswers || [],
      },
      claimantSubmission: claim.submittedEvidence,
      lostPrivateHints: lostReport?.privateEvidence?.hiddenMarks || '',
    };

    const { data, model } = await generateStructuredJson({
      systemInstruction: AGENT_PROMPTS.verification,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Compare claimant private submission against found item evidence.\n<untrusted_evidence>\n${JSON.stringify(
                context
              )}\n</untrusted_evidence>`,
            },
          ],
        },
      ],
      zodSchema: verificationOutputSchema,
      responseSchema: verificationResponseSchema,
      normalize: normalizeGenericAgentPayload,
      temperature: 0.1,
    });

    return {
      ...data,
      modelOrSource: model,
    };
  } catch {
    return deterministicVerify(claim, foundReport, lostReport);
  }
}
