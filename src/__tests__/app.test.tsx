import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';

// Mock fetch so initial AI probe resolves cleanly offline without network noise.
globalThis.fetch = vi.fn(async () => {
  throw new Error('offline');
});

describe('Idea10 UI end-to-end flows', () => {
  it('auto-loads sample workspace, switches sheets, runs Instant Bank Fill, approves into Answer Bank, and opens dialogs', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Wait for realistic demo XLSX to seed and render
    await waitFor(
      () => {
        expect(screen.getAllByText('Northstar Financial Security Assessment').length).toBeGreaterThanOrEqual(1);
      },
      { timeout: 8000 }
    );

    // Check sheet tabs
    expect(screen.getByRole('tab', { name: /Access & Identity/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Data & Infrastructure/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Instructions/i })).toBeInTheDocument();

    // Run Instant Bank & Evidence Fill (zero LLM required)
    await user.click(screen.getByRole('button', { name: /Instant Bank Fill/i }));

    await waitFor(
      () => {
        expect(screen.getAllByText('Bank').length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 6000 }
    );

    // Pre-filled human answer on IAM-04 must NOT be overwritten by TopBar Instant Bank Fill
    expect(
      screen.getByText(/Quarterly privileged access reviews are conducted and logged immutably/i)
    ).toBeInTheDocument();

    // Switch to Instructions sheet and verify excluded notice
    await user.click(screen.getByRole('tab', { name: /Instructions/i }));
    expect(screen.getByText(/Excluded from Auto-Fill & Export/i)).toBeInTheDocument();

    // Switch to Data & Infrastructure and check LEG-01 gap row
    await user.click(screen.getByRole('tab', { name: /Data & Infrastructure/i }));
    expect(screen.getByText(/cyber liability insurance/i)).toBeInTheDocument();

    // Edit and approve first row into Answer Bank
    const answerBox = screen.getByLabelText(/^Answer$/i);
    await user.clear(answerBox);
    await user.type(answerBox, 'Yes, AES-256 encryption at rest via AWS KMS.');
    await user.click(screen.getByRole('button', { name: /Approve & Bank/i }));

    // Open Answer Bank tab and confirm persisted entries
    await user.click(screen.getByRole('button', { name: /Answer Bank/i }));
    expect(screen.getByText('Verified Answer Bank')).toBeInTheDocument();
    expect(screen.getByText(/SOC 2 Type II attestation/i)).toBeInTheDocument();

    // Open Company Profile tab
    await user.click(screen.getByRole('button', { name: /Company Profile/i }));
    expect(screen.getByDisplayValue('Acme Cloud Corp')).toBeInTheDocument();

    // Open Evidence Vault tab
    await user.click(screen.getByRole('button', { name: /Evidence Vault/i }));
    expect(screen.getByText('SOC2-Type-II-Summary.md')).toBeInTheDocument();

    // Open Export dialog and confirm readiness summary renders
    await user.click(screen.getByRole('button', { name: /^Export$/i }));
    expect(screen.getByText('Export Questionnaire & Audit Pack')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Filled Excel/i })).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /Close/i })[0]);

    // Open Settings dialog and confirm provider options + tri-state theme
    await user.click(screen.getByTitle(/AI provider, hardware setup, and theme settings/i));
    expect(screen.getByText(/AI Engine, Hardware Setup & Appearance/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Anthropic BYOK/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^dark$/i })).toBeInTheDocument();
  });
});
