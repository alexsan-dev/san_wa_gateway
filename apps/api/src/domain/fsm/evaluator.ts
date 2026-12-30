import type { FlowDefinition, FlowStateDefinition, FlowTransition, FlowTrigger } from '@san/contracts';

export type FsmInputEvent =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'menu_choice'; readonly value: string }
  | { readonly kind: 'poll_vote'; readonly value: string }
  | { readonly kind: 'webhook_ok'; readonly value?: string }
  | { readonly kind: 'webhook_error'; readonly value?: string };

export function normalizeText(text: string, caseSensitive = false): string {
  const trimmed = text.trim();
  return caseSensitive ? trimmed : trimmed.toLowerCase();
}

export function detectMenuChoice(text: string): string | null {
  const trimmed = text.trim();
  const m = trimmed.match(/^([1-9]\d?)(?:[.)\s]|$)/);
  return m?.[1] ?? null;
}

const MAX_TRIGGER_TEXT_LEN = 2000;
const MAX_REGEX_PATTERN_LEN = 200;

export function isSafeRegexPattern(pattern: string): boolean {
  if (!pattern || pattern.length > MAX_REGEX_PATTERN_LEN) return false;
  if (/\\[1-9]/.test(pattern)) return false;
  if (/\(\?<[=!]/.test(pattern)) return false;
  // Linear-time structural check: reject nested/quantified groups, alternation-quantified groups,
  // adjacent quantifiers, and excessive wildcard/quantifier counts that trigger catastrophic backtracking.
  const groupStack: boolean[] = [];
  let quantifierCount = 0;
  let wildcardQuantifiers = 0;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '(') {
      groupStack.push(false);
      continue;
    }
    if (ch === '|') {
      if (groupStack.length > 0) groupStack[groupStack.length - 1] = true;
      continue;
    }
    if (ch === ')') {
      const hasComplexInside = groupStack.pop() ?? false;
      const next = pattern[i + 1] ?? '';
      if (hasComplexInside && (next === '+' || next === '*' || next === '?' || next === '{')) {
        return false;
      }
      if (groupStack.length > 0 && hasComplexInside) groupStack[groupStack.length - 1] = true;
      continue;
    }
    if (ch === '+' || ch === '*' || ch === '?' || ch === '{') {
      const prev = pattern[i - 1] ?? '';
      if (prev === '+' || prev === '*' || prev === '?' || prev === '}') return false;
      quantifierCount++;
      if (prev === '.') wildcardQuantifiers++;
      if (quantifierCount > 3 || wildcardQuantifiers > 1) return false;
      if (groupStack.length > 0) groupStack[groupStack.length - 1] = true;
    }
  }
  try {
    new RegExp(pattern, 'u');
    return true;
  } catch {
    return false;
  }
}

export function matchTrigger(trigger: FlowTrigger, incomingText: string): boolean {
  const capped = incomingText.trim().slice(0, MAX_TRIGGER_TEXT_LEN);
  if (!capped) return false;
  const caseSensitive = trigger.caseSensitive ?? false;
  const haystack = normalizeText(capped, caseSensitive);
  const needle = normalizeText(trigger.pattern, caseSensitive);

  if (trigger.type === 'exact') {
    return haystack === needle;
  }
  if (trigger.type === 'keyword') {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const boundaryRe = new RegExp(`(^|\\s|[^\\p{L}\\p{N}])${escaped}($|\\s|[^\\p{L}\\p{N}])`, 'u');
    return boundaryRe.test(haystack);
  }
  if (!isSafeRegexPattern(trigger.pattern)) {
    return false;
  }
  try {
    const flags = caseSensitive ? 'u' : 'iu';
    const re = new RegExp(trigger.pattern, flags);
    return re.test(capped);
  } catch {
    return false;
  }
}

export function findMatchingTrigger(definition: FlowDefinition, incomingText: string): FlowTrigger | null {
  for (const trigger of definition.triggers) {
    if (matchTrigger(trigger, incomingText)) {
      return trigger;
    }
  }
  return null;
}

export function evaluateStateTransition(
  stateDef: FlowStateDefinition,
  event: FsmInputEvent
): FlowTransition | null {
  for (const transition of stateDef.transitions) {
    if (transition.on !== event.kind) continue;
    if (transition.match === undefined) return transition;
    const expected = normalizeText(transition.match, false);
    const actual = normalizeText(event.value ?? '', false);
    if (expected === actual) {
      return transition;
    }
  }
  return null;
}

export function isConversationExpired(expiresAt: Date, now: Date = new Date()): boolean {
  return expiresAt.getTime() <= now.getTime();
}
