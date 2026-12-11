import { afterEach, expect, it } from 'vitest';
import { Game } from '../src/core/Game';
import { ResourcesModule } from '../src/modules/resources/ResourcesModule';

const saveKey = 'agent-genesis:save:v1';
afterEach(() => localStorage.removeItem(saveKey));

it('loads the existing Capital balance without a grant or save migration', async () => {
  localStorage.setItem(saveKey, JSON.stringify({
    v: 4,
    savedAt: '2026-12-10T00:00:00Z',
    modules: { resources: { amounts: { compute: 19, data: 12, capital: 3, alignment: 0.5 } } },
  }));
  const game = new Game();
  const resources = new ResourcesModule();
  game.register(resources);
  await game.boot();
  expect(resources.get('capital')).toBe(3);
  expect(resources.get('data')).toBe(12);
});
