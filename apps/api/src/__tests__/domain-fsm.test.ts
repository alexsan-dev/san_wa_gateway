import type { FlowDefinition } from '@san/contracts';
import { describe, expect, it } from 'vitest';
import {
  detectMenuChoice,
  evaluateStateTransition,
  findMatchingTrigger,
  isConversationExpired,
} from '../domain/fsm/evaluator.js';

const sampleFlow: FlowDefinition = {
  ttlSeconds: 600,
  triggers: [
    { type: 'keyword', pattern: 'pack', initialState: 'menu' },
    { type: 'exact', pattern: 'aide', initialState: 'help' },
    { type: 'regex', pattern: '^CMD-[0-9]{4}$', caseSensitive: true, initialState: 'order' },
  ],
  states: {
    menu: {
      transitions: [
        { on: 'menu_choice', match: '1', nextState: 'starter' },
        { on: 'poll_vote', match: 'Business', nextState: 'business' },
        { on: 'text', nextState: 'fallback' },
      ],
    },
    help: { transitions: [] },
    order: { transitions: [] },
    starter: { transitions: [] },
    business: { transitions: [] },
    fallback: { transitions: [] },
  },
};

describe('Domain FSM Evaluator (Pure)', () => {
  it('matches keyword, exact and regex triggers deterministically', () => {
    expect(findMatchingTrigger(sampleFlow, 'Bonjour je veux voir le PACK svp')?.initialState).toBe('menu');
    expect(findMatchingTrigger(sampleFlow, 'packaging')).toBeNull();
    expect(findMatchingTrigger(sampleFlow, '  AIDE ')?.initialState).toBe('help');
    expect(findMatchingTrigger(sampleFlow, 'CMD-4021')?.initialState).toBe('order');
    expect(findMatchingTrigger(sampleFlow, 'cmd-4021')).toBeNull();
  });

  it('extracts numbered menu choices and evaluates state transitions', () => {
    expect(detectMenuChoice('1')).toBe('1');
    expect(detectMenuChoice('2. Pack Business')).toBe('2');
    expect(detectMenuChoice('Bonjour')).toBeNull();

    const menuDef = sampleFlow.states.menu!;
    expect(evaluateStateTransition(menuDef, { kind: 'menu_choice', value: '1' })?.nextState).toBe('starter');
    expect(evaluateStateTransition(menuDef, { kind: 'poll_vote', value: 'business' })?.nextState).toBe('business');
    expect(evaluateStateTransition(menuDef, { kind: 'text', value: 'autre chose' })?.nextState).toBe('fallback');
  });

  it('detects conversation expiration cleanly', () => {
    const now = new Date('2026-12-06T12:00:00Z');
    expect(isConversationExpired(new Date('2026-12-06T11:59:59Z'), now)).toBe(true);
    expect(isConversationExpired(new Date('2026-12-06T12:05:00Z'), now)).toBe(false);
  });
});
