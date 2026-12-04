import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game';
import { AgentsModule } from '../src/modules/agents/AgentsModule';
import { ResourcesModule } from '../src/modules/resources/ResourcesModule';
import { renderAgentPanel } from '../src/ui/agentPanel';

describe('Planner Reasoner order', () => {
  let game: Game;
  let agents: AgentsModule;
  let resources: ResourcesModule;

  beforeEach(async () => {
    localStorage.clear();
    game = new Game();
    agents = new AgentsModule();
    resources = new ResourcesModule();
    game.register(resources).register(agents);
    await game.boot();
  });

  function trainPlanners(count = 1): void {
    resources.add('compute', 60 * count);
    resources.add('data', 40 * count);
    resources.add('capital', 20 * count);
    for (let i = 0; i < count; i++) {
      expect(agents.startTraining('planner')).toBe(true);
      agents.tick(30);
    }
  }

  it('requires a finished Planner and explicit opt-in', () => {
    resources.add('data', 100);
    expect(agents.plannerAutomation()).toEqual({ enabled: false, computeReserve: 20 });
    agents.setPlannerAutomationEnabled(true);
    agents.tick(1);
    expect(agents.plannerAutomationStatus()).toBe('locked');
    expect(agents.isTraining('reasoner')).toBe(false);

    trainPlanners();
    expect(agents.plannerAutomationStatus()).toBe('off');
    expect(agents.isTraining('reasoner')).toBe(false);
  });

  it('waits for Data and for the post-purchase Compute reserve, allowing the exact threshold', () => {
    trainPlanners();
    expect(resources.spend({ compute: 21 })).toBe(true); // 29 Compute, 25 Data
    agents.setPlannerAutomationEnabled(true);
    resources.add('compute', 1);
    agents.tick(1);
    expect(agents.plannerAutomationStatus()).toBe('waiting');
    expect(resources.get('compute')).toBe(30);
    resources.add('data', 5);
    expect(resources.spend({ compute: 1 })).toBe(true);
    agents.tick(1);
    expect(agents.isTraining('reasoner')).toBe(false);
    expect(resources.get('data')).toBe(30);
    resources.add('compute', 1);
    agents.tick(1);
    expect(agents.plannerAutomationStatus()).toBe('training');
    expect(resources.get('compute')).toBe(20);
    expect(resources.get('data')).toBe(0);
  });

  it('shares the normal training slot and repeats at most once per completion even with multiple Planners', () => {
    trainPlanners(2);
    resources.add('data', 100);
    expect(agents.startTraining('reasoner')).toBe(true);
    agents.setPlannerAutomationEnabled(true);
    agents.tick(2);
    expect(resources.get('compute')).toBe(40);
    expect(resources.get('data')).toBe(95);
    agents.tick(8);
    expect(agents.population('reasoner')).toBe(1);
    expect(agents.isTraining('reasoner')).toBe(true);
    expect(resources.get('compute')).toBe(30);
    expect(resources.get('data')).toBe(65);
    agents.setPlannerAutomationEnabled(false);
    agents.tick(8);
    expect(agents.population('reasoner')).toBe(2);
    expect(agents.isTraining('reasoner')).toBe(false);
    expect(resources.get('compute')).toBe(30);
  });

  it('persists config and an in-flight order without double-charging, and switches off when realigning', async () => {
    trainPlanners();
    resources.add('data', 100);
    expect(agents.setPlannerComputeReserve(35)).toBe(true);
    agents.setPlannerAutomationEnabled(true);
    agents.tick(1);
    expect(agents.isTraining('reasoner')).toBe(true);
    expect(game.save.saveLocal()).toBe(true);

    const restored = new Game();
    const restoredResources = new ResourcesModule();
    const restoredAgents = new AgentsModule();
    restored.register(restoredResources).register(restoredAgents);
    await restored.boot();
    expect(restoredAgents.plannerAutomation()).toEqual({ enabled: true, computeReserve: 35 });
    restoredAgents.tick(1);
    expect(restoredAgents.isTraining('reasoner')).toBe(true);
    expect(restoredResources.get('compute')).toBe(40);
    restoredAgents.resetRun();
    expect(restoredAgents.plannerAutomation()).toEqual({ enabled: false, computeReserve: 35 });
    expect(restoredAgents.plannerAutomationStatus()).toBe('locked');
    expect(restoredAgents.isTraining('reasoner')).toBe(false);
  });

  it('keeps new training alive on an older first frame after a layout restart', () => {
    trainPlanners();
    resources.add('data', 100);
    agents.setPlannerAutomationEnabled(true);
    agents.tick(0);
    const before = agents.trainingProgressFor('reasoner');
    let frame: FrameRequestCallback | undefined;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frame = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    try {
      game.start();
      frame?.(90);
      expect(agents.trainingProgressFor('reasoner')).toBe(before);
      frame?.(150);
      expect(agents.trainingProgressFor('reasoner')).toBeCloseTo(before + 0.05 / 8, 8);
      expect(resources.get('compute')).toBe(40);
    } finally {
      game.stop();
      now.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('fails closed on old and invalid saves without losing the Planner', () => {
    const population = { reasoner: 3, coder: 0, vision: 0, planner: 1 };
    agents.deserialize({ population });
    expect(agents.population('reasoner')).toBe(3);
    expect(agents.plannerAutomation()).toEqual({ enabled: false, computeReserve: 20 });
    for (const invalid of [-1, 1.5, Infinity, NaN, '20']) {
      agents.deserialize({ population, plannerAutomation: { enabled: true, computeReserve: invalid } });
      expect(agents.plannerAutomation()).toEqual({ enabled: false, computeReserve: 20 });
    }
  });

  it('keeps form controls stable across renders and saves a changed reserve and toggle', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    try {
      renderAgentPanel(host, game);
      const toggle = host.querySelector<HTMLInputElement>('.planner-rule-enabled')!;
      const reserve = host.querySelector<HTMLInputElement>('.planner-rule-reserve')!;
      expect(toggle.disabled).toBe(true);
      expect(reserve.value).toBe('20');
      trainPlanners();
      renderAgentPanel(host, game);
      expect(toggle.disabled).toBe(false);
      reserve.focus();
      reserve.value = '30';
      renderAgentPanel(host, game);
      expect(document.activeElement).toBe(reserve);
      expect(host.querySelector('.planner-rule-reserve')).toBe(reserve);
      expect(reserve.value).toBe('30');
      reserve.dispatchEvent(new Event('change'));
      toggle.click();
      expect(agents.plannerAutomation()).toEqual({ enabled: true, computeReserve: 30 });
      expect(JSON.parse(localStorage.getItem('agent-genesis:save:v1')!).modules.agents.plannerAutomation)
        .toEqual({ enabled: true, computeReserve: 30 });
      renderAgentPanel(host, game);
      expect(host.querySelector('[role="status"]')!.textContent).toContain('Waiting');
    } finally {
      host.remove();
    }
  });
});
