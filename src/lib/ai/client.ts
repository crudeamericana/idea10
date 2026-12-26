import type { AiMessage, AiSettings } from '../types';
import { createOllamaPullParser, type PullProgress } from './hardware';
import {
  createDefaultStreamTransport,
  createDefaultTransport,
  type AiStreamTransport,
  type AiTransport,
} from './transport';

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  models: string[];
  error?: string;
}

export interface ChatOptions {
  temperature?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
  maxTokens?: number;
}

export const ANTHROPIC_CURATED_MODELS = [
  'claude-sonnet-4-5',
  'claude-haiku-4-5',
  'claude-opus-4-5',
];

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function defaultBaseUrlForProvider(provider: AiSettings['provider']): string {
  if (provider === 'ollama') return 'http://localhost:11434';
  if (provider === 'anthropic') return 'https://api.anthropic.com';
  return 'http://localhost:1234';
}

export class LocalAiClient {
  private readonly settings: AiSettings;
  private readonly transport: AiTransport;
  private readonly streamTransport: AiStreamTransport | null;

  constructor(
    settings: AiSettings,
    transport?: AiTransport,
    streamTransport?: AiStreamTransport
  ) {
    this.settings = settings;
    this.transport = transport ?? createDefaultTransport();
    this.streamTransport = streamTransport ?? (transport ? null : createDefaultStreamTransport());
  }

  private headers(contentTypeJson = false): Record<string, string> {
    const out: Record<string, string> = {};
    if (contentTypeJson) out['Content-Type'] = 'application/json';
    const key = this.settings.apiKey?.trim();
    if (this.settings.provider === 'anthropic') {
      out['anthropic-version'] = '2023-06-01';
      if (key) out['x-api-key'] = key;
    } else if (key) {
      out.Authorization = `Bearer ${key}`;
    }
    return out;
  }

  async listModels(): Promise<string[]> {
    const base = normalizeBaseUrl(
      this.settings.baseUrl || defaultBaseUrlForProvider(this.settings.provider)
    );
    if (!base) throw new Error('AI Base URL is empty.');

    if (this.settings.provider === 'ollama') {
      const res = await this.transport({
        url: `${base}/api/tags`,
        method: 'GET',
        headers: this.headers(false),
        timeoutMs: 8_000,
      });
      if (!res.ok) {
        throw new Error(`Ollama returned HTTP ${res.status}: ${res.body.slice(0, 200)}`);
      }
      const parsed = JSON.parse(res.body) as { models?: Array<{ name?: string }> };
      return (parsed.models ?? []).map((m) => m.name ?? '').filter(Boolean);
    }

    if (this.settings.provider === 'anthropic') {
      if (!this.settings.apiKey?.trim()) {
        throw new Error('Anthropic API key is required.');
      }
      const res = await this.transport({
        url: `${base}/v1/models`,
        method: 'GET',
        headers: this.headers(false),
        timeoutMs: 8_000,
      });
      if (!res.ok) {
        throw new Error(`Anthropic returned HTTP ${res.status}: ${res.body.slice(0, 200)}`);
      }
      const parsed = JSON.parse(res.body) as { data?: Array<{ id?: string }> };
      const ids = (parsed.data ?? []).map((m) => m.id ?? '').filter(Boolean);
      return ids.length > 0 ? ids : ANTHROPIC_CURATED_MODELS;
    }

    const res = await this.transport({
      url: `${base}/v1/models`,
      method: 'GET',
      headers: this.headers(false),
      timeoutMs: 8_000,
    });
    if (!res.ok) {
      throw new Error(`OpenAI-compatible endpoint returned HTTP ${res.status}: ${res.body.slice(0, 200)}`);
    }
    const parsed = JSON.parse(res.body) as { data?: Array<{ id?: string }> };
    return (parsed.data ?? []).map((m) => m.id ?? '').filter(Boolean);
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = performance.now();
    try {
      const models = await this.listModels();
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - started),
        models,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        models: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async chat(messages: AiMessage[], options: ChatOptions = {}): Promise<string> {
    const base = normalizeBaseUrl(
      this.settings.baseUrl || defaultBaseUrlForProvider(this.settings.provider)
    );
    if (!base) throw new Error('AI Base URL is empty.');
    if (!this.settings.model.trim()) throw new Error('No AI model selected.');

    const temperature = options.temperature ?? this.settings.temperature ?? 0.1;
    const timeoutMs = options.timeoutMs ?? 90_000;

    if (this.settings.provider === 'ollama') {
      const payload: Record<string, unknown> = {
        model: this.settings.model,
        messages,
        stream: false,
        options: {
          temperature,
          num_predict: options.maxTokens ?? 768,
        },
      };
      if (options.jsonMode) payload.format = 'json';

      const res = await this.transport({
        url: `${base}/api/chat`,
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify(payload),
        timeoutMs,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.body.slice(0, 240)}`);
      }
      const parsed = JSON.parse(res.body) as { message?: { content?: string } };
      return parsed.message?.content ?? '';
    }

    if (this.settings.provider === 'anthropic') {
      const systemText = messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n\n');
      const userMessages = messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role, content: m.content }));

      const payload: Record<string, unknown> = {
        model: this.settings.model,
        max_tokens: options.maxTokens ?? 1024,
        temperature,
        messages: userMessages,
      };
      if (systemText) payload.system = systemText;

      const res = await this.transport({
        url: `${base}/v1/messages`,
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify(payload),
        timeoutMs,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.body.slice(0, 240)}`);
      }
      const parsed = JSON.parse(res.body) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      return (parsed.content ?? [])
        .filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('');
    }

    // OpenAI-compatible (LM Studio, OpenAI, Gemini OpenAI endpoint, OpenRouter, vLLM)
    const payload: Record<string, unknown> = {
      model: this.settings.model,
      messages,
      temperature,
      max_tokens: options.maxTokens ?? 1024,
    };
    if (options.jsonMode) {
      payload.response_format = { type: 'json_object' };
    }

    const res = await this.transport({
      url: `${base}/v1/chat/completions`,
      method: 'POST',
      headers: this.headers(true),
      body: JSON.stringify(payload),
      timeoutMs,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.body.slice(0, 240)}`);
    }
    const parsed = JSON.parse(res.body) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return parsed.choices?.[0]?.message?.content ?? '';
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const base = normalizeBaseUrl(
      this.settings.baseUrl || defaultBaseUrlForProvider(this.settings.provider)
    );
    const model = this.settings.embeddingModel.trim();
    if (!model || this.settings.provider === 'anthropic') return [];

    if (this.settings.provider === 'ollama') {
      const res = await this.transport({
        url: `${base}/api/embed`,
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify({ model, input: texts }),
        timeoutMs: 60_000,
      });
      if (!res.ok) {
        throw new Error(`Embedding HTTP ${res.status}: ${res.body.slice(0, 200)}`);
      }
      const parsed = JSON.parse(res.body) as { embeddings?: number[][] };
      return parsed.embeddings ?? [];
    }

    const res = await this.transport({
      url: `${base}/v1/embeddings`,
      method: 'POST',
      headers: this.headers(true),
      body: JSON.stringify({ model, input: texts }),
      timeoutMs: 60_000,
    });
    if (!res.ok) {
      throw new Error(`Embedding HTTP ${res.status}: ${res.body.slice(0, 200)}`);
    }
    const parsed = JSON.parse(res.body) as { data?: Array<{ embedding: number[] }> };
    return (parsed.data ?? []).map((d) => d.embedding);
  }

  async pullOllamaModel(
    modelName: string,
    onProgress: (p: PullProgress) => void,
    signal?: AbortSignal
  ): Promise<void> {
    if (this.settings.provider !== 'ollama') {
      throw new Error('In-app model downloads are supported for Ollama.');
    }
    if (!this.streamTransport) {
      throw new Error('Streaming transport is unavailable.');
    }
    const base = normalizeBaseUrl(this.settings.baseUrl || 'http://localhost:11434');
    const parse = createOllamaPullParser(onProgress);
    await this.streamTransport(
      {
        url: `${base}/api/pull`,
        method: 'POST',
        headers: this.headers(true),
        body: JSON.stringify({ name: modelName.trim(), stream: true }),
        timeoutMs: 600_000,
      },
      parse,
      signal
    );
  }
}
