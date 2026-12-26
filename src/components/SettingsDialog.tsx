import { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, Download, Loader2, PlugZap, XCircle } from 'lucide-react';
import type { AiProvider, ResponseStyle, SystemProfile, ThemePreference, VaultConfig } from '../lib/types';
import {
  ANTHROPIC_CURATED_MODELS,
  defaultBaseUrlForProvider,
  LocalAiClient,
} from '../lib/ai/client';
import { recommendTierForSystem } from '../lib/ai/hardware';
import { ModalDialog } from './ModalDialog';

interface SettingsDialogProps {
  open: boolean;
  config: VaultConfig;
  systemProfile: SystemProfile | null;
  onClose: () => void;
  onSaveConfig: (next: VaultConfig) => Promise<void>;
  onThemeChange: (pref: ThemePreference) => void;
}

export function SettingsDialog({
  open,
  config,
  systemProfile,
  onClose,
  onSaveConfig,
  onThemeChange,
}: SettingsDialogProps) {
  const [draft, setDraft] = useState<VaultConfig>(config);
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'err'>('idle');
  const [testMessage, setTestMessage] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [pullState, setPullState] = useState<{ active: boolean; status: string; percent: number | null }>({
    active: false,
    status: '',
    percent: null,
  });

  useEffect(() => {
    if (open) {
      setDraft(config);
      setTestState('idle');
      setTestMessage('');
    }
  }, [open, config]);

  const tier = systemProfile ? recommendTierForSystem(systemProfile) : null;

  const updateAi = (patch: Partial<VaultConfig['ai']>) => {
    setDraft((prev) => ({
      ...prev,
      ai: { ...prev.ai, ...patch },
    }));
  };

  const handleProviderSwitch = (provider: AiProvider) => {
    const nextUrl = defaultBaseUrlForProvider(provider);
    const nextModel =
      provider === 'anthropic'
        ? ANTHROPIC_CURATED_MODELS[0]
        : provider === 'ollama'
          ? tier?.chatModel ?? 'qwen2.5:3b'
          : draft.ai.model;
    updateAi({ provider, baseUrl: nextUrl, model: nextModel });
    setModels(provider === 'anthropic' ? ANTHROPIC_CURATED_MODELS : []);
    setTestState('idle');
  };

  const handleTest = async () => {
    setTestState('testing');
    setTestMessage('');
    const client = new LocalAiClient(draft.ai);
    const res = await client.testConnection();
    if (res.ok) {
      setModels(res.models);
      setTestState('ok');
      setTestMessage(`Connected (${res.latencyMs}ms) · ${res.models.length} model(s) detected.`);
      if (!draft.ai.model && res.models[0]) {
        updateAi({ model: res.models[0] });
      }
    } else {
      setTestState('err');
      setTestMessage(res.error ?? 'Could not connect.');
    }
  };

  const handlePullRecommended = async () => {
    if (!tier || draft.ai.provider !== 'ollama') return;
    setPullState({ active: true, status: `Pulling ${tier.chatModel}…`, percent: 0 });
    try {
      const client = new LocalAiClient(draft.ai);
      await client.pullOllamaModel(tier.chatModel, (p) => {
        setPullState({ active: !p.done, status: p.status, percent: p.percent });
      });
      updateAi({ model: tier.chatModel });
      setTestState('ok');
      setTestMessage(`Downloaded ${tier.chatModel} successfully.`);
    } catch (err) {
      setPullState({ active: false, status: '', percent: null });
      setTestState('err');
      setTestMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSave = async () => {
    await onSaveConfig(draft);
    onThemeChange(draft.theme);
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="AI Engine, Hardware Setup & Appearance"
      subtitle="Run 100% locally via Ollama / LM Studio, or connect your own BYOK API key. Keys stay on this device."
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            Save Settings
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Hardware recommendation card */}
        {systemProfile && tier && (
          <div
            className="rounded-md border p-3"
            style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                  <Cpu size={14} style={{ color: 'var(--accent-primary)' }} />
                  Recommended Local Tier: {tier.label} (<code className="font-mono-meta">{tier.chatModel}</code>)
                </div>
                <div className="font-mono-meta text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {systemProfile.totalRamGb} GB RAM · {systemProfile.cpuCores} cores · {systemProfile.freeDiskGb} GB free disk
                  {systemProfile.isAppleSilicon ? ' · Apple Silicon' : ''}
                  {systemProfile.gpuName ? ` · ${systemProfile.gpuName}` : ''}
                </div>
                <p className="m-0 pt-0.5 text-[11.5px]" style={{ color: 'var(--ink-secondary)' }}>
                  {tier.summary}
                </p>
              </div>
              {draft.ai.provider === 'ollama' && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={pullState.active}
                  onClick={handlePullRecommended}
                >
                  {pullState.active ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                  {pullState.active ? `${pullState.percent ?? 0}%` : `Pull ${tier.chatModel}`}
                </button>
              )}
            </div>
            {pullState.active && (
              <div className="mt-2">
                <div className="mb-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {pullState.status}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--bg-subtle)' }}>
                  <div
                    className="h-full"
                    style={{
                      width: `${pullState.percent ?? 10}%`,
                      background: 'var(--accent-primary-solid)',
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Provider */}
        <div className="space-y-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
            AI Provider
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'ollama', label: 'Ollama (Local)' },
                { id: 'openai-compatible', label: 'LM Studio / OpenAI' },
                { id: 'anthropic', label: 'Anthropic BYOK' },
              ] as Array<{ id: AiProvider; label: string }>
            ).map((opt) => {
              const active = draft.ai.provider === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleProviderSwitch(opt.id)}
                  className="rounded-md border px-3 py-2 text-[12px] font-medium transition-colors"
                  style={{
                    borderColor: active ? 'var(--accent-primary)' : 'var(--border-strong)',
                    background: active ? 'var(--accent-primary-soft)' : 'var(--bg-elevated)',
                    color: active ? 'var(--accent-primary)' : 'var(--ink-primary)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void handleTest();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="set-url" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
                  Endpoint Base URL
                </label>
                <input
                  id="set-url"
                  name="endpoint-url"
                  type="text"
                  className="input-field font-mono-meta !text-[12px]"
                  value={draft.ai.baseUrl}
                  onChange={(e) => updateAi({ baseUrl: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="set-key" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
                  API Key {draft.ai.provider === 'ollama' ? '(Optional)' : '(BYOK)'}
                </label>
                <input
                  id="set-key"
                  name="api-key"
                  type="password"
                  autoComplete="off"
                  className="input-field font-mono-meta !text-[12px]"
                  placeholder={draft.ai.provider === 'ollama' ? 'Not needed for local Ollama' : 'sk-...'}
                  value={draft.ai.apiKey}
                  onChange={(e) => updateAi({ apiKey: e.target.value })}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="set-model" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
                  Model ID
                </label>
                <input
                  id="set-model"
                  name="model-id"
                  type="text"
                  list="idea10-models-list"
                  className="input-field font-mono-meta !text-[12px]"
                  value={draft.ai.model}
                  onChange={(e) => updateAi({ model: e.target.value })}
                />
                <datalist id="idea10-models-list">
                  {models.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
              <div className="flex items-end gap-2">
                <button
                  type="submit"
                  className="btn w-full"
                  disabled={testState === 'testing'}
                >
                  {testState === 'testing' ? <Loader2 size={13} className="animate-spin" /> : <PlugZap size={13} />}
                  Test Connection
                </button>
              </div>
            </div>
          </form>

          {testState !== 'idle' && testState !== 'testing' && (
            <div
              className="flex items-start gap-2 rounded-md border px-3 py-2 text-[12px]"
              style={{
                borderColor:
                  testState === 'ok'
                    ? 'color-mix(in srgb, var(--status-ok) 35%, transparent)'
                    : 'color-mix(in srgb, var(--status-err) 35%, transparent)',
                background: testState === 'ok' ? 'var(--status-ok-soft)' : 'var(--status-err-soft)',
                color: testState === 'ok' ? 'var(--status-ok)' : 'var(--status-err)',
              }}
            >
              {testState === 'ok' ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <XCircle size={14} className="mt-0.5 shrink-0" />}
              <span>{testMessage}</span>
            </div>
          )}
        </div>

        {/* Batch & Answer Style */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="set-style" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
              Answer Tone &amp; Length
            </label>
            <select
              id="set-style"
              className="select-field"
              value={draft.ai.responseStyle}
              onChange={(e) => updateAi({ responseStyle: e.target.value as ResponseStyle })}
            >
              <option value="concise">Concise (1–2 crisp sentences for cells)</option>
              <option value="standard">Standard (2–3 clear enterprise sentences)</option>
              <option value="audit">Audit-Formal (detailed control citations)</option>
            </select>
          </div>
          <div>
            <label htmlFor="set-conc" className="mb-1 block text-[11px] font-semibold uppercase" style={{ color: 'var(--ink-muted)' }}>
              Batch Concurrency ({draft.ai.concurrency})
            </label>
            <input
              id="set-conc"
              type="range"
              min={1}
              max={4}
              value={draft.ai.concurrency}
              onChange={(e) => updateAi({ concurrency: Number(e.target.value) })}
              className="mt-2 w-full"
            />
          </div>
        </div>

        {/* Tri-state Theme Control (Modern Web Guidance) */}
        <div>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
            Appearance Theme
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['system', 'light', 'dark'] as ThemePreference[]).map((pref) => {
              const active = draft.theme === pref;
              return (
                <button
                  key={pref}
                  type="button"
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, theme: pref }));
                    onThemeChange(pref);
                  }}
                  className="rounded-md border px-3 py-1.5 text-[12px] font-medium capitalize transition-colors"
                  style={{
                    borderColor: active ? 'var(--accent-primary)' : 'var(--border-strong)',
                    background: active ? 'var(--accent-primary-soft)' : 'var(--bg-elevated)',
                    color: active ? 'var(--accent-primary)' : 'var(--ink-primary)',
                  }}
                >
                  {pref}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
