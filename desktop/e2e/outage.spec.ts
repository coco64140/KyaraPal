import { expect, test } from '@playwright/test';
import type { FakeScenario } from './fake-kyara';
import { accountCommand, desktopState, fakeUser, patchSettings, startLoggedIn } from './harness';

test('garde le compte connecté pendant une panne de Kyara et relance une page plantée', async () => {
  const scenario: FakeScenario = { users: [fakeUser('t-out', 'Panne', [{ characterId: 1, qty: 1 }], 77)] };
  const { run, shell, accountId } = await startLoggedIn(scenario);
  try {
    const account = async () => (await desktopState(shell)).accounts[0];

    scenario.down = true;
    const refused = await accountCommand(shell, accountId, { type: 'km:cmd:refresh' });
    expect(refused).toMatchObject({ ok: false });
    expect(refused.error).toContain('Kyara a renvoyé une erreur');
    expect(await account()).toMatchObject({ needsLogin: false, dashboard: { authenticated: true, me: { chakra: 77 } } });
    scenario.down = false;

    await run.app.evaluate(({ webContents }) => {
      // Not forcefullyCrashRenderer: the Linux CI never saw the process end after it.
      process.kill(webContents.getAllWebContents().find((w) => !w.getURL().startsWith('file:'))!.getOSProcessId(), 'SIGKILL');
    });
    await expect.poll(async () => (await account()).lastError, { timeout: 10_000 }).toBeTruthy();
    const before = run.fake.requests.length;
    await patchSettings(shell, accountId, { masterEnabled: true, loopIntervalSec: 20 });
    await expect.poll(() => run.fake.requests.slice(before).includes('GET /api/me/bootstrap'), { timeout: 60_000 }).toBe(true);
    expect((await account()).lastError).toBeNull();
  } finally {
    await run.stop();
  }
});
