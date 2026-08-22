import {
  classifyService,
  isBudgetContradiction,
  isTimelineContradiction,
  parseExplicitBudget,
  parseExplicitTimeline,
} from './contradiction.service';

describe('qualification contradiction rules', () => {
  it('parses only clearly identified USD budgets', () => {
    expect(parseExplicitBudget('$3k-$5k')).toEqual({ min: 3000, max: 5000 });
    expect(parseExplicitBudget('maximum budget is $500')).toEqual({ min: 0, max: 500 });
    expect(parseExplicitBudget('500')).toBeNull();
    expect(isBudgetContradiction('ABOVE_15000', 'maximum budget is $500')).toBe(true);
    expect(isBudgetContradiction('FROM_3000_TO_7500', '$5k budget')).toBe(false);
    expect(isBudgetContradiction('NOT_SURE', '$5k')).toBe(false);
    expect(isBudgetContradiction('FROM_3000_TO_7500', 'budget is flexible')).toBe(false);
  });

  it('maps only supported timeline expressions', () => {
    const now = new Date('2030-01-01T00:00:00.000Z');
    expect(parseExplicitTimeline('within 7 days', now)).toBe('WITHIN_2_WEEKS');
    expect(parseExplicitTimeline('in 4 weeks', now)).toBe('FROM_2_TO_6_WEEKS');
    expect(parseExplicitTimeline('sometime soon', now)).toBeNull();
    expect(isTimelineContradiction('FLEXIBLE', 'within 7 days', now)).toBe(true);
    expect(isTimelineContradiction('FROM_2_TO_6_WEEKS', 'within 4 weeks', now)).toBe(false);
    expect(isTimelineContradiction('WITHIN_2_WEEKS', 'ASAP', now)).toBe(false);
  });

  it('maps supported or clearly unsupported services without fuzzy matching', () => {
    expect(classifyService('Stripe webhook integration', '')).toMatchObject({
      category: 'API_INTEGRATION',
      unsupported: false,
    });
    expect(classifyService('I need a company logo', '')).toMatchObject({ unsupported: true });
    expect(classifyService('something unclear', '')).toMatchObject({
      category: undefined,
      ambiguous: false,
    });
  });
});
