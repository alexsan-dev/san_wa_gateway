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

export function matchTrigger(trigger: FlowTrigger, incomingText: string): boolean {
  if (!incomingText.trim()) return false;
  const caseSensitive = trigger.caseSensitive ?? false;
  const haystack = normalizeText(incomingText, caseSensitive);
  const needle = normalizeText(trigger.pattern, caseSensitive);

  if (trigger.type === 'exact') {
    return haystack === needle;
  }
  if (trigger.type === 'keyword') {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const boundaryRe = new RegExp(`(^|\\s|[^\\p{L}\\p{N}])${escaped}($|\\s|[^\\p{L}\\p{N}])`, 'u');
    return boundaryRe.test(haystack);
  }
  try {
    const flags = caseSensitive ? 'u' : 'iu';
    const re = new RegExp(trigger.pattern, flags);
    return re.test(incomingText.trim());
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
