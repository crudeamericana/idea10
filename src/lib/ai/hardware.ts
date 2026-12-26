import type { SystemProfile } from '../types';

export interface HardwareTierRecommendation {
  id: 'ultra-light' | 'balanced' | 'quality' | 'pro';
  label: string;
  chatModel: string;
  embeddingModel: string;
  minRamGb: number;
  summary: string;
  approxDownloadGb: number;
}

export const HARDWARE_TIERS: HardwareTierRecommendation[] = [
  {
    id: 'ultra-light',
    label: 'Ultra-Light',
    chatModel: 'qwen2.5:1.5b',
    embeddingModel: 'all-minilm',
    minRamGb: 0,
    summary: 'Fastest local answers on 8 GB laptops; relies heavily on Answer Bank & strict evidence grounding.',
    approxDownloadGb: 1.1,
  },
  {
    id: 'balanced',
    label: 'Balanced',
    chatModel: 'qwen2.5:3b',
    embeddingModel: 'all-minilm',
    minRamGb: 12,
    summary: 'Great speed and crisp compliance phrasing for 16 GB Apple Silicon Macs and modern PCs.',
    approxDownloadGb: 2.1,
  },
  {
    id: 'quality',
    label: 'Quality',
    chatModel: 'qwen2.5:7b',
    embeddingModel: 'nomic-embed-text',
    minRamGb: 20,
    summary: 'High-accuracy enterprise security nuance and multi-clause evidence synthesis.',
    approxDownloadGb: 5.0,
  },
  {
    id: 'pro',
    label: 'Pro',
    chatModel: 'qwen2.5:14b',
    embeddingModel: 'nomic-embed-text',
    minRamGb: 32,
    summary: 'Best local audit accuracy for complex SOC 2 / CAIQ questionnaires on 32 GB+ machines.',
    approxDownloadGb: 9.3,
  },
];

export function recommendTierForSystem(profile: SystemProfile): HardwareTierRecommendation {
  const effectiveRam =
    profile.vramGb && profile.vramGb >= 8 ? Math.max(profile.totalRamGb, profile.vramGb * 2) : profile.totalRamGb;

  if (effectiveRam >= 32 && profile.freeDiskGb >= 12) return HARDWARE_TIERS[3];
  if (effectiveRam >= 20 && profile.freeDiskGb >= 7) return HARDWARE_TIERS[2];
  if (effectiveRam >= 12 && profile.freeDiskGb >= 4) return HARDWARE_TIERS[1];
  return HARDWARE_TIERS[0];
}

export interface PullProgress {
  status: string;
  completed?: number;
  total?: number;
  percent: number | null;
  done: boolean;
}

export function createOllamaPullParser(onProgress: (p: PullProgress) => void) {
  let buffer = '';
  return (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      try {
        const obj = JSON.parse(line) as {
          status?: string;
          completed?: number;
          total?: number;
          error?: string;
        };
        if (obj.error) {
          throw new Error(obj.error);
        }
        const status = obj.status ?? 'downloading';
        const percent =
          typeof obj.completed === 'number' && typeof obj.total === 'number' && obj.total > 0
            ? Math.min(100, Math.round((obj.completed / obj.total) * 100))
            : status === 'success'
              ? 100
              : null;
        onProgress({
          status,
          completed: obj.completed,
          total: obj.total,
          percent,
          done: status === 'success',
        });
      } catch (err) {
        if (err instanceof SyntaxError) continue;
        throw err;
      }
    }
  };
}
