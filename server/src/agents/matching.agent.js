import { searchCompatibleFoundCandidates } from './tools/searchCandidates.js';

export async function runMatchingAgent(lostReport) {
  const candidates = await searchCompatibleFoundCandidates(lostReport, 5);
  const semanticSources = [...new Set(candidates.map((c) => c.signals?.semanticSource).filter(Boolean))];
  const sourceLabel = semanticSources.join(', ') || 'lexical-baseline';

  let safeSummary;
  if (candidates.length === 0) {
    safeSummary = 'No compatible found candidates in current campus window; entering WAITING_MATCH.';
  } else {
    const top = candidates[0];
    safeSummary = `Ranked ${candidates.length} candidate(s) using ${sourceLabel}. Top heuristic score: ${top.alias} (${Math.round(top.score * 100)}%, coverage ${Math.round(top.coverage * 100)}%).`;
  }

  return {
    candidates,
    modelOrSource: sourceLabel,
    safeSummary,
  };
}
