import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../src/core/Game';
import { AgentsModule } from '../src/modules/agents/AgentsModule';
import { ResearchModule } from '../src/modules/research/ResearchModule';
import { ResourcesModule } from '../src/modules/resources/ResourcesModule';
import { renderAgentPanel } from '../src/ui/agentPanel';
import { renderResearchPanel } from '../src/ui/researchPanel';

const saveKey = 'agent-genesis:save:v1';

async function boot() {
  const game = new Game();
  const resources = new ResourcesModule();
  const agents = new AgentsModule();
  const research = new ResearchModule();
  game.register(resources).register(agents).register(research);
  await game.boot();
  return { game, resources, agents, research };
}

describe('Planner Data Compression goal', () => {
  let game: Game;
  let resources: ResourcesModule;
  let agents: AgentsModule;
  let research: ResearchModule;

  beforeEach(async () => {
    localStorage.clear();
    ({ game, resources, agents, research } = await boot());
  });

  function unlockPlanner(): void {
    agents.deserialize({ population: { reasoner: 0, coder: 0, vision: 0, planner: 1 } });
    agents.setPlannerAutomationEnabled(true);
  }

  function stock(data: number, compute: number): void {
    resources.deserialize({ amounts: { data, compute, capital: 10, alignment: 0.5 } });
  }

  it('protects the research price from auto-training, but trains at the exact surplus threshold', () => {
    expect(agents.setPlannerResearchGoal(true)).toBe(false);
    unlockPlanner();
    expect(agents.setPlannerResearchGoal(true)).toBe(true);
    agents.setPlannerComputeReserve(5);
    stock(89, 30);
    agents.tick(1);
    expect(agents.plannerAutomationStatus()).toBe('saving');
    expect(resources.get('data')).toBe(89);
    stock(90, 29);
    agents.tick(1);
    expect(agents.plannerAutomationStatus()).toBe('saving');
    expect(resources.get('compute')).toBe(29);
    resources.add('compute', 1);
    agents.tick(1);
    expect(agents.isTraining('reasoner')).toBe(true);
    expect(resources.get('data')).toBe(60);
    expect(resources.get('compute')).toBe(20);
    expect(research.rank('data-compression')).toBe(0);
  });

  it('honors larger personal reserves and the actual cost of a higher research rank', () => {
    unlockPlanner();
    stock(1000, 1000);
    expect(research.purchase('data-compression')).toBe(true);
    agents.setPlannerComputeReserve(45);
    expect(agents.setPlannerResearchGoal(true)).toBe(true);
    expect(agents.plannerResearchGoal()).toEqual({ rank: 2, complete: false, cost: { data: 78, compute: 26 } });
    stock(107, 55);
    agents.tick(1);
    expect(agents.isTraining('reasoner')).toBe(false);
    stock(108, 54);
    agents.tick(1);
    expect(agents.isTraining('reasoner')).toBe(false);
    resources.add('compute', 1);
    agents.tick(1);
    expect(agents.isTraining('reasoner')).toBe(true);
    expect(resources.get('data')).toBe(78);
    expect(resources.get('compute')).toBe(45);
  });

  it('does not interrupt training or lock manual spending; removing the goal restores the ordinary rule', () => {
    unlockPlanner();
    stock(65, 50);
    expect(agents.startTraining('reasoner')).toBe(true);
    expect(agents.setPlannerResearchGoal(true)).toBe(true);
    agents.tick(8);
    expect(agents.population('reasoner')).toBe(1);
    expect(agents.isTraining('reasoner')).toBe(false);
    expect(agents.startTraining('reasoner')).toBe(true);
    agents.tick(8);
    stock(30, 30);
    expect(agents.setPlannerResearchGoal(false)).toBe(true);
    agents.tick(1);
    expect(agents.isTraining('reasoner')).toBe(true);
  });

  it('preserves the assigned rank and clears it on Realignment; invalid ranks never reserve resources', async () => {
    unlockPlanner();
    stock(60, 30);
    agents.setPlannerResearchGoal(true);
    game.saveNow();
    const restored = await boot();
    expect(restored.agents.plannerResearchGoal()?.rank).toBe(1);
    restored.agents.tick(1);
    expect(restored.agents.plannerAutomationStatus()).toBe('saving');
    restored.agents.resetRun();
    expect(restored.agents.plannerResearchGoal()).toBeUndefined();

    const saved = JSON.parse(localStorage.getItem(saveKey)!);
    for (const rank of [0, 6, '1', 1.5, null]) {
      saved.modules.agents.plannerAutomation.dataCompressionRank = rank;
      localStorage.setItem(saveKey, JSON.stringify(saved));
      expect((await boot()).agents.plannerResearchGoal()).toBeUndefined();
    }
  });

  it('shows missing Data, allows the player to buy research, then releases the budget without assigning a new goal', () => {
    unlockPlanner();
    stock(48, 50);
    const host = document.createElement('div');
    document.body.appendChild(host);
    try {
      renderAgentPanel(host, game);
      const goal = host.querySelector<HTMLInputElement>('.planner-rule-goal')!;
      const detail = host.querySelector('#planner-goal-detail')!;
      goal.click();
      expect(agents.plannerAutomation().dataCompressionRank).toBe(1);
      expect(detail.textContent).toContain('still need Data 12');
      expect(host.querySelector('[role="status"]')!.textContent).toContain('Holding resources');
      expect(JSON.parse(localStorage.getItem(saveKey)!).modules.agents.plannerAutomation.dataCompressionRank)
        .toBe(1);
      stock(90, 50);
      renderAgentPanel(host, game);
      expect(host.querySelector('.planner-rule-goal')).toBe(goal);
      expect(detail.textContent).toContain('ready to buy in Research');
      renderResearchPanel(host, game);
      host.querySelector<HTMLButtonElement>('.research-card button')!.click();
      renderAgentPanel(host, game);
      expect(detail.textContent).toContain('Goal complete: Data Compression rank 1');
      expect(goal.checked).toBe(false);
      agents.tick(1);
      expect(agents.isTraining('reasoner')).toBe(true);
      expect(research.rank('data-compression')).toBe(1);
      goal.click();
      expect(agents.plannerResearchGoal()?.rank).toBe(2);
    } finally {
      host.remove();
    }
  });

  it('has no available goal after the final rank', () => {
    unlockPlanner();
    stock(10000, 10000);
    for (let rank = 1; rank <= 5; rank++) expect(research.purchase('data-compression')).toBe(true);
    expect(agents.setPlannerResearchGoal(true)).toBe(false);
    expect(agents.nextDataCompressionRank()).toBeUndefined();
  });
});
