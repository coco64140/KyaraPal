import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { importLegacyUserData } from '../src/main/legacy-import';

const dirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-legacy-'));
  dirs.push(d);
  return d;
}
function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('importLegacyUserData', () => {
  it('copies accounts, config and sessions but skips caches', () => {
    const legacy = tmp();
    const target = path.join(tmp(), 'kyarapal');
    write(path.join(legacy, 'accounts.json'), '[{"id":"acc-1"}]');
    write(path.join(legacy, 'desktop-config.json'), '{}');
    write(path.join(legacy, 'accounts', 'acc-1', 'storage.json'), '{"a":1}');
    write(path.join(legacy, 'Partitions', 'kyara-acc-acc-1', 'Network', 'Cookies'), 'c');
    write(path.join(legacy, 'Partitions', 'kyara-acc-acc-1', 'Cache', 'big'), 'x');
    write(path.join(legacy, 'Local State'), 'secret-key');

    expect(importLegacyUserData(target, legacy)).toBe('imported');
    expect(fs.readFileSync(path.join(target, 'accounts.json'), 'utf8')).toBe('[{"id":"acc-1"}]');
    expect(fs.existsSync(path.join(target, 'accounts', 'acc-1', 'storage.json'))).toBe(true);
    expect(fs.existsSync(path.join(target, 'Partitions', 'kyara-acc-acc-1', 'Network', 'Cookies'))).toBe(true);
    expect(fs.existsSync(path.join(target, 'Partitions', 'kyara-acc-acc-1', 'Cache'))).toBe(false);
    expect(fs.existsSync(path.join(target, 'Local State'))).toBe(false);
  });

  it('never touches an initialized KyaraPal profile', () => {
    const legacy = tmp();
    const target = tmp();
    write(path.join(legacy, 'accounts.json'), '[{"id":"old"}]');
    write(path.join(target, 'accounts.json'), '[]');
    expect(importLegacyUserData(target, legacy)).toBe('already-initialized');
    expect(fs.readFileSync(path.join(target, 'accounts.json'), 'utf8')).toBe('[]');
  });

  it('does nothing without a legacy profile', () => {
    expect(importLegacyUserData(tmp(), path.join(tmp(), 'missing'))).toBe('nothing-to-import');
  });
});
