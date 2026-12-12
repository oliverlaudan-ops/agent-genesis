import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game';
import { applyOfflineProduction, installOfflineLifecycle, OFFLINE_CAP_SECONDS } from '../src/core/OfflineProgress';
import { STORAGE_KEY } from '../src/core/SaveManager';
import { AgentsModule } from '../src/modules/agents/AgentsModule';
import { BuildingsModule } from '../src/modules/buildings/BuildingsModule';
import { EpochModule } from '../src/modules/epoch/EpochModule';
import { ResearchModule } from '../src/modules/research/ResearchModule';
import { ResourcesModule } from '../src/modules/resources/ResourcesModule';
import { StatsModule } from '../src/modules/stats/StatsModule';

const start = Date.UTC(2026, 11, 12, 18);
let hidden = false;
let lifecycle: ReturnType<typeof installOfflineLifecycle> | undefined;
const view = () => ({ setPaused: vi.fn(), showReport: vi.fn(), showBlocked: vi.fn() });

async function boot() {
  const game = new Game();
  const resources = new ResourcesModule(), agents = new AgentsModule(), buildings = new BuildingsModule();
  const research = new ResearchModule(), stats = new StatsModule(), epochs = new EpochModule();
  game.register(resources).register(research).register(stats).register(epochs).register(agents).register(buildings);
  await game.boot();
  vi.spyOn(game, 'start').mockImplementation(() => {});
  vi.spyOn(game, 'stop').mockImplementation(() => {});
  return { game, resources, agents, buildings, research, stats, epochs };
}

function visibility(isHidden: boolean) {
  hidden = isHidden;
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('offline production and app lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    vi.spyOn(Date, 'now').mockReturnValue(start);
  });
  afterEach(() => {
    lifecycle?.dispose();
    lifecycle = undefined;
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('settles a cold launch once, at reconstructed rates and saves immediately', async () => {
    const first = await boot();
    first.buildings.deserialize({ counts: { 'data-mine': 1, 'gpu-rack': 1, 'vc-fund': 1 } });
    first.resources.setRate('data', 999); // stale serialized rate must not be used
    expect(first.game.save.saveLocal()).toBe(true);
    vi.mocked(Date.now).mockReturnValue(start + 1800_000);
    const second = await boot();
    const ui = view();
    lifecycle = installOfflineLifecycle(second.game, ui);
    expect(ui.showReport).toHaveBeenCalledWith({
      elapsedSeconds: 1800, creditedSeconds: 1800, gains: { data: 360, compute: 720, capital: 90 },
    });
    expect(second.stats.serialize()).toMatchObject({ lifetimeResourcesProduced: { data: 360, compute: 720, capital: 90 } });
    expect(second.resources.get('capital')).toBe(107);
    const again = await boot();
    expect(applyOfflineProduction(again.game, again.game.save.localSavedAt, Date.now())).toBeNull();
    expect(again.resources.get('capital')).toBe(107);
  });

  it('saves on app switch, then credits once despite duplicate lifecycle events', async () => {
    const { game, buildings, resources } = await boot();
    const ui = view();
    lifecycle = installOfflineLifecycle(game, ui);
    expect(buildings.purchase('data-mine')).toBe(true);
    vi.mocked(Date.now).mockReturnValue(start + 5000);
    visibility(true);
    vi.mocked(Date.now).mockReturnValue(start + 10_000);
    window.dispatchEvent(new Event('pagehide'));
    expect(game.stop).toHaveBeenCalledTimes(1);
    expect(game.save.localSavedAt).toBe(start + 5000);
    vi.mocked(Date.now).mockReturnValue(start + 1805_000);
    visibility(false);
    window.dispatchEvent(new Event('pageshow'));
    expect(resources.get('data')).toBe(385);
    expect(ui.showReport).toHaveBeenCalledTimes(1);
    expect(game.start).toHaveBeenCalledTimes(2);
  });

  it('caps at eight hours, respects Alignment cap, and leaves training, epochs and Planner purchases paused', async () => {
    const { game, buildings, resources, agents, epochs } = await boot();
    buildings.deserialize({ counts: { 'data-mine': 1, 'alignment-lab': 1 } });
    agents.deserialize({ population: { reasoner: 0, coder: 0, vision: 0, planner: 1 } });
    agents.setPlannerAutomationEnabled(true);
    expect(agents.plannerAutomation().enabled).toBe(true);
    resources.add('data', 100);
    expect(agents.startTraining('coder')).toBe(true);
    const agentState = agents.serialize();
    const epochState = epochs.serialize();
    const report = applyOfflineProduction(game, start, start + 24 * 3600_000);
    expect(report?.creditedSeconds).toBe(OFFLINE_CAP_SECONDS);
    expect(report?.gains.data).toBeCloseTo(6624);
    expect(report?.gains.alignment).toBeCloseTo(0.5);
    expect(resources.get('alignment')).toBe(1);
    expect(agents.serialize()).toEqual(agentState);
    expect(epochs.serialize()).toEqual(epochState);
  });

  it('uses the passive bonuses that are already active and does not invent output with no producers', async () => {
    const { game, buildings, agents, research } = await boot();
    expect(applyOfflineProduction(game, start, start + 60_000)?.gains).toEqual({});
    buildings.deserialize({ counts: { 'data-mine': 1, 'vc-fund': 1 } });
    research.deserialize({ ranks: { 'data-compression': 1 } });
    agents.deserialize({ population: { reasoner: 0, coder: 1, vision: 0, planner: 0 } });
    const report = applyOfflineProduction(game, start, start + 60_000);
    expect(report?.gains.data).toBeCloseTo(14.4);
    expect(report?.gains.capital).toBeCloseTo(3.9);
  });

  it('rejects invalid or future timestamps without moving a future checkpoint backward', async () => {
    const { game } = await boot();
    expect(applyOfflineProduction(game, null, start)).toBeNull();
    expect(applyOfflineProduction(game, NaN, start)).toBeNull();
    expect(applyOfflineProduction(game, start + 100_000, start)).toBeNull();
    vi.mocked(Date.now).mockReturnValue(start + 100_000);
    expect(game.save.saveLocal()).toBe(true);
    vi.mocked(Date.now).mockReturnValue(start);
    expect(game.save.saveLocal()).toBe(true);
    expect(game.save.localSavedAt).toBe(start + 100_000);
  });

  it('imports the current balance without replaying the backup timestamp', async () => {
    const { game, resources } = await boot();
    const backup = { v: 4, savedAt: '2024-01-01T00:00:00.000Z', modules: {
      resources: { amounts: { data: 123, capital: 2 } }, buildings: { counts: { 'data-mine': 1 } },
    } };
    expect(await game.save.importFromFile({ text: async () => JSON.stringify(backup) } as File)).toBe(true);
    expect(resources.get('data')).toBe(123);
    const reload = await boot();
    expect(reload.game.save.localSavedAt).toBe(start);
    expect(reload.resources.get('data')).toBe(123);
  });

  it('does not overwrite a newer save from another tab on return', async () => {
    const { game } = await boot();
    const ui = view();
    lifecycle = installOfflineLifecycle(game, ui);
    visibility(true);
    const other = await boot();
    other.resources.add('data', 999);
    expect(other.game.save.saveLocal()).toBe(true);
    visibility(false);
    expect(ui.showBlocked).toHaveBeenCalledWith('other-tab');
    expect(game.save.saveLocal()).toBe(false);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).modules.resources.amounts.data).toBe(1024);
  });

  it('never restores a wiped save on pagehide', async () => {
    const { game } = await boot();
    lifecycle = installOfflineLifecycle(game, view());
    game.save.hardReset();
    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
