import {
  AiExplanationResult,
  DecisionLabRephraseResult,
  ExplanationLevel,
  FindingMeasurement,
  ManufacturingFinding,
  RankingChangeExplanation,
} from '../types/printsight';

const FORBIDDEN_FABRICATION_PATTERNS: RegExp[] = [
  /\b\d{1,3}\s*%\s*(?:chance|probability|likelihood)\s+of\s+(?:fail|failure|success)/i,
  /\b(?:guaranteed|100%\s+certain|globally\s+optimal)\b/i,
  /\bfailure\s+probability\s+of\s+\d/i,
  /\bsuccess\s+rate\s+of\s+\d/i,
  /\bconfidence\s*:\s*\d{1,3}\s*%/i,
];

function extractNumericTokens(text: string): number[] {
  const matches = text.match(/-?\d+(?:\.\d+)?/g);
  if (!matches) return [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

function buildAllowedNumericSet(
  measurements: FindingMeasurement[],
  baselineTexts: string[]
): number[] {
  const allowed: number[] = [];
  for (const m of measurements) {
    if (typeof m.numericValue === 'number' && Number.isFinite(m.numericValue)) {
      allowed.push(m.numericValue);
    }
    allowed.push(...extractNumericTokens(m.value));
  }
  for (const txt of baselineTexts) {
    allowed.push(...extractNumericTokens(txt));
  }
  // Standard harmless integers often used in prose (1, 2, 3, 0, 100)
  allowed.push(0, 1, 2, 3, 45, 90, 100);
  return allowed;
}

function isNumberGrounded(candidate: number, allowed: number[]): boolean {
  const absCand = Math.abs(candidate);
  for (const a of allowed) {
    const absA = Math.abs(a);
    const tol = Math.max(0.15, absA * 0.02);
    if (Math.abs(absCand - absA) <= tol) {
      return true;
    }
  }
  return false;
}

/**
 * Validates that a generative AI explanation does not fabricate failure probabilities,
 * claim certainty, or introduce ungrounded measurements not present in the verified finding.
 */
export function validateAiExplanationAgainstFinding(
  candidate: {
    whatDetected?: string;
    whyItMatters?: string;
    recommendedAction?: string;
    verificationSteps?: string;
  },
  finding: ManufacturingFinding,
  level: ExplanationLevel
): { valid: boolean; reason?: string } {
  const fields = [
    candidate.whatDetected,
    candidate.whyItMatters,
    candidate.recommendedAction,
    candidate.verificationSteps,
  ];
  if (fields.some((f) => typeof f !== 'string' || f.trim().length < 8)) {
    return { valid: false, reason: 'AI explanation returned empty or incomplete fields.' };
  }

  const combined = fields.join(' ');
  for (const pattern of FORBIDDEN_FABRICATION_PATTERNS) {
    if (pattern.test(combined)) {
      return {
        valid: false,
        reason: 'AI explanation contained prohibited probability or certainty claims.',
      };
    }
  }

  // Enforce strict process separation: never prescribe FDM sacrificial supports for MJF
  if (
    finding.process === 'MJF' &&
    /\b(?:enable|add|generate)\s+(?:tree\s+|breakaway\s+|sacrificial\s+)?supports?\b/i.test(combined)
  ) {
    return {
      valid: false,
      reason: 'AI explanation incorrectly recommended FDM supports for an MJF powder-bed process.',
    };
  }

  const baseline = finding.explanationsByLevel[level];
  const allowedNumbers = buildAllowedNumericSet(finding.measurements, [
    finding.whatDetected,
    finding.whyItMatters,
    finding.recommendedAction,
    finding.verificationSteps,
    baseline.summary,
    baseline.whyItMatters,
    baseline.action,
    baseline.technicalDetail,
  ]);

  const foundNumbers = extractNumericTokens(combined);
  for (const num of foundNumbers) {
    if (!isNumberGrounded(num, allowedNumbers)) {
      return {
        valid: false,
        reason: `AI explanation introduced unverified number (${num}) not present in measured findings.`,
      };
    }
  }

  return { valid: true };
}

export function buildDeterministicFallback(
  finding: ManufacturingFinding,
  level: ExplanationLevel,
  rejectionReason?: string
): AiExplanationResult {
  const lvl = finding.explanationsByLevel[level];
  return {
    source: 'deterministic_fallback',
    verified: true,
    rejectionReason,
    whatDetected: lvl.summary,
    whyItMatters: lvl.whyItMatters,
    recommendedAction: lvl.action,
    verificationSteps: finding.verificationSteps,
  };
}

/**
 * Requests an optional Gemini natural-language explanation from the server-side proxy.
 * Always falls back deterministically to verified engineering text if unavailable or rejected.
 */
export async function requestGroundedAiExplanation(
  finding: ManufacturingFinding,
  materialName: string,
  level: ExplanationLevel,
  timeoutMs = 9000
): Promise<AiExplanationResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch('/api/advisor/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        process: finding.process,
        materialName,
        findingTitle: finding.title,
        category: finding.category,
        severity: finding.severity,
        regionLabel: finding.regionLabel,
        explanationLevel: level,
        whatDetected: finding.whatDetected,
        whyItMatters: finding.whyItMatters,
        recommendedAction: finding.recommendedAction,
        verificationSteps: finding.verificationSteps,
        measurements: finding.measurements.map((m) => ({
          label: m.label,
          value: m.value,
          classification: m.classification,
        })),
        assumptions: finding.assumptions,
        limitations: finding.limitations,
      }),
    });

    if (!res.ok) {
      let msg = 'Gemini explanation service is unavailable; showing deterministic engineering explanation.';
      try {
        const errJson = (await res.json()) as { error?: string };
        if (errJson.error) msg = errJson.error;
      } catch {
        // ignore JSON parse error
      }
      return buildDeterministicFallback(finding, level, msg);
    }

    const data = (await res.json()) as {
      modelName?: string;
      explanation?: {
        whatDetected?: string;
        whyItMatters?: string;
        recommendedAction?: string;
        verificationSteps?: string;
      };
    };

    if (!data.explanation) {
      return buildDeterministicFallback(
        finding,
        level,
        'AI response did not include structured explanation fields.'
      );
    }

    const validation = validateAiExplanationAgainstFinding(data.explanation, finding, level);
    if (!validation.valid) {
      return buildDeterministicFallback(finding, level, validation.reason);
    }

    return {
      source: 'gemini',
      modelName: data.modelName ?? 'gemini-4-hydrogen',
      verified: true,
      whatDetected: data.explanation.whatDetected!.trim(),
      whyItMatters: data.explanation.whyItMatters!.trim(),
      recommendedAction: data.explanation.recommendedAction!.trim(),
      verificationSteps: data.explanation.verificationSteps!.trim(),
    };
  } catch {
    return buildDeterministicFallback(
      finding,
      level,
      'Gemini explanation service could not be reached; showing verified deterministic explanation.'
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Optional Gemini wording polish for Decision Lab "Why Did This Change?".
 * Validates numeric grounding and deterministically falls back when unavailable.
 */
export async function requestGroundedChangeRephrase(
  changeExplanation: RankingChangeExplanation,
  process: 'FDM' | 'MJF',
  level: ExplanationLevel,
  timeoutMs = 8000
): Promise<DecisionLabRephraseResult> {
  const deterministicFallback: DecisionLabRephraseResult = {
    source: 'deterministic_fallback',
    summary: changeExplanation.plainSummary,
    tradeOffHighlight:
      changeExplanation.whatYouGiveUp[0] ??
      changeExplanation.influencingTradeOffs[0] ??
      'Trade-offs are derived directly from the evaluated 72-candidate metrics.',
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch('/api/decision-lab/rephrase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        process,
        explanationLevel: level,
        deterministicSummary: changeExplanation.plainSummary,
        weightChanges: changeExplanation.changedPreferences.map(
          (p) => `${p.objective}: ${p.previousPct}% -> ${p.nextPct}%`
        ),
        optionALabel: changeExplanation.previousWinnerLabel,
        optionBLabel: changeExplanation.nextWinnerLabel,
        keyDeltas: [
          ...changeExplanation.influencingTradeOffs,
          ...changeExplanation.whatYouGiveUp,
          ...changeExplanation.supportingCalculations,
        ],
      }),
    });

    if (!res.ok) {
      return {
        ...deterministicFallback,
        notice: 'Gemini wording refinement unavailable; displaying deterministic explanation.',
      };
    }

    const data = (await res.json()) as {
      modelName?: string;
      summary?: string;
      tradeOffHighlight?: string;
    };

    const summary = String(data.summary ?? '').trim();
    const tradeOffHighlight = String(data.tradeOffHighlight ?? '').trim();
    if (summary.length < 12 || tradeOffHighlight.length < 8) {
      return {
        ...deterministicFallback,
        notice: 'AI wording response incomplete; displaying deterministic explanation.',
      };
    }

    const combined = `${summary} ${tradeOffHighlight}`;
    if (FORBIDDEN_FABRICATION_PATTERNS.some((p) => p.test(combined))) {
      return {
        ...deterministicFallback,
        notice: 'AI wording rejected by grounding guard; displaying deterministic explanation.',
      };
    }

    const allowed = buildAllowedNumericSet([], [
      changeExplanation.plainSummary,
      changeExplanation.rankingShiftSummary,
      ...changeExplanation.influencingTradeOffs,
      ...changeExplanation.whatYouGiveUp,
      ...changeExplanation.supportingCalculations,
      ...changeExplanation.changedPreferences.map(
        (c) => `${c.previousPct} ${c.nextPct} ${c.deltaPct}`
      ),
    ]);

    for (const num of extractNumericTokens(combined)) {
      if (!isNumberGrounded(num, allowed)) {
        return {
          ...deterministicFallback,
          notice: `AI wording introduced unverified value (${num}); displaying deterministic explanation.`,
        };
      }
    }

    return {
      source: 'gemini',
      modelName: data.modelName ?? 'gemini-4-hydrogen',
      summary,
      tradeOffHighlight,
    };
  } catch {
    return {
      ...deterministicFallback,
      notice: 'Gemini service unreachable; displaying verified deterministic explanation.',
    };
  } finally {
    clearTimeout(timer);
  }
}
