'use client';

import { FlowDefinitionSchema } from '@san/contracts';
import { useState } from 'react';
import { useI18n } from '../../i18n/i18n-context';

export function FlowDryRunTester({ definitionJson }: { readonly definitionJson: string }) {
  const { t } = useI18n();
  const [customSample, setCustomSample] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const sampleInput = customSample ?? t.flows.dryRun.defaultSample;

  const runDryTest = () => {
    let raw: unknown;
    try {
      raw = JSON.parse(definitionJson);
    } catch {
      setResult(t.flows.dryRun.invalidJson);
      return;
    }
    const parsed = FlowDefinitionSchema.safeParse(raw);
    if (!parsed.success) {
      setResult(`${t.flows.dryRun.invalidSchemaPrefix} ${parsed.error.issues[0]?.message ?? 'error'}`);
      return;
    }

    const text = sampleInput.trim();
    const matched = parsed.data.triggers.find((tr) => {
      const h = tr.caseSensitive ? text : text.toLowerCase();
      const n = tr.caseSensitive ? tr.pattern : tr.pattern.toLowerCase();
      if (tr.type === 'exact') return h === n;
      if (tr.type === 'keyword') return h.includes(n);
      try {
        return new RegExp(tr.pattern, tr.caseSensitive ? 'u' : 'iu').test(text);
      } catch {
        return false;
      }
    });

    if (!matched) {
      setResult(t.flows.dryRun.noMatch);
      return;
    }
    const actionsCount = parsed.data.states[matched.initialState]?.onEnter?.length ?? 0;
    setResult(`${t.flows.dryRun.matchedPrefix} "${matched.initialState}" (${actionsCount} ${t.flows.dryRun.actionsSuffix})`);
  };

  return (
    <div className="space-y-2 rounded-md border border-border bg-surface-subtle p-3">
      <p className="text-xs font-semibold text-on-surface">{t.flows.dryRun.title}</p>
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          aria-label={t.flows.dryRun.inputAria}
          value={sampleInput}
          onChange={(e) => setCustomSample(e.target.value)}
          className="min-h-12 flex-1 rounded-sm border border-border bg-surface px-3 text-xs text-on-surface"
        />
        <button
          type="button"
          onClick={runDryTest}
          className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface px-4 text-xs font-semibold text-on-surface hover:border-border-focus"
        >
          {t.flows.dryRun.runButton}
        </button>
      </div>
      {result ? <p className="font-mono text-xs text-accent">{result}</p> : null}
    </div>
  );
}
