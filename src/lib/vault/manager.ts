import type {
  AiSettings,
  AnswerBankEntry,
  CompanyProfile,
  EvidenceIndex,
  EvidenceItem,
  PriorQaPair,
  QuestionnaireProject,
  VaultConfig,
} from '../types';
import { APP_BRAND } from '../brand';
import { extractEvidenceDocument } from '../extract';
import { chunkEvidenceSections } from '../rag/chunker';
import { upsertBankEntry } from '../bank/matcher';
import { parseQuestionnaireFile } from '../questionnaire/parser';
import { createVaultBridge, type VaultBridge } from './bridge';
import {
  buildDemoQuestionnaireXlsx,
  DEMO_ANSWER_BANK,
  DEMO_COMPANY_PROFILE,
  DEMO_EVIDENCE_FILES,
} from './demoVault';

export const CONFIG_PATH = `${APP_BRAND.vaultHiddenDir}/config.json`;
export const INDEX_PATH = `${APP_BRAND.vaultHiddenDir}/index.json`;
export const PROFILE_PATH = 'profile.json';
export const BANK_PATH = 'answers/bank.json';

export function defaultAiSettings(): AiSettings {
  return {
    provider: 'ollama',
    baseUrl: 'http://localhost:11434',
    apiKey: '',
    model: 'qwen2.5:3b',
    embeddingEnabled: false,
    embeddingModel: 'all-minilm',
    concurrency: 1,
    responseStyle: 'standard',
    temperature: 0.1,
  };
}

export function defaultCompanyProfile(): CompanyProfile {
  return {
    companyName: '',
    productName: '',
    website: '',
    hostingProvider: '',
    dataRegions: '',
    certifications: [],
    encryptionAtRest: '',
    encryptionInTransit: '',
    authControls: '',
    backupRpoRto: '',
    penTestCadence: '',
    lastPenTestDate: '',
    incidentResponseSla: '',
    dataRetentionPolicy: '',
    aiDataPolicy: '',
    subprocessors: '',
    securityContactEmail: '',
    customNotes: '',
    updatedAt: new Date().toISOString(),
  };
}

export function defaultConfig(vaultPath: string): VaultConfig {
  return {
    vaultPath,
    storageMode: 'local',
    theme: 'system',
    ai: defaultAiSettings(),
    onboardingCompleted: false,
    lastOpenedQuestionnaireId: null,
  };
}

export function emptyEvidenceIndex(): EvidenceIndex {
  return {
    version: 1,
    items: [],
    chunks: [],
    updatedAt: new Date().toISOString(),
  };
}

export interface LoadedVaultState {
  vaultRoot: string;
  config: VaultConfig;
  profile: CompanyProfile;
  bank: AnswerBankEntry[];
  evidenceIndex: EvidenceIndex;
  questionnaires: QuestionnaireProject[];
  warnings: string[];
}

function safeJsonParse<T>(
  raw: string | null,
  fallback: T,
  label: string,
  warnings: string[]
): T {
  if (raw === null || raw.trim() === '') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    warnings.push(`Recovered default state because "${label}" contained invalid JSON.`);
    return fallback;
  }
}

export function sanitizeFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? 'document';
  const cleaned = base.replace(/[^\w.\- ()]/g, '_').replace(/\.\.+/g, '.').trim();
  return cleaned || 'document';
}

export class VaultManager {
  readonly bridge: VaultBridge;
  vaultRoot: string;

  constructor(bridge: VaultBridge = createVaultBridge(), vaultRoot = '') {
    this.bridge = bridge;
    this.vaultRoot = vaultRoot;
  }

  async initialize(preferredRoot?: string): Promise<LoadedVaultState> {
    const warnings: string[] = [];
    const rootCandidate = preferredRoot || (await this.bridge.defaultVaultPath());
    this.vaultRoot = await this.bridge.initVault(rootCandidate);

    const rawConfig = await this.bridge.readText(this.vaultRoot, CONFIG_PATH);
    const parsedConfig = safeJsonParse<Partial<VaultConfig>>(rawConfig, {}, CONFIG_PATH, warnings);
    const config: VaultConfig = {
      ...defaultConfig(this.vaultRoot),
      ...parsedConfig,
      vaultPath: this.vaultRoot,
      ai: {
        ...defaultAiSettings(),
        ...(parsedConfig.ai ?? {}),
      },
    };

    const rawProfile = await this.bridge.readText(this.vaultRoot, PROFILE_PATH);
    const profile: CompanyProfile = {
      ...defaultCompanyProfile(),
      ...safeJsonParse<Partial<CompanyProfile>>(rawProfile, {}, PROFILE_PATH, warnings),
    };

    const rawBank = await this.bridge.readText(this.vaultRoot, BANK_PATH);
    const bankParsed = safeJsonParse<unknown>(rawBank, [], BANK_PATH, warnings);
    const bank: AnswerBankEntry[] = Array.isArray(bankParsed) ? (bankParsed as AnswerBankEntry[]) : [];

    const rawIndex = await this.bridge.readText(this.vaultRoot, INDEX_PATH);
    const idxParsed = safeJsonParse<Partial<EvidenceIndex>>(rawIndex, {}, INDEX_PATH, warnings);
    const evidenceIndex: EvidenceIndex = {
      version: 1,
      items: Array.isArray(idxParsed.items) ? idxParsed.items : [],
      chunks: Array.isArray(idxParsed.chunks) ? idxParsed.chunks : [],
      embeddingModel: idxParsed.embeddingModel,
      updatedAt: idxParsed.updatedAt ?? new Date().toISOString(),
    };

    // Load all saved questionnaires from questionnaires/<id>/project.json
    const files = await this.bridge.listFiles(this.vaultRoot);
    const projectFiles = files.filter(
      (f) => f.rel_path.startsWith('questionnaires/') && f.rel_path.endsWith('/project.json')
    );

    const questionnaires: QuestionnaireProject[] = [];
    for (const pf of projectFiles) {
      const rawProj = await this.bridge.readText(this.vaultRoot, pf.rel_path);
      const proj = safeJsonParse<QuestionnaireProject | null>(rawProj, null, pf.rel_path, warnings);
      if (proj && proj.id && Array.isArray(proj.sheets)) {
        questionnaires.push(proj);
      }
    }
    questionnaires.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    // Auto-seed realistic sample workspace on first launch in browser preview mode.
    const isFreshVault =
      rawConfig === null &&
      rawProfile === null &&
      bank.length === 0 &&
      evidenceIndex.items.length === 0 &&
      questionnaires.length === 0;

    if (isFreshVault && !this.bridge.isDesktop) {
      return this.loadDemoWorkspace(config);
    }

    if (rawConfig === null) {
      await this.saveConfig(config);
    }

    return {
      vaultRoot: this.vaultRoot,
      config,
      profile,
      bank,
      evidenceIndex,
      questionnaires,
      warnings,
    };
  }

  async loadDemoWorkspace(existingConfig?: VaultConfig): Promise<LoadedVaultState> {
    const config = existingConfig ?? {
      ...defaultConfig(this.vaultRoot),
      onboardingCompleted: true,
    };
    const profile: CompanyProfile = { ...DEMO_COMPANY_PROFILE, updatedAt: new Date().toISOString() };
    const bank: AnswerBankEntry[] = DEMO_ANSWER_BANK.map((b) => ({ ...b }));

    await this.saveProfile(profile);
    await this.saveBank(bank);

    let index = emptyEvidenceIndex();
    const enc = new TextEncoder();
    for (const file of DEMO_EVIDENCE_FILES) {
      const bytes = enc.encode(file.content);
      const res = await this.addEvidenceFile(file.filename, bytes, index);
      index = res.index;
    }

    const demoXlsx = await buildDemoQuestionnaireXlsx();
    const project = await this.importQuestionnaire(demoXlsx.filename, demoXlsx.bytes);

    config.lastOpenedQuestionnaireId = project.id;
    await this.saveConfig(config);

    return {
      vaultRoot: this.vaultRoot,
      config,
      profile,
      bank,
      evidenceIndex: index,
      questionnaires: [project],
      warnings: [],
    };
  }

  async saveConfig(config: VaultConfig): Promise<void> {
    await this.bridge.writeText(this.vaultRoot, CONFIG_PATH, JSON.stringify(config, null, 2));
  }

  async saveProfile(profile: CompanyProfile): Promise<void> {
    await this.bridge.writeText(this.vaultRoot, PROFILE_PATH, JSON.stringify(profile, null, 2));
  }

  async saveBank(bank: AnswerBankEntry[]): Promise<void> {
    await this.bridge.writeText(this.vaultRoot, BANK_PATH, JSON.stringify(bank, null, 2));
  }

  async saveEvidenceIndex(index: EvidenceIndex): Promise<void> {
    await this.bridge.writeText(this.vaultRoot, INDEX_PATH, JSON.stringify(index, null, 2));
  }

  async saveQuestionnaire(project: QuestionnaireProject): Promise<void> {
    project.updatedAt = new Date().toISOString();
    await this.bridge.writeText(
      this.vaultRoot,
      `questionnaires/${project.id}/project.json`,
      JSON.stringify(project, null, 2)
    );
  }

  async readQuestionnaireSource(project: QuestionnaireProject): Promise<Uint8Array | null> {
    return this.bridge.readBinary(this.vaultRoot, project.sourceRelPath);
  }

  async importQuestionnaire(filename: string, bytes: Uint8Array): Promise<QuestionnaireProject> {
    const safeName = sanitizeFilename(filename);
    const id = `q_${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID().slice(0, 8) : Date.now().toString(36)}`;
    const ext = safeName.toLowerCase().endsWith('.tsv')
      ? 'tsv'
      : safeName.toLowerCase().endsWith('.csv')
        ? 'csv'
        : 'xlsx';
    const sourceRelPath = `questionnaires/${id}/source.${ext}`;

    await this.bridge.writeBinary(this.vaultRoot, sourceRelPath, bytes);
    const project = await parseQuestionnaireFile(safeName, bytes, sourceRelPath, id);
    await this.saveQuestionnaire(project);
    return project;
  }

  async deleteQuestionnaire(projectId: string): Promise<void> {
    await this.bridge.deleteDir(this.vaultRoot, `questionnaires/${projectId}`);
  }

  async addEvidenceFile(
    filename: string,
    bytes: Uint8Array,
    currentIndex: EvidenceIndex
  ): Promise<{ item: EvidenceItem; index: EvidenceIndex; priorPairs?: PriorQaPair[] }> {
    const safeName = sanitizeFilename(filename);
    const relPath = `evidence/${safeName}`;
    await this.bridge.writeBinary(this.vaultRoot, relPath, bytes);

    const extracted = await extractEvidenceDocument(safeName, bytes);
    const existingItem = currentIndex.items.find((i) => i.relPath === relPath);
    const itemId =
      existingItem?.id ??
      `ev_${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID().slice(0, 8) : Date.now().toString(36)}`;

    const chunks = chunkEvidenceSections(itemId, safeName, extracted.sections);
    const item: EvidenceItem = {
      id: itemId,
      filename: safeName,
      relPath,
      format: extracted.format,
      sizeBytes: bytes.byteLength,
      addedAt: new Date().toISOString(),
      chunkCount: chunks.length,
      warning: extracted.warning,
      summary: extracted.sections[0]?.text.slice(0, 180),
    };

    const nextIndex: EvidenceIndex = {
      ...currentIndex,
      items: [item, ...currentIndex.items.filter((i) => i.relPath !== relPath)],
      chunks: [...currentIndex.chunks.filter((c) => c.evidenceId !== itemId), ...chunks],
      updatedAt: new Date().toISOString(),
    };
    await this.saveEvidenceIndex(nextIndex);

    return { item, index: nextIndex, priorPairs: extracted.priorPairs };
  }

  async deleteEvidenceFile(item: EvidenceItem, currentIndex: EvidenceIndex): Promise<EvidenceIndex> {
    await this.bridge.deleteFile(this.vaultRoot, item.relPath);
    const nextIndex: EvidenceIndex = {
      ...currentIndex,
      items: currentIndex.items.filter((i) => i.id !== item.id),
      chunks: currentIndex.chunks.filter((c) => c.evidenceId !== item.id),
      updatedAt: new Date().toISOString(),
    };
    await this.saveEvidenceIndex(nextIndex);
    return nextIndex;
  }

  async reindexAllEvidence(currentIndex: EvidenceIndex): Promise<EvidenceIndex> {
    let next: EvidenceIndex = emptyEvidenceIndex();
    for (const item of currentIndex.items) {
      const bytes = await this.bridge.readBinary(this.vaultRoot, item.relPath);
      if (!bytes) continue;
      const extracted = await extractEvidenceDocument(item.filename, bytes);
      const chunks = chunkEvidenceSections(item.id, item.filename, extracted.sections);
      next = {
        ...next,
        items: [
          ...next.items,
          {
            ...item,
            chunkCount: chunks.length,
            warning: extracted.warning,
            summary: extracted.sections[0]?.text.slice(0, 180),
          },
        ],
        chunks: [...next.chunks, ...chunks],
      };
    }
    next.updatedAt = new Date().toISOString();
    await this.saveEvidenceIndex(next);
    return next;
  }

  async importPriorPairsToBank(
    pairs: PriorQaPair[],
    currentBank: AnswerBankEntry[],
    sourceName: string
  ): Promise<{ bank: AnswerBankEntry[]; addedCount: number }> {
    let next = [...currentBank];
    const beforeLen = next.length;
    for (const pair of pairs) {
      next = upsertBankEntry(next, {
        question: pair.question,
        canonicalStatus: pair.status,
        answer: pair.answer,
        category: pair.category || 'Imported',
        tags: ['imported'],
        evidenceRefs: [sourceName],
        owner: 'Imported',
        reviewCycleDays: 180,
        sourceQuestionnaire: sourceName,
      });
    }
    await this.saveBank(next);
    return { bank: next, addedCount: Math.max(0, next.length - beforeLen) };
  }
}
