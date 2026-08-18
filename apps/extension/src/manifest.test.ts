import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(import.meta.url);
const manifestPath = resolve(here, '../../manifest.json');
const raw = readFileSync(manifestPath);
const manifest = JSON.parse(raw.toString('utf-8')) as {
  manifest_version: number;
  name: string;
  description: string;
  permissions: string[];
  host_permissions: string[];
  action: { default_popup?: string };
  side_panel?: { default_path: string };
  content_security_policy: { extension_pages: string };
  content_scripts: Array<{ matches: string[] }>;
};

describe('extension manifest (regression guards)', () => {
  it('is valid UTF-8 (Arabic name/description must NOT be mojibake)', () => {
    // The PowerShell console renders Arabic as ??? — the file itself must stay valid UTF-8.
    expect(manifest.name).toBe('AURA Visa Assistant');
    expect(manifest.description).toContain('مساعد عمليات التأشيرات');
    expect(manifest.description).not.toContain('\uFFFD');
    // round-trip through UTF-8 decoding must be lossless
    expect(Buffer.from(raw.toString('utf-8'), 'utf-8').equals(raw)).toBe(true);
  });

  it('keeps host_permissions to loopback + official production origin ONLY', () => {
    expect(manifest.host_permissions).toEqual([
      'http://127.0.0.1/*',
      'http://localhost/*',
      'https://egy.almaviva-visa.it/*',
    ]);
    expect(manifest.host_permissions).not.toContain('<all_urls>');
    expect(manifest.host_permissions).not.toContain('*://*/*');
  });

  it('matches the same origins for content scripts', () => {
    expect(manifest.content_scripts[0]?.matches).toEqual(manifest.host_permissions);
  });

  it('keeps a strict extension_pages CSP without remote code', () => {
    const csp = manifest.content_security_policy.extension_pages;
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('https://');
    expect(csp).toMatch(/connect-src 'self' ws:\/\/127\.0\.0\.1:\* ws:\/\/localhost:\*/);
  });

  it('opens the side panel from the action icon (no popup)', () => {
    expect(manifest.action.default_popup).toBeUndefined();
    expect(manifest.side_panel?.default_path).toBe('sidepanel.html');
    expect(manifest.permissions).toContain('sidePanel');
  });

  it('is manifest v3 with module service worker', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toContain('storage');
  });
});