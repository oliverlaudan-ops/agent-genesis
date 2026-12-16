import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game';
import { PrestigeModule } from '../src/modules/prestige';
import { AgentsModule } from '../src/modules/agents';
import { ResourcesModule } from '../src/modules/resources';
import { BuildingsModule } from '../src/modules/buildings';
import { ResearchModule } from '../src/modules/research';
import { StatsModule } from '../src/modules/stats';
import { AchievementsModule } from '../src/modules/achievements';
import { renderPrestigePanel } from '../src/ui/prestigePanel';

async function lab() {
  const game = new Game();
  const resources = new ResourcesModule();
  const prestige = new PrestigeModule();
  const agents = new AgentsModule();
  const buildings = new BuildingsModule();
  const research = new ResearchModule();
  const achievements = new AchievementsModule();
  game.register(resources).register(prestige).register(research).register(agents)
    .register(buildings).register(new StatsModule()).register(achievements);
  await game.boot();
  return { game, resources, prestige, agents, buildings, research, achievements };
}

describe('agent specializations', () => {
  beforeEach(() => localStorage.clear());

  it('uses a legacy balance once, never changing earned bonuses or auto-selecting', async () => {
    const { prestige: p } = await lab();
    p.deserialize({ insight: 7 });
    expect(p.unlock('planner')).toBe(false);
    expect(p.chooseFocus('coder')).toBe(false);
    expect(p.unlock('coder')).toBe(true);
    expect(p.availableInsight()).toBe(1);
    expect(p.unlock('reasoner')).toBe(false);
    expect(p.activeFocus()).toBeNull();
    expect(p.globalProductionMult()).toBeCloseTo(1.14);
    expect(p.headStartBonus()).toEqual({ data: 10, compute: 0 });
    p.deserialize({ insight: 7, unlocked: ['unknown', 'vision', 'vision', 'coder'], focus: 'coder' });
    expect(p.serialize()).toEqual({ insight: 7, unlocked: ['vision'], focus: null });
    expect(p.availableInsight()).toBe(2);
  });

  it.each([
    ['reasoner', 'gpu-rack', 'compute', 0.4, 0.25, 0.31],
    ['coder', 'vc-fund', 'capital', 0.05, 0.30, 0.37],
    ['vision', 'alignment-lab', 'alignment', 0.005, 0.40, 0.52],
    ['planner', 'data-mine', 'data', 0.2, 0.15, 0.18],
  ] as const)('only boosts trained %s output, once per agent', async (id, building, resource, base, normal, boosted) => {
    const { prestige: p, buildings, agents, resources } = await lab();
    p.deserialize({ insight: 50 });
    p.unlock(id);
    const other = id === 'reasoner' ? 'coder' : 'reasoner';
    p.unlock(other);
    buildings.deserialize({ counts: { [building]: 1 } });
    function rate(population: number) {
      agents.deserialize({ population: { [id]: population } });
      agents.refreshProduction();
      buildings.refreshProduction();
      return resources.getRate(resource);
    }
    expect(rate(2)).toBeCloseTo(base * 2 * (1 + normal * 2), 8);
    expect(p.chooseFocus(id)).toBe(true);
    expect(p.chooseFocus(other)).toBe(false);
    expect(p.focusBonus(other)).toBe(0);
    expect(rate(0)).toBeCloseTo(base * 2, 8);
    for (let i = 0; i < 3; i++) expect(rate(2)).toBeCloseTo(base * 2 * (1 + boosted * 2), 8);
  });

  it('restores focus, then clears only the choice on Realignment and loads legacy imports cleanly', async () => {
    const { prestige: first } = await lab();
    first.deserialize({ insight: 15 });
    first.unlock('reasoner');
    expect(first.unlock('reasoner')).toBe(false);
    first.unlock('planner');
    first.chooseFocus('planner');
    const { game, prestige: p, buildings, research, resources } = await lab();
    expect(p.activeFocus()).toBe('planner');
    expect(p.availableInsight()).toBe(0);
    expect(p.performRealign()).toBe(false);
    expect(p.activeFocus()).toBe('planner');
    buildings.deserialize({ counts: { 'data-mine': 50 } });
    research.deserialize({ ranks: { 'ethical-oversight': 1 } });
    expect(p.performRealign()).toBe(true);
    expect(resources.get('data')).toBe(65);
    expect(p.insight()).toBe(20);
    expect(p.availableInsight()).toBe(5);
    expect(p.activeFocus()).toBeNull();
    expect(p.chooseFocus('reasoner')).toBe(true);
    const file = { text: async () => JSON.stringify({ v: 4, modules: { prestige: { insight: 11 } } }) };
    expect(await game.save.importFromFile(file as File)).toBe(true);
    expect((await lab()).prestige.serialize()).toEqual({ insight: 11, unlocked: [], focus: null });
  });

  it('clears purchases and focus on hard reset and reboot', async () => {
    const { game, prestige } = await lab();
    prestige.deserialize({ insight: 7 });
    prestige.unlock('reasoner');
    prestige.chooseFocus('reasoner');
    game.save.hardReset();
    expect(game.save.saveLocal()).toBe(false);
    expect((await lab()).prestige.serialize()).toEqual({ insight: 0, unlocked: [], focus: null });
  });

  it('awards collection milestones at one and four distinct unlocks', async () => {
    const { prestige: p, achievements: a } = await lab();
    p.deserialize({ insight: 26 });
    a.tick();
    expect(a.isUnlocked('specialist')).toBe(false);
    p.unlock('vision');
    a.tick();
    expect(a.isUnlocked('specialist')).toBe(true);
    p.unlock('coder');
    p.unlock('reasoner');
    a.tick();
    expect(a.isUnlocked('full-spectrum')).toBe(false);
    p.unlock('planner');
    a.tick();
    a.tick();
    expect(a.isUnlocked('full-spectrum')).toBe(true);
    expect(a.bonusFor('insightGain')).toBeCloseTo(1.05);
    expect(p.availableInsight()).toBe(0);
  });

  it('rejects both decisions in a stale tab without changing either save', async () => {
    const { prestige: p } = await lab();
    p.deserialize({ insight: 12 });
    expect(p.unlock('vision')).toBe(true);
    const current = await lab();
    expect(current.prestige.unlock('coder')).toBe(true);
    expect(p.unlock('reasoner')).toBe(false);
    expect(p.availableInsight()).toBe(7);
    expect(p.owns('reasoner')).toBe(false);
    expect(p.chooseFocus('vision')).toBe(false);
    expect(p.activeFocus()).toBeNull();
    expect(p.focusBonus('vision')).toBe(0);
    expect((await lab()).prestige.serialize()).toEqual(current.prestige.serialize());
  });

  it('announces failed saves and clears the alert after each successful retry', async () => {
    const { game, prestige: p } = await lab();
    p.deserialize({ insight: 7 });
    const host = document.createElement('div');
    document.body.append(host);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const save = vi.spyOn(game.save, 'saveLocal');
    try {
      renderPrestigePanel(host, game);
      const button = host.querySelector<HTMLButtonElement>('[data-specialization="vision"]')!;
      const alert = host.querySelector('.specializations [role="alert"]')!;
      for (const owned of [false, true]) {
        save.mockReturnValueOnce(false);
        button.click();
        expect(alert.textContent).toContain('Could not save');
        expect(p.owns('vision')).toBe(owned);
        expect(p.activeFocus()).toBeNull();
        expect(button.disabled).toBe(false);
        button.click();
        expect(alert.textContent).toBe('');
      }
      expect(p.activeFocus()).toBe('vision');
      expect(p.availableInsight()).toBe(2);
    } finally {
      save.mockRestore();
      confirm.mockRestore();
      host.remove();
    }
  });

  it('hides early UI, confirms both decisions and preserves controls across ticks', async () => {
    const { game, prestige: p } = await lab();
    const host = document.createElement('div');
    document.body.append(host);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      renderPrestigePanel(host, game);
      expect(host.querySelector('.specializations')).toBeNull();
      p.deserialize({ insight: 7 });
      renderPrestigePanel(host, game);
      const button = host.querySelector<HTMLButtonElement>('[data-specialization="vision"]')!;
      expect(host.querySelector<HTMLButtonElement>('[data-specialization="planner"]')!.disabled).toBe(true);
      button.click();
      expect(p.availableInsight()).toBe(7);
      confirm.mockReturnValueOnce(true);
      button.click();
      renderPrestigePanel(host, game);
      expect(button.textContent).toBe('Choose focus');
      button.click();
      expect(p.activeFocus()).toBeNull();
      confirm.mockReturnValueOnce(true);
      button.click();
      expect(button.disabled).toBe(true);
      expect(host.querySelector('summary')?.textContent).toContain('2 Insight available');
    } finally {
      confirm.mockRestore();
      host.remove();
    }
  });
});
