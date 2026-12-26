import { describe, expect, it } from 'vitest';
import { LocalAiClient } from '../client';
import { createOllamaPullParser, recommendTierForSystem } from '../hardware';
import type { AiTransportRequest, AiTransportResponse } from '../transport';

describe('LocalAiClient multi-provider adapters', () => {
  it('speaks Ollama /api/tags and /api/chat JSON mode', async () => {
    const calls: AiTransportRequest[] = [];
    const transport = async (req: AiTransportRequest): Promise<AiTransportResponse> => {
      calls.push(req);
      if (req.url.endsWith('/api/tags')) {
        return { ok: true, status: 200, body: JSON.stringify({ models: [{ name: 'qwen2.5:3b' }] }) };
      }
      return {
        ok: true,
        status: 200,
        body: JSON.stringify({ message: { content: '{"status":"Yes","answer":"Ok","confidence":"high","cited_ids":["1"],"gaps":[],"needs_review":false}' } }),
      };
    };

    const client = new LocalAiClient(
      {
        provider: 'ollama',
        baseUrl: 'http://localhost:11434/',
        apiKey: '',
        model: 'qwen2.5:3b',
        embeddingEnabled: false,
        embeddingModel: 'all-minilm',
        concurrency: 1,
        responseStyle: 'standard',
        temperature: 0.1,
      },
      transport
    );

    expect(await client.listModels()).toEqual(['qwen2.5:3b']);
    const reply = await client.chat([{ role: 'user', content: 'hi' }], { jsonMode: true });
    expect(reply).toContain('"status":"Yes"');
    expect(calls[1].url).toBe('http://localhost:11434/api/chat');
    expect(JSON.parse(calls[1].body!).format).toBe('json');
  });

  it('speaks OpenAI-compatible /v1/models and /v1/chat/completions with Bearer auth', async () => {
    const calls: AiTransportRequest[] = [];
    const client = new LocalAiClient(
      {
        provider: 'openai-compatible',
        baseUrl: 'https://api.example.com',
        apiKey: 'sk-test-123',
        model: 'gpt-4o-mini',
        embeddingEnabled: false,
        embeddingModel: '',
        concurrency: 3,
        responseStyle: 'concise',
        temperature: 0.0,
      },
      async (req) => {
        calls.push(req);
        if (req.url.endsWith('/v1/models')) {
          return { ok: true, status: 200, body: JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }) };
        }
        return {
          ok: true,
          status: 200,
          body: JSON.stringify({ choices: [{ message: { content: 'hello openai' } }] }),
        };
      }
    );

    expect(await client.listModels()).toEqual(['gpt-4o-mini']);
    expect(await client.chat([{ role: 'user', content: 'hi' }], { jsonMode: true })).toBe('hello openai');
    expect(calls[1].headers?.Authorization).toBe('Bearer sk-test-123');
    expect(JSON.parse(calls[1].body!).response_format).toEqual({ type: 'json_object' });
  });

  it('speaks Anthropic /v1/messages with x-api-key and anthropic-version headers', async () => {
    const calls: AiTransportRequest[] = [];
    const client = new LocalAiClient(
      {
        provider: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'sk-ant-abc',
        model: 'claude-sonnet-4-5',
        embeddingEnabled: false,
        embeddingModel: '',
        concurrency: 2,
        responseStyle: 'audit',
        temperature: 0.1,
      },
      async (req) => {
        calls.push(req);
        return {
          ok: true,
          status: 200,
          body: JSON.stringify({ content: [{ type: 'text', text: 'hello claude' }] }),
        };
      }
    );

    const out = await client.chat([
      { role: 'system', content: 'Strict rules.' },
      { role: 'user', content: 'Question' },
    ]);
    expect(out).toBe('hello claude');
    expect(calls[0].headers?.['x-api-key']).toBe('sk-ant-abc');
    expect(calls[0].headers?.['anthropic-version']).toBe('2023-06-01');
    const body = JSON.parse(calls[0].body!);
    expect(body.system).toBe('Strict rules.');
    expect(body.messages).toEqual([{ role: 'user', content: 'Question' }]);
  });
});

describe('hardware tiers and pull parser', () => {
  it('recommends matching Ollama model tier by RAM and disk', () => {
    const base = {
      os: 'macos',
      arch: 'aarch64',
      cpuCores: 8,
      availableRamGb: 6,
      freeDiskGb: 80,
      isAppleSilicon: true,
      gpuName: 'Apple Silicon Unified Memory',
      vramGb: null,
      ollamaInstalled: true,
      isEstimated: false,
    };
    expect(recommendTierForSystem({ ...base, totalRamGb: 8 }).chatModel).toBe('qwen2.5:1.5b');
    expect(recommendTierForSystem({ ...base, totalRamGb: 16 }).chatModel).toBe('qwen2.5:3b');
    expect(recommendTierForSystem({ ...base, totalRamGb: 24 }).chatModel).toBe('qwen2.5:7b');
    expect(recommendTierForSystem({ ...base, totalRamGb: 64 }).chatModel).toBe('qwen2.5:14b');
  });

  it('parses chunked NDJSON Ollama pull stream', () => {
    const events: Array<{ status: string; percent: number | null; done: boolean }> = [];
    const parse = createOllamaPullParser((p) => events.push({ status: p.status, percent: p.percent, done: p.done }));
    parse('{"status":"downloading","completed":50,"total":100}\n{"stat');
    parse('us":"success"}\n');
    expect(events).toEqual([
      { status: 'downloading', percent: 50, done: false },
      { status: 'success', percent: 100, done: true },
    ]);
  });
});
