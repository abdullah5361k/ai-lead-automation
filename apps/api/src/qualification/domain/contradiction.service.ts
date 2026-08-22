import { Injectable } from '@nestjs/common';
import type { BudgetRange, RequestedService, Timeline } from '@prisma/client';

interface NumericRange {
  min: number;
  max: number;
}

const BUDGET_INTERVALS: Record<BudgetRange, NumericRange | null> = {
  UNDER_1000: { min: 0, max: 999.999 },
  FROM_1000_TO_3000: { min: 1000, max: 3000 },
  FROM_3000_TO_7500: { min: 3000, max: 7500 },
  FROM_7500_TO_15000: { min: 7500, max: 15000 },
  ABOVE_15000: { min: 15000.01, max: Number.POSITIVE_INFINITY },
  NOT_SURE: null,
};

type ParsedTimeline = 'WITHIN_2_WEEKS' | 'FROM_2_TO_6_WEEKS' | 'FROM_1_TO_3_MONTHS';

function parseAmount(value: string): number {
  const normalized = value.replace(/,/g, '').trim();
  const suffix = normalized.toLowerCase().endsWith('k');
  const number = Number(suffix ? normalized.slice(0, -1) : normalized);
  return suffix ? number * 1000 : number;
}

function rangesOverlap(left: NumericRange, right: NumericRange): boolean {
  return left.min <= right.max && right.min <= left.max;
}

export function parseExplicitBudget(text: string): NumericRange | null {
  const normalized = text.trim();
  if (!normalized || !/(\$|\bUSD\b|\bbudget\b|\bcost\b|\bspend\b|\binvest)/i.test(normalized)) {
    return null;
  }

  const values = [...normalized.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?\s*[kK]?/g)].map((match) =>
    parseAmount(match[0]),
  );
  if (values.length === 0 || values.some((value) => !Number.isFinite(value))) {
    return null;
  }

  const first = values[0];
  if (first === undefined) return null;
  if (values.length >= 2) {
    const second = values[1];
    if (second === undefined) return null;
    return { min: Math.min(first, second), max: Math.max(first, second) };
  }

  if (/\b(max(?:imum)?|up to)\b/i.test(normalized)) {
    return { min: 0, max: first };
  }
  if (/\b(min(?:imum)?|at least)\b/i.test(normalized)) {
    return { min: first, max: Number.POSITIVE_INFINITY };
  }
  return { min: first, max: first };
}

export function parseExplicitTimeline(text: string, referenceTime: Date): ParsedTimeline | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;
  void referenceTime.getTime();

  if (/\b(asap|immediately|next week)\b/.test(normalized)) return 'WITHIN_2_WEEKS';

  const match = normalized.match(
    /\b(?:within|in)\s+(\d+(?:\.\d+)?)\s+(day|days|week|weeks|month|months)\b/,
  );
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2];
  if (!unit || !Number.isFinite(amount) || amount <= 0) return null;

  const days = unit.startsWith('day') ? amount : unit.startsWith('week') ? amount * 7 : amount * 30;
  if (days <= 14) return 'WITHIN_2_WEEKS';
  if (days <= 42) return 'FROM_2_TO_6_WEEKS';
  if (days <= 90) return 'FROM_1_TO_3_MONTHS';
  return null;
}

export function isBudgetContradiction(selected: BudgetRange, text: string): boolean {
  const explicit = parseExplicitBudget(text);
  const selectedInterval = BUDGET_INTERVALS[selected];
  return (
    selectedInterval !== null && explicit !== null && !rangesOverlap(selectedInterval, explicit)
  );
}

export function isTimelineContradiction(
  selected: Timeline,
  text: string,
  referenceTime: Date,
): boolean {
  const parsed = parseExplicitTimeline(text, referenceTime);
  if (!parsed) return false;
  if (selected === 'FLEXIBLE') return true;
  return selected !== parsed;
}

export interface ServiceClassification {
  category?: RequestedService;
  unsupported: boolean;
  ambiguous: boolean;
}

const SERVICE_PATTERNS: Array<{ category: RequestedService; pattern: RegExp }> = [
  {
    category: 'AI_AUTOMATION',
    pattern:
      /\b(ai automation|automation|automate|workflow automation|inbound lead qualification)\b/i,
  },
  { category: 'API_INTEGRATION', pattern: /\b(api|apis|integration|integrate|webhook|stripe)\b/i },
  {
    category: 'INTERNAL_SYSTEM',
    pattern: /\b(internal (system|tool|dashboard)|back[- ]office)\b/i,
  },
  {
    category: 'AI_PRODUCT_FEATURE',
    pattern: /\b(ai[- ]powered feature|ai feature|copilot|product feature)\b/i,
  },
];

const UNSUPPORTED_PATTERNS = [
  /\bbranding\b/i,
  /\blogo(?: design)?\b/i,
  /\bgraphic design\b/i,
  /\bseo(?:[- ]only)?\b/i,
  /\bstudent assignment(?:s)?\b/i,
  /\bjob application(?:s)?\b/i,
  /\bhiring enquir(?:y|ies)\b/i,
  /\bconsumer request(?:s)?\b/i,
];

export function classifyService(text: string | null, fallback: string): ServiceClassification {
  const source = (text ?? fallback).trim();
  if (!source) return { unsupported: false, ambiguous: true };
  if (UNSUPPORTED_PATTERNS.some((pattern) => pattern.test(source))) {
    return { unsupported: true, ambiguous: false };
  }

  const categories = SERVICE_PATTERNS.filter(({ pattern }) => pattern.test(source)).map(
    ({ category }) => category,
  );
  const unique = [...new Set(categories)];
  return {
    category: unique.length === 1 ? unique[0] : undefined,
    unsupported: false,
    ambiguous: unique.length > 1,
  };
}

@Injectable()
export class ContradictionService {
  isBudgetContradiction(selected: BudgetRange, text: string | null): boolean {
    return text !== null && isBudgetContradiction(selected, text);
  }

  isTimelineContradiction(selected: Timeline, text: string | null, referenceTime: Date): boolean {
    return text !== null && isTimelineContradiction(selected, text, referenceTime);
  }

  classifyService(text: string | null, fallback: string): ServiceClassification {
    return classifyService(text, fallback);
  }
}
