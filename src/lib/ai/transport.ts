import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export interface AiTransportRequest {
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface AiTransportResponse {
  ok: boolean;
  status: number;
  body: string;
}

export type AiTransport = (req: AiTransportRequest) => Promise<AiTransportResponse>;

export type AiStreamTransport = (
  req: AiTransportRequest,
  onChunk: (chunk: string) => void,
  signal?: AbortSignal
) => Promise<number>;

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function createDefaultTransport(): AiTransport {
  if (isTauriRuntime()) {
    return async (req) =>
      invoke<AiTransportResponse>('ai_http_request', {
        req: {
          url: req.url,
          method: req.method,
          headers: req.headers,
          body: req.body,
          timeout_ms: req.timeoutMs,
        },
      });
  }

  return async (req) => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      req.timeoutMs ?? (req.method === 'GET' ? 10_000 : 120_000)
    );
    try {
      const res = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        signal: controller.signal,
      });
      const body = await res.text();
      return { ok: res.ok, status: res.status, body };
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createDefaultStreamTransport(): AiStreamTransport {
  if (isTauriRuntime()) {
    return async (req, onChunk, signal) => {
      const streamId = `s_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const unlisten = await listen<{ stream_id: string; chunk: string }>(
        'ai-stream-chunk',
        (event) => {
          if (event.payload.stream_id === streamId && !signal?.aborted) {
            onChunk(event.payload.chunk);
          }
        }
      );
      try {
        return await invoke<number>('ai_http_stream', {
          streamId,
          req: {
            url: req.url,
            method: req.method,
            headers: req.headers,
            body: req.body,
            timeout_ms: req.timeoutMs,
          },
        });
      } finally {
        unlisten();
      }
    };
  }

  return async (req, onChunk, signal) => {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
    }
    if (!res.body) return res.status;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      if (chunk) onChunk(chunk);
    }
    return res.status;
  };
}
