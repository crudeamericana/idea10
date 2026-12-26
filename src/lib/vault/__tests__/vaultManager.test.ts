import { describe, expect, it } from 'vitest';
import { VaultManager, PROFILE_PATH, BANK_PATH } from '../manager';
import { createVaultBridge } from '../bridge';
import { generateRowAnswer } from '../../engine/generator';

describe('VaultManager and Demo Workspace', () => {
  it('seeds a realistic multi-sheet XLSX demo workspace with working bank reuse and zero-evidence gap detection', async () => {
    const bridge = createVaultBridge();
    const root = `browser://test-vault-${Date.now()}`;
    const mgr = new VaultManager(bridge, root);
    const state = await mgr.initialize(root);

    expect(state.questionnaires).toHaveLength(1);
    const proj = state.questionnaires[0];
    expect(proj.format).toBe('xlsx');
    expect(proj.sheets.find((s) => s.name === 'Instructions')?.included).toBe(false);
    expect(proj.sheets.find((s) => s.name === 'Lists')?.included).toBe(false);
    expect(proj.sheets.find((s) => s.name === 'Access & Identity')?.included).toBe(true);
    expect(proj.sheets.find((s) => s.name === 'Data & Infrastructure')?.included).toBe(true);
    expect(state.evidenceIndex.items).toHaveLength(3);
    expect(state.evidenceIndex.chunks.length).toBeGreaterThanOrEqual(6);
    expect(state.bank).toHaveLength(6);

    // Ensure untouched source.xlsx binary persisted cleanly
    const sourceBytes = await mgr.readQuestionnaireSource(proj);
    expect(sourceBytes).not.toBeNull();
    expect(sourceBytes!.byteLength).toBeGreaterThan(2000);

    // Verify demo GOV-01 hits Answer Bank instantaneously with 0 LLM call
    const accessSheet = proj.sheets.find((s) => s.name === 'Access & Identity')!;
    const gov01 = accessSheet.rows.find((r) => r.rowKey === 'GOV-01')!;
    const gov01Patch = await generateRowAnswer(
      gov01,
      {
        profile: state.profile,
        bank: state.bank,
        chunks: state.evidenceIndex.chunks,
        responseStyle: 'standard',
        bankOnly: true,
      },
      null
    );
    expect(gov01Patch.bankReused).toBe(true);
    expect(gov01Patch.statusValue).toBe('Yes');

    // Verify demo LEG-01 (cyber liability insurance) is safely flagged as insufficient evidence
    const dataSheet = proj.sheets.find((s) => s.name === 'Data & Infrastructure')!;
    const leg01 = dataSheet.rows.find((r) => r.rowKey === 'LEG-01')!;
    const leg01Patch = await generateRowAnswer(
      leg01,
      {
        profile: state.profile,
        bank: state.bank,
        chunks: state.evidenceIndex.chunks,
        responseStyle: 'standard',
        bankOnly: true,
      },
      null
    );
    expect(leg01Patch.reviewStatus).toBe('needs_review');
    expect(leg01Patch.statusValue).toBeNull();
  });

  it('recovers cleanly from corrupt JSON files without crashing', async () => {
    const bridge = createVaultBridge();
    const root = `browser://corrupt-vault-${Date.now()}`;
    await bridge.writeText(root, PROFILE_PATH, '{broken json!!!');
    await bridge.writeText(root, BANK_PATH, 'not-an-array');

    const mgr = new VaultManager(bridge, root);
    const state = await mgr.initialize(root);
    expect(state.warnings.length).toBeGreaterThanOrEqual(1);
    expect(state.profile.companyName).toBe('');
    expect(state.bank).toEqual([]);
  });
});
