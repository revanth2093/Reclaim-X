import { generateStructuredJson } from '../config/gemini.js';
import { AGENT_PROMPTS } from './prompts/agentPrompts.js';
import {
  criticOutputSchema,
  criticResponseSchema,
  normalizeGenericAgentPayload,
} from '../schemas/agent.schema.js';

export async function runCriticAgent({ lostReport, investigation }) {
  const candidates = investigation.candidateMatches || [];
  if (candidates.length === 0) {
    return {
      action: 'WAIT',
      supportNotes: [],
      contradictions: [],
      absentInformation: ['No opposite-type candidates matched current filters'],
      evidenceRefs: [],
      safeSummary: 'No candidates to critique yet; waiting for compatible found reports.',
      uncertainties: ['Zero active candidates'],
      modelOrSource: 'deterministic-critic-policy',
    };
  }

  const allContradictions = candidates.flatMap((c) =>
    (c.contradictions || []).map((msg) => `${c.alias}: ${msg}`)
  );
  const allUncertainties = candidates.flatMap((c) =>
    (c.uncertainties || []).map((msg) => `${c.alias}: ${msg}`)
  );

  try {
    const payload = {
      lostReport: {
        category: lostReport.category,
        title: lostReport.title,
        publicAttributes: lostReport.publicAttributes,
        location: lostReport.location,
      },
      candidates: candidates.map((c) => ({
        alias: c.alias,
        score: c.score,
        coverage: c.coverage,
        signals: c.signals,
        contradictions: c.contradictions,
        uncertainties: c.uncertainties,
      })),
    };

    const { data, model } = await generateStructuredJson({
      systemInstruction: AGENT_PROMPTS.critic,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Critique candidate match evidence.\n<untrusted_evidence>\n${JSON.stringify(
                payload
              )}\n</untrusted_evidence>`,
            },
          ],
        },
      ],
      zodSchema: criticOutputSchema,
      responseSchema: criticResponseSchema,
      normalize: normalizeGenericAgentPayload,
      temperature: 0.1,
    });

    return {
      ...data,
      modelOrSource: model,
    };
  } catch {
    const top = candidates[0];
    const hasHardContradiction = allContradictions.length > 0;
    const lowCoverage = top.coverage < 0.7;

    let action = 'WAIT';
    if (hasHardContradiction || lowCoverage || candidates.length > 1) {
      action = 'ASK_OWNER';
    }

    return {
      action,
      supportNotes: top.evidenceRefs,
      contradictions: allContradictions,
      absentInformation: allUncertainties,
      evidenceRefs: top.evidenceRefs,
      safeSummary: hasHardContradiction
        ? `Critic flagged ${allContradictions.length} contradiction(s) across candidates; cannot treat score as certainty.`
        : `Critic checked ${candidates.length} candidate(s); coverage ${Math.round(
            top.coverage * 100
          )}% with ${allUncertainties.length} open uncertainty note(s).`,
      uncertainties: allUncertainties,
      modelOrSource: 'deterministic-critic-policy',
    };
  }
}
