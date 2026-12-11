import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountStore } from '../src/main/accounts';
import { applyBackup, buildBackup, decryptBackup, encryptBackup } from '../src/main/backup';

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});
const tempStore = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-backup-'));
  tmpDirs.push(dir);
  return new AccountStore(dir);
};

describe('encrypted backup', () => {
  it('round-trips with the password, rejects a wrong one, a tampered file and a short password', () => {
    const payload = { createdAt: 1, config: { preventSleep: true }, accounts: [] };
    const file = encryptBackup(payload, 'motdepasse-1');
    expect(file).not.toContain('preventSleep');
    expect(decryptBackup(file, 'motdepasse-1')).toEqual(payload);
    expect(() => decryptBackup(file, 'mauvais-mdp')).toThrow('Mot de passe incorrect');
    const tampered = JSON.parse(file);
    tampered.data = Buffer.from('x' + Buffer.from(tampered.data, 'base64').toString('latin1').slice(1), 'latin1').toString('base64');
    expect(() => decryptBackup(JSON.stringify(tampered), 'motdepasse-1')).toThrow('Mot de passe incorrect');
    expect(() => encryptBackup(payload, 'court')).toThrow('trop court');
    expect(() => decryptBackup('{}', 'motdepasse-1')).toThrow('pas une sauvegarde');
  });

  it('restores accounts and settings onto another install, with the pilot off and no session data', () => {
    const source = tempStore();
    const a = source.getAccounts()[0];
    source.updateAccount(a.id, { name: 'Principal', mode: 'hybrid' });
    source.storageSet(a.id, 'local', {
      settings: { masterEnabled: true, autoSellEnabled: true },
      kmWishlist: [{ characterId: 3 }],
      kmPinnedCards: [5],
      kmDashboard: { big: true }
    });
    source.updateConfig({ preventSleep: true, discord: { enabled: true, webhookUrl: 'https://discord.com/api/webhooks/1/x' } as any });

    const file = encryptBackup(buildBackup(source), 'motdepasse-1');
    const target = tempStore();
    const res = applyBackup(target, decryptBackup(file, 'motdepasse-1'));

    expect(res).toEqual({ updated: 0, created: 1 });
    const restored = target.getAccounts().find((x) => x.name === 'Principal')!;
    expect(restored.mode).toBe('hybrid');
    const storage = target.storageGet(restored.id, 'local', null);
    expect(storage.settings).toEqual({ masterEnabled: false, autoSellEnabled: true });
    expect(storage.kmWishlist).toEqual([{ characterId: 3 }]);
    expect(storage.kmPinnedCards).toEqual([5]);
    expect(storage.kmDashboard).toBeUndefined();
    expect(target.getConfig().preventSleep).toBe(true);
    expect(target.getConfig().discord?.webhookUrl).toBe('https://discord.com/api/webhooks/1/x');

    // Same install: matched by id, updated in place.
    expect(applyBackup(source, decryptBackup(file, 'motdepasse-1'))).toEqual({ updated: 1, created: 0 });
  });
});
