import { vi, describe, it, expect } from 'vitest';
import { Game } from '../src/core/Game';
import { ResourcesModule } from '../src/modules/resources/ResourcesModule';
import { SettingsModule } from '../src/modules/settings/SettingsModule';
import { STORAGE_KEY } from '../src/core/SaveManager';

describe('SaveManager', () => {
  it('round-trips through JSON', async () => {
    const game = new Game();
    const res = new ResourcesModule();
    game.register(res);
    await game.boot();
    res.add('compute', 123);
    res.setRate('data', 7);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const blob = (game.save as any).snapshot();
    const json = JSON.stringify(blob);
    const restored = JSON.parse(json);

    const game2 = new Game();
    const res2 = new ResourcesModule();
    game2.register(res2);
    await game2.boot();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (game2.save as any).restore(restored);
    expect(res2.get('compute')).toBe(173); // 50 + 123
    expect(res2.getRate('data')).toBe(7);
  });
});

describe('save import', () => {
  it.each(['empty', 'future', 'unknown', 'deserialize', 'storage', 'legacy'])('handles %s', async (mode) => {
    localStorage.clear();
    const res = new ResourcesModule();
    const game = new Game().register(res);
    await game.boot();
    expect(game.save.saveLocal()).toBe(true);
    const original = localStorage.getItem(localStorage.key(0)!);
    const blob = JSON.parse(original!);
    blob.modules[res.id].amounts.compute = 999;
    const onLoad = vi.fn();
    game.bus.on('load', onLoad);
    if (mode === 'future') blob.v = 999;
    if (mode === 'legacy') blob.v = 1;
    if (mode === 'empty') blob.modules = {};
    if (mode === 'unknown') blob.modules = { other: { count: 1 } };
    if (mode === 'deserialize') {
      const apply = res.deserialize.bind(res);
      vi.spyOn(res, 'deserialize').mockImplementationOnce((data) => {
        apply(data);
        throw new Error('partial import');
      });
    }
    if (mode === 'storage') vi.spyOn(game.save, 'saveLocal').mockReturnValueOnce(false);
    const file = { text: async () => JSON.stringify(blob) } as File;
    expect(await game.save.importFromFile(file)).toBe(mode === 'legacy');
    if (mode === 'future') expect(onLoad).not.toHaveBeenCalled();
    expect(res.get('compute')).toBe(mode === 'legacy' ? 999 : 50);
    if (mode !== 'legacy') expect(localStorage.getItem(localStorage.key(0)!)).toBe(original);
    localStorage.clear();
  });
});

it('rolls back earlier modules and unsaved progress when a later module fails', async () => {
  const res = new ResourcesModule();
  const settings = new SettingsModule();
  const game = new Game().register(res).register(settings);
  await game.boot();
  expect(game.save.saveLocal()).toBe(true);
  const saved = localStorage.getItem(STORAGE_KEY)!;
  res.add('compute', 17);
  const backup = JSON.parse(saved);
  backup.modules.resources.amounts.compute = 999;
  backup.modules.settings.webglEnabled = true;
  const apply = settings.deserialize.bind(settings);
  let intermediate = 0;
  vi.spyOn(settings, 'deserialize').mockImplementationOnce((data) => {
    intermediate = res.get('compute');
    apply(data);
    throw new Error('settings failed');
  });
  const file = { text: async () => JSON.stringify(backup) } as File;
  expect(await game.save.importFromFile(file)).toBe(false);
  expect(intermediate).toBe(999);
  expect(res.get('compute')).toBe(67);
  expect(settings.webglEnabled).toBe(false);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  localStorage.removeItem(STORAGE_KEY);
});
