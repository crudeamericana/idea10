import { useState } from 'react';
import { Check, Save } from 'lucide-react';
import type { CompanyProfile } from '../lib/types';

interface CompanyProfileViewProps {
  profile: CompanyProfile;
  onSaveProfile: (next: CompanyProfile) => Promise<void>;
}

const KNOWN_CERTS = [
  'SOC 2 Type II',
  'SOC 2 Type I',
  'ISO 27001',
  'ISO 27017',
  'HIPAA',
  'GDPR Compliant',
  'PCI-DSS',
  'FedRAMP Moderate',
  'CCPA',
];

export function CompanyProfileView({ profile, onSaveProfile }: CompanyProfileViewProps) {
  const [draft, setDraft] = useState<CompanyProfile>(profile);
  const [savedFlash, setSavedFlash] = useState(false);

  const toggleCert = (cert: string) => {
    const has = draft.certifications.includes(cert);
    const next = {
      ...draft,
      certifications: has
        ? draft.certifications.filter((c) => c !== cert)
        : [...draft.certifications, cert],
    };
    setDraft(next);
  };

  const handleSave = async () => {
    const next = { ...draft, updatedAt: new Date().toISOString() };
    await onSaveProfile(next);
    setDraft(next);
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1800);
  };

  const field = (
    id: string,
    label: string,
    key: Exclude<keyof CompanyProfile, 'certifications' | 'updatedAt'>,
    placeholder = '',
    multiline = false
  ) => (
    <div>
      <label
        htmlFor={id}
        className="mb-1 block text-[11px] font-semibold uppercase tracking-wide"
        style={{ color: 'var(--ink-muted)' }}
      >
        {label}
      </label>
      {multiline ? (
        <textarea
          id={id}
          className="textarea-field !min-h-[72px]"
          placeholder={placeholder}
          value={draft[key]}
          onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        />
      ) : (
        <input
          id={id}
          type="text"
          className="input-field"
          placeholder={placeholder}
          value={draft[key]}
          onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        />
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-5">
      <div className="mx-auto w-full max-w-[900px] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="m-0 text-[18px] font-semibold tracking-tight">Company Security Profile</h2>
            <p className="m-0 mt-0.5 text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
              Canonical facts injected as <code className="font-mono-meta">[P1]</code> during grounded answer generation. Stored locally in <code className="font-mono-meta">profile.json</code>.
            </p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleSave}>
            {savedFlash ? <Check size={13} /> : <Save size={13} />}
            {savedFlash ? 'Saved' : 'Save Profile'}
          </button>
        </div>

        <div
          className="space-y-5 rounded-md border p-5"
          style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {field('prof-company', 'Company Name', 'companyName', 'Acme Cloud Corp')}
            {field('prof-product', 'Product / Platform', 'productName', 'Acme Ledger')}
            {field('prof-website', 'Website / Trust Center', 'website', 'https://acme.example.com')}
            {field('prof-contact', 'Security Contact Email', 'securityContactEmail', 'security@acme.example.com')}
            {field('prof-hosting', 'Cloud Hosting Provider', 'hostingProvider', 'AWS (Amazon Web Services)')}
            {field('prof-regions', 'Data Residency Regions', 'dataRegions', 'US-East, EU-Central')}
          </div>

          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
              Active Certifications &amp; Frameworks
            </div>
            <div className="flex flex-wrap gap-2">
              {KNOWN_CERTS.map((cert) => {
                const active = draft.certifications.includes(cert);
                return (
                  <button
                    key={cert}
                    type="button"
                    onClick={() => toggleCert(cert)}
                    className="rounded-full border px-3 py-1 text-[12px] font-medium transition-colors"
                    style={{
                      borderColor: active ? 'var(--status-ok)' : 'var(--border-strong)',
                      background: active ? 'var(--status-ok-soft)' : 'var(--bg-surface)',
                      color: active ? 'var(--status-ok)' : 'var(--ink-secondary)',
                    }}
                  >
                    {active ? '✓ ' : '+ '}
                    {cert}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {field('prof-enc-rest', 'Encryption at Rest', 'encryptionAtRest', 'AES-256 via AWS KMS', true)}
            {field('prof-enc-transit', 'Encryption in Transit', 'encryptionInTransit', 'TLS 1.3 enforced', true)}
            {field('prof-auth', 'Authentication, SSO & MFA', 'authControls', 'SAML 2.0, WebAuthn MFA, RBAC', true)}
            {field('prof-rpo', 'Backups / RPO / RTO', 'backupRpoRto', 'RPO 1h / RTO 4h', true)}
            {field('prof-pentest', 'Penetration Testing Cadence', 'penTestCadence', 'Annual third-party grey-box')}
            {field('prof-pentest-date', 'Last Penetration Test Date', 'lastPenTestDate', '2026-09-14')}
            {field('prof-ir', 'Incident Response Notification SLA', 'incidentResponseSla', 'Within 24 hours', true)}
            {field('prof-retention', 'Data Retention & Deletion Policy', 'dataRetentionPolicy', '30 days post-termination', true)}
          </div>

          {field('prof-ai', 'AI / Model Training Policy', 'aiDataPolicy', 'Customer data is never used to train foundation models.', true)}
          {field('prof-sub', 'Critical Subprocessors', 'subprocessors', 'AWS, Cloudflare, Stripe, Datadog', true)}
          {field('prof-notes', 'Explicit Non-Claims & Additional Notes', 'customNotes', 'e.g. We do NOT currently hold ISO 27001 or FedRAMP authorization.', true)}
        </div>
      </div>
    </div>
  );
}
