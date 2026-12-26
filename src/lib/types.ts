export type AiProvider = 'ollama' | 'openai-compatible' | 'anthropic';

export type ResponseStyle = 'concise' | 'standard' | 'audit';

export type ThemePreference = 'system' | 'light' | 'dark';

export type StorageMode = 'local' | 'byo-cloud';

export interface AiSettings {
  provider: AiProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  embeddingEnabled: boolean;
  embeddingModel: string;
  concurrency: number;
  responseStyle: ResponseStyle;
  temperature: number;
}

export interface VaultConfig {
  vaultPath: string;
  storageMode: StorageMode;
  theme: ThemePreference;
  ai: AiSettings;
  onboardingCompleted: boolean;
  lastOpenedQuestionnaireId: string | null;
}

export interface CompanyProfile {
  companyName: string;
  productName: string;
  website: string;
  hostingProvider: string;
  dataRegions: string;
  certifications: string[];
  encryptionAtRest: string;
  encryptionInTransit: string;
  authControls: string;
  backupRpoRto: string;
  penTestCadence: string;
  lastPenTestDate: string;
  incidentResponseSla: string;
  dataRetentionPolicy: string;
  aiDataPolicy: string;
  subprocessors: string;
  securityContactEmail: string;
  customNotes: string;
  updatedAt: string;
}

export type EvidenceFormat = 'pdf' | 'docx' | 'md' | 'txt' | 'csv' | 'xlsx' | 'json';

export interface EvidenceSection {
  locator: string;
  heading?: string;
  text: string;
}

export interface EvidenceItem {
  id: string;
  filename: string;
  relPath: string;
  format: EvidenceFormat;
  sizeBytes: number;
  addedAt: string;
  chunkCount: number;
  warning?: string;
  summary?: string;
}

export interface EvidenceChunk {
  id: string;
  evidenceId: string;
  filename: string;
  locator: string;
  heading?: string;
  text: string;
  embedding?: number[];
}

export interface EvidenceIndex {
  version: number;
  items: EvidenceItem[];
  chunks: EvidenceChunk[];
  embeddingModel?: string;
  updatedAt: string;
}

export interface AnswerBankEntry {
  id: string;
  question: string;
  canonicalStatus: string;
  answer: string;
  category: string;
  tags: string[];
  evidenceRefs: string[];
  owner: string;
  lastVerified: string;
  reviewCycleDays: number;
  sourceQuestionnaire?: string;
}

export type ReviewStatus = 'unanswered' | 'draft' | 'needs_review' | 'approved' | 'error';

export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'none';

export type MatchType = 'none' | 'bank' | 'evidence' | 'profile' | 'hybrid' | 'human';

export interface RowCitation {
  id: string; // e.g. "1", "B1", "P1"
  sourceType: 'evidence' | 'bank' | 'profile';
  sourceName: string;
  locator: string;
  excerpt: string;
  score: number;
}

export interface QuestionRow {
  id: string;
  sheetName: string;
  excelRow: number; // 1-based row number in original workbook/CSV
  rowKey: string; // Human-visible control ID (e.g. "AC-01")
  section: string;
  category: string;
  question: string;
  guidance: string;
  allowedStatuses: string[];
  existingStatus: string;
  existingAnswer: string;
  existingEvidence: string;
  // Draft / working values
  statusValue: string | null;
  answerValue: string;
  evidenceRefValue: string;
  // Quality & provenance metadata
  confidence: ConfidenceLevel;
  reviewStatus: ReviewStatus;
  matchType: MatchType;
  reviewReason?: string;
  gaps: string[];
  citations: RowCitation[];
  smeHint?: string;
  lastError?: string;
  updatedAt: string;
  approvedAt?: string;
}

export interface ColumnMapping {
  headerRow: number; // 1-based
  idCol: number | null; // 1-based column index
  categoryCol: number | null;
  questionCol: number | null;
  guidanceCol: number | null;
  statusCol: number | null;
  answerCol: number | null;
  evidenceCol: number | null;
  allowedStatuses: string[];
  autoDetected: boolean;
}

export interface SheetPreviewRow {
  excelRow: number;
  cells: string[];
}

export interface ParsedSheet {
  name: string;
  included: boolean;
  classification: 'questionnaire' | 'cover' | 'reference' | 'empty';
  classificationReason?: string;
  totalRows: number;
  totalCols: number;
  headers: string[];
  mapping: ColumnMapping;
  previewRows: SheetPreviewRow[];
  rows: QuestionRow[];
}

export type QuestionnaireFormat = 'xlsx' | 'csv' | 'tsv';

export interface QuestionnaireProject {
  id: string;
  title: string;
  originalFilename: string;
  sourceRelPath: string;
  format: QuestionnaireFormat;
  createdAt: string;
  updatedAt: string;
  sheets: ParsedSheet[];
}

export type ExportPolicy = 'all' | 'approved_only' | 'prefix_draft' | 'blank_flagged';

export interface ExportOptions {
  policy: ExportPolicy;
  appendCitations: boolean;
  csvFormulaShield: boolean;
  includeUnansweredGaps: boolean;
}

export interface BatchProgress {
  status: 'idle' | 'running' | 'paused' | 'completed' | 'cancelled';
  mode: 'ai' | 'bank_only';
  total: number;
  completed: number;
  succeeded: number;
  bankReused: number;
  flagged: number;
  failed: number;
  currentRowId: string | null;
  currentLabel: string;
  startedAt: number | null;
}

export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface SystemProfile {
  os: string;
  arch: string;
  cpuCores: number;
  totalRamGb: number;
  availableRamGb: number;
  freeDiskGb: number;
  isAppleSilicon: boolean;
  gpuName: string | null;
  vramGb: number | null;
  ollamaInstalled: boolean;
  isEstimated: boolean;
}

export interface VaultFileEntry {
  rel_path: string;
  folder: string;
  name: string;
  size: number;
  modified_ms: number;
}

export interface DetectedCloudFolder {
  provider: string;
  path: string;
}

export interface PriorQaPair {
  question: string;
  status: string;
  answer: string;
  category: string;
  sourceSheet: string;
}
