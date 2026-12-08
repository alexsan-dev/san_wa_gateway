'use client';

import { FlowDefinitionSchema } from '@san/contracts';
import { useState } from 'react';

export function FlowDryRunTester({ definitionJson }: { readonly definitionJson: string }) {
  const [sampleInput, setSampleInput] = useState('Bonjour je veux voir le pack');
  const [result, setResult] = useState<string | null>(null);

  const runDryTest = () => {
    let raw: unknown;
    try {
      raw = JSON.parse(definitionJson);
    } catch {
      setResult('JSON invalide : impossible de simuler.');
      return;
    }
    const parsed = FlowDefinitionSchema.safeParse(raw);
    if (!parsed.success) {
      setResult(`Schéma invalide : ${parsed.error.issues[0]?.message ?? 'erreur'}`);
      return;
    }

    const text = sampleInput.trim();
    const matched = parsed.data.triggers.find((t) => {
      const h = t.caseSensitive ? text : text.toLowerCase();
      const n = t.caseSensitive ? t.pattern : t.pattern.toLowerCase();
      if (t.type === 'exact') return h === n;
      if (t.type === 'keyword') return h.includes(n);
      try {
        return new RegExp(t.pattern, t.caseSensitive ? 'u' : 'iu').test(text);
      } catch {
        return false;
      }
    });

    if (!matched) {
      setResult('Aucun déclencheur activé pour ce message.');
      return;
    }
    const actionsCount = parsed.data.states[matched.initialState]?.onEnter?.length ?? 0;
    setResult(`Déclenché -> état "${matched.initialState}" (${actionsCount} action(s) onEnter).`);
  };

  return (
    <div className="space-y-2 rounded-md border border-border bg-surface-subtle p-3">
      <p className="text-xs font-semibold text-on-surface">Testeur Local Trigger / FSM</p>
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          aria-label="Message client simulé"
          value={sampleInput}
          onChange={(e) => setSampleInput(e.target.value)}
          className="min-h-12 flex-1 rounded-sm border border-border bg-surface px-3 text-xs text-on-surface"
        />
        <button
          type="button"
          onClick={runDryTest}
          className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface px-4 text-xs font-semibold text-on-surface hover:border-border-focus"
        >
          Simuler Trigger
        </button>
      </div>
      {result ? <p className="font-mono text-xs text-accent">{result}</p> : null}
    </div>
  );
}
