import type { AnswerBankEntry, CompanyProfile } from '../types';
import { createWorkbook, writeWorkbookBytes } from '../questionnaire/exceljsCompat';

export interface DemoEvidenceFile {
  filename: string;
  content: string;
}

export const DEMO_COMPANY_PROFILE: CompanyProfile = {
  companyName: 'Acme Cloud Corp',
  productName: 'Acme Ledger Platform',
  website: 'https://acmecloud.example.com',
  hostingProvider: 'AWS (Amazon Web Services)',
  dataRegions: 'US-East (Virginia), EU-Central (Frankfurt)',
  certifications: ['SOC 2 Type II'],
  encryptionAtRest: 'AES-256 via AWS KMS with automatic annual key rotation',
  encryptionInTransit: 'TLS 1.3 enforced across all public APIs and web endpoints (TLS 1.2 minimum for legacy integrations)',
  authControls: 'SAML 2.0 / OIDC SSO, mandatory phishing-resistant MFA (WebAuthn/TOTP) for all staff, granular RBAC',
  backupRpoRto: 'RPO 1 hour (continuous WAL archiving + hourly snapshots) / RTO 4 hours',
  penTestCadence: 'Annual third-party grey-box & web application penetration test',
  lastPenTestDate: '2026-09-14',
  incidentResponseSla: 'Formal notification within 24 hours of confirming a security breach affecting customer data',
  dataRetentionPolicy: 'Customer data purged from active systems within 30 days of contract termination; encrypted backups expire within 90 days',
  aiDataPolicy: 'Customer data is strictly isolated and never used to train, fine-tune, or improve foundation AI models',
  subprocessors: 'AWS (hosting), Cloudflare (CDN/WAF), Stripe (billing), Datadog (observability)',
  securityContactEmail: 'security@acmecloud.example.com',
  customNotes: 'Acme Cloud Corp does NOT currently hold ISO 27001 or FedRAMP authorization. ISO 27001 readiness is planned for H2 2027.',
  updatedAt: '2026-12-25T00:00:00.000Z',
};

export const DEMO_EVIDENCE_FILES: DemoEvidenceFile[] = [
  {
    filename: 'SOC2-Type-II-Summary.md',
    content: `# SOC 2 Type II Audit Summary — Acme Cloud Corp

## Audit Scope & Period
Acme Cloud Corp completed its annual SOC 2 Type II examination covering Security, Availability, and Confidentiality trust services criteria for the period October 1, 2025 through September 30, 2026. The examination was performed by an independent AICPA-accredited CPA firm with zero material exceptions noted.

## Access Control & Identity
All workforce accounts authenticate through Okta SSO with mandatory hardware MFA (WebAuthn/FIDO2). Role-based access control (RBAC) enforces least privilege across production AWS accounts. Privileged access reviews are conducted quarterly and logged immutably. Offboarded employee sessions and SSO tokens are revoked automatically within 1 hour of HR termination notice.

## Enterprise Customer SSO
Enterprise plans support SAML 2.0 and OIDC single sign-on (SSO), SCIM user provisioning, IP allowlisting, and customizable session timeouts.

## Vulnerability Management & Pen Testing
An independent CREST-certified security firm performs annual grey-box penetration testing against the web application and APIs. The most recent test concluded September 14, 2026; all critical and high findings were remediated and re-tested prior to closure. Automated container and dependency scanning runs on every pull request.
`,
  },
  {
    filename: 'Information-Security-Policy.md',
    content: `# Information Security Policy v4.1

## Encryption & Key Management
All customer data at rest in Amazon RDS PostgreSQL, S3 object storage, and EBS volumes is encrypted using AES-256 managed through AWS KMS with automated annual key rotation. All data in transit between clients, edge nodes, and internal services is encrypted using TLS 1.3 (minimum TLS 1.2 permitted only for legacy webhook receivers).

## Secure SDLC & Change Management
All production code changes require peer code review, automated CI tests, SAST/SCA scanning, and branch protection approvals. Production deployments are automated through CI/CD pipelines with instant rollback capabilities. Developers do not have standing write access to production databases.

## Subprocessors & Third-Party Risk
Acme Cloud Corp maintains a public subprocessor list consisting of AWS, Cloudflare, Stripe, and Datadog. Customers receive at least 30 days' advance notice before adding a new subprocessor handling customer personal data. All critical vendors undergo annual security review and sign Data Processing Addenda (DPAs).

## AI & Model Training Policy
Acme Cloud Corp never uses customer data, prompts, documents, or outputs to train, fine-tune, or improve third-party or proprietary foundation AI models. Zero-data-retention API agreements are maintained with any optional inference subprocessors.
`,
  },
  {
    filename: 'Incident-Response-and-DR-Plan.md',
    content: `# Incident Response & Disaster Recovery Plan

## Security Incident Notification
Acme Cloud Corp maintains a documented Incident Response Plan (IRP) tested via tabletop exercises twice per year. In the event of a confirmed security incident impacting customer data, Acme Cloud Corp notifies affected customers within 24 hours via email (security@acmecloud.example.com) and status page updates, including initial root cause, scope, and containment steps.

## Backups, RPO, and RTO
Production databases run multi-AZ synchronous replication inside AWS us-east-1 (and eu-central-1 for EU-pinned tenants) with continuous WAL archiving and encrypted hourly snapshots replicated cross-region. Our validated Recovery Point Objective (RPO) is 1 hour and Recovery Time Objective (RTO) is 4 hours. Full disaster recovery restore drills are executed semi-annually.

## Data Retention & Deletion
Upon contract termination or verified customer deletion request, tenant data is permanently purged from active production systems within 30 days. Encrypted backup snapshots age out automatically within 90 days. Deletion certificates are available upon request.

## Audit Logging
Security-relevant application events, admin actions, and authentication attempts are captured in centralized immutable audit logs retained for 12 months and exported to SIEM alerting.
`,
  },
];

export const DEMO_ANSWER_BANK: AnswerBankEntry[] = [
  {
    id: 'bank_demo_soc2',
    question: 'Do you hold a current SOC 2 Type II attestation?',
    canonicalStatus: 'Yes',
    answer: 'Yes. Acme Cloud Corp holds a current SOC 2 Type II report covering Security, Availability, and Confidentiality (audit period Oct 1, 2025 – Sep 30, 2026) with zero exceptions. Available under NDA.',
    category: 'Compliance',
    tags: ['soc2', 'audit', 'compliance'],
    evidenceRefs: ['SOC2-Type-II-Summary.md'],
    owner: 'Security Team',
    lastVerified: '2026-10-15T00:00:00.000Z',
    reviewCycleDays: 180,
  },
  {
    id: 'bank_demo_mfa',
    question: 'Do you enforce multi-factor authentication (MFA) for all employee and privileged accounts?',
    canonicalStatus: 'Yes',
    answer: 'Yes. Hardware-backed MFA (WebAuthn/FIDO2) via Okta SSO is strictly enforced for all employees and privileged AWS administrators.',
    category: 'Access & Identity',
    tags: ['mfa', 'iam', 'okta'],
    evidenceRefs: ['SOC2-Type-II-Summary.md'],
    owner: 'Security Team',
    lastVerified: '2026-11-01T00:00:00.000Z',
    reviewCycleDays: 180,
  },
  {
    id: 'bank_demo_sso',
    question: 'Do you support SAML 2.0 SSO and SCIM provisioning for enterprise customers?',
    canonicalStatus: 'Yes',
    answer: 'Yes. Enterprise plans include SAML 2.0 and OIDC single sign-on (SSO) plus automated SCIM provisioning.',
    category: 'Access & Identity',
    tags: ['sso', 'saml', 'scim'],
    evidenceRefs: ['SOC2-Type-II-Summary.md'],
    owner: 'Product Security',
    lastVerified: '2026-11-10T00:00:00.000Z',
    reviewCycleDays: 180,
  },
  {
    id: 'bank_demo_enc_rest',
    question: 'Is customer data encrypted at rest using AES-256 or stronger?',
    canonicalStatus: 'Yes',
    answer: 'Yes. All customer data stored in RDS, S3, and EBS volumes is encrypted at rest using AES-256 with AWS KMS and automatic annual key rotation.',
    category: 'Data Protection',
    tags: ['encryption', 'aes256', 'kms'],
    evidenceRefs: ['Information-Security-Policy.md'],
    owner: 'Infra Team',
    lastVerified: '2026-10-20T00:00:00.000Z',
    reviewCycleDays: 180,
  },
  {
    id: 'bank_demo_pentest',
    question: 'Do you conduct annual independent third-party penetration testing?',
    canonicalStatus: 'Yes',
    answer: 'Yes. A CREST-certified independent firm conducts annual grey-box penetration tests (most recently completed Sep 14, 2026). All critical and high findings are remediated and re-tested prior to closure.',
    category: 'Vulnerability Management',
    tags: ['pentest', 'security-testing'],
    evidenceRefs: ['SOC2-Type-II-Summary.md'],
    owner: 'Security Team',
    lastVerified: '2026-10-01T00:00:00.000Z',
    reviewCycleDays: 180,
  },
  {
    id: 'bank_demo_ai',
    question: 'Is customer data ever used to train AI or machine learning models?',
    canonicalStatus: 'No',
    answer: 'No. Customer data, documents, and prompts are strictly isolated and never used to train or fine-tune proprietary or third-party AI models.',
    category: 'Privacy & AI',
    tags: ['ai', 'privacy', 'training'],
    evidenceRefs: ['Information-Security-Policy.md'],
    owner: 'Legal & Privacy',
    lastVerified: '2026-11-20T00:00:00.000Z',
    reviewCycleDays: 180,
  },
];

/**
 * Generates a realistic multi-sheet styled Excel workbook demonstrating cover sheet exclusion,
 * offset headers, merged section banners, cross-sheet & inline DataValidations, formulas,
 * pre-filled answers, Answer Bank matches, Evidence Vault matches, and intentional gaps.
 */
export async function buildDemoQuestionnaireXlsx(): Promise<{
  filename: string;
  bytes: Uint8Array;
}> {
  const wb = await createWorkbook();
  wb.creator = 'Northstar Financial Vendor Risk';

  // Sheet 1: Instructions / Cover (auto-excluded)
  const cover = wb.addWorksheet('Instructions');
  cover.getColumn(1).width = 90;
  cover.getCell('A1').value = 'Northstar Financial — Vendor Security Assessment (SIG Lite Sample)';
  cover.getCell('A1').font = { bold: true, size: 15 };
  cover.getCell('A3').value = 'Instructions for Vendor:';
  cover.getCell('A3').font = { bold: true };
  cover.getCell('A4').value = '1. Complete the "Status" (dropdown) and "Vendor Answer" columns on both control tabs.';
  cover.getCell('A5').value = '2. Reference supporting evidence documents in "Evidence / Artifacts".';
  cover.getCell('A6').value = '3. Do not delete formulas, merged headers, or dropdown lists.';
  cover.getCell('A8').value = 'Deadline: January 15, 2027';

  // Sheet 2: Lookup Lists (auto-excluded, powers cross-sheet dropdown validation)
  const lists = wb.addWorksheet('Lists');
  lists.getCell('A1').value = 'ResponseOptions';
  ['Yes', 'No', 'Partial', 'N/A'].forEach((v, idx) => {
    lists.getCell(`A${idx + 2}`).value = v;
  });

  // Sheet 3: Access & Identity (Header row 5, merged banners, cross-sheet dropdown, formula summary)
  const s1 = wb.addWorksheet('Access & Identity');
  s1.columns = [
    { width: 12 },
    { width: 20 },
    { width: 56 },
    { width: 14 },
    { width: 52 },
    { width: 28 },
  ];
  s1.getCell('A1').value = 'Northstar Financial — Access & Identity Controls';
  s1.getCell('A1').font = { bold: true, size: 13 };
  s1.getCell('A2').value = 'Total Answered:';
  s1.getCell('B2').value = { formula: 'COUNTA(D7:D18)', result: 1 };

  const headerRow1 = s1.getRow(5);
  headerRow1.values = [
    'Control ID',
    'Category',
    'Question',
    'Status',
    'Vendor Answer',
    'Evidence / Artifacts',
  ];
  headerRow1.font = { bold: true, color: { argb: 'FF17191D' } };
  headerRow1.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE8E5DE' },
  };
  s1.views = [{ state: 'frozen', ySplit: 5 }];

  const s1Items: Array<
    | { banner: string }
    | [string, string, string, string?, string?, string?]
  > = [
    { banner: 'Section 1 — Governance & Compliance' },
    ['GOV-01', 'Compliance', 'Do you hold a current SOC 2 Type II attestation?'],
    ['GOV-02', 'Compliance', 'Does your organization hold an active ISO 27001 certification?'],
    ['GOV-03', 'Compliance', 'Is your cloud service FedRAMP Moderate or High authorized?'],
    { banner: 'Section 2 — Authentication & Access Control' },
    ['IAM-01', 'Access & Identity', 'Do you enforce multi-factor authentication (MFA) for all employee and privileged accounts?'],
    ['IAM-02', 'Access & Identity', 'Do you support SAML 2.0 SSO and SCIM provisioning for enterprise customers?'],
    ['IAM-03', 'Access & Identity', 'How quickly are employee SSO sessions and tokens revoked upon termination?'],
    ['IAM-04', 'Access & Identity', 'How often do you perform privileged access reviews?', 'Yes', 'Quarterly privileged access reviews are conducted and logged immutably.', 'SOC2-Type-II-Summary.md'],
    ['IAM-05', 'Access & Identity', 'Do developers have standing write access to production customer databases?'],
    ['IAM-06', 'Access & Identity', 'Are security-relevant admin actions and login attempts logged immutably?'],
    ['IAM-07', 'Access & Identity', 'Do you conduct background checks on all overseas contractors prior to badge issuance?'],
  ];

  let curRow = 6;
  for (const item of s1Items) {
    if ('banner' in item) {
      s1.mergeCells(`A${curRow}:F${curRow}`);
      const c = s1.getCell(`A${curRow}`);
      c.value = item.banner;
      c.font = { bold: true, color: { argb: 'FF2C5282' } };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F4F6' },
      };
    } else {
      const [id, cat, q, status, ans, ev] = item;
      const r = s1.getRow(curRow);
      r.getCell(1).value = id;
      r.getCell(2).value = cat;
      r.getCell(3).value = q;
      if (status) r.getCell(4).value = status;
      if (ans) r.getCell(5).value = ans;
      if (ev) r.getCell(6).value = ev;
      r.getCell(4).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ["'Lists'!$A$2:$A$5"],
      };
      r.alignment = { wrapText: true, vertical: 'top' };
    }
    curRow++;
  }

  // Sheet 4: Data & Infrastructure (Header row 4, inline dropdown)
  const s2 = wb.addWorksheet('Data & Infrastructure');
  s2.columns = [
    { width: 12 },
    { width: 20 },
    { width: 56 },
    { width: 14 },
    { width: 52 },
    { width: 28 },
  ];
  s2.getCell('A1').value = 'Northstar Financial — Data Protection, DR & AI Governance';
  s2.getCell('A1').font = { bold: true, size: 13 };

  const headerRow2 = s2.getRow(4);
  headerRow2.values = [
    'Control ID',
    'Category',
    'Question',
    'Status',
    'Vendor Answer',
    'Evidence / Artifacts',
  ];
  headerRow2.font = { bold: true, color: { argb: 'FF17191D' } };
  headerRow2.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE8E5DE' },
  };
  s2.views = [{ state: 'frozen', ySplit: 4 }];

  const s2Items: Array<{ banner: string } | [string, string, string]> = [
    { banner: 'Section 3 — Encryption & Resilience' },
    ['DAT-01', 'Data Protection', 'Is customer data encrypted at rest using AES-256 or stronger?'],
    ['DAT-02', 'Data Protection', 'What TLS version encrypts customer data in transit?'],
    ['DR-01', 'Business Continuity', 'What are your documented Recovery Point Objective (RPO) and Recovery Time Objective (RTO)?'],
    ['DR-02', 'Incident Response', 'Within how many hours do you notify customers of a confirmed security breach?'],
    ['DR-03', 'Data Retention', 'How quickly is customer data purged from active systems after contract termination?'],
    { banner: 'Section 4 — Testing, Subprocessors & AI' },
    ['VUL-01', 'Vulnerability Mgmt', 'Do you conduct annual independent third-party penetration testing?'],
    ['SUB-01', 'Third-Party Risk', 'Who are your critical subprocessors and how much advance notice do you give before adding one?'],
    ['AI-01', 'Privacy & AI', 'Is customer data ever used to train AI or machine learning models?'],
    ['SOC-01', 'Physical Security', 'Do you maintain biometric turnstiles inside company-owned colocation data centers?'],
    ['LEG-01', 'Insurance', 'Do you maintain at least $10M in cyber liability insurance coverage?'],
  ];

  curRow = 5;
  for (const item of s2Items) {
    if ('banner' in item) {
      s2.mergeCells(`A${curRow}:F${curRow}`);
      const c = s2.getCell(`A${curRow}`);
      c.value = item.banner;
      c.font = { bold: true, color: { argb: 'FF2C5282' } };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F4F6' },
      };
    } else {
      const [id, cat, q] = item;
      const r = s2.getRow(curRow);
      r.getCell(1).value = id;
      r.getCell(2).value = cat;
      r.getCell(3).value = q;
      r.getCell(4).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Yes,No,Partial,N/A"'],
      };
      r.alignment = { wrapText: true, vertical: 'top' };
    }
    curRow++;
  }

  const bytes = await writeWorkbookBytes(wb);
  return {
    filename: 'Northstar-Financial-Security-Assessment.xlsx',
    bytes,
  };
}
