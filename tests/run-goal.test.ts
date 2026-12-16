import { expect, it } from 'vitest';
import { Game } from '../src/core/Game';
import { AgentsModule } from '../src/modules/agents';
import { BuildingsModule } from '../src/modules/buildings';
import { renderRunGoal } from '../src/ui/runGoal';

function setup() {
  const buildings = new BuildingsModule();
  const agents = new AgentsModule();
  const game = new Game();
  game.register(buildings).register(agents);
  const host = document.createElement('div');
  function check(title: string, value: number, max: number) {
    renderRunGoal(host, game);
    expect(host.querySelector('[role=status]')?.textContent).toContain(title);
    expect(host.querySelectorAll('progress')).toHaveLength(1);
    const bar = host.querySelector('progress')!;
    expect(bar.getAttribute('aria-label')).toBeTruthy();
    expect(bar.value).toBe(value);
    expect(bar.max).toBe(max);
  }
  return { buildings, agents, check };
}

const starters = { 'data-mine': 1, 'vc-fund': 1, 'gpu-rack': 1 };

it('counts distinct starters in any order and skips completed goals', () => {
  const { buildings, agents, check } = setup();
  check('Data Mine', 0, 3);
  buildings.deserialize({ counts: { 'vc-fund': 4 } });
  check('Data Mine', 1, 3);
  buildings.deserialize({ counts: { 'vc-fund': 4, 'data-mine': 1 } });
  check('GPU Rack', 2, 3);
  agents.deserialize({ population: { planner: 2 } });
  buildings.deserialize({ counts: { ...starters, 'vc-fund': 4 } });
  check('Train 10 agents', 2, 10);
});

it('tracks live training, unlock progress, completion and a new run', () => {
  const { buildings, agents, check } = setup();
  buildings.deserialize({ counts: starters });
  check('Train your first agent', 0, 100);
  agents.deserialize({ trainingProgress: { planner: 0.41, reasoner: 0.625 } });
  check('Training first agent', 62, 100);
  agents.deserialize({ population: { reasoner: 1 } });
  check('Compute Cluster', 3, 6);
  buildings.deserialize({ counts: { ...starters, 'data-mine': 5 } });
  check('Train 10 agents', 1, 10);
  agents.deserialize({ population: { reasoner: 11 } });
  check('Reach 25 buildings', 7, 25);
  buildings.deserialize({ counts: {} });
  agents.deserialize({ population: {}, trainingProgress: {} });
  check('Data Mine', 0, 3);
});

it('recommends by time to completion, follows chosen training and checks both Prestige gates', async () => {
  const { ResourcesModule } = await import('../src/modules/resources');
  const game = new Game();
  const resources = new ResourcesModule();
  const agents = new AgentsModule();
  const buildings = new BuildingsModule();
  game.register(resources).register(agents).register(buildings);
  resources.init(game);
  agents.init(game);
  const host = document.createElement('div');
  const update = () => renderRunGoal(host, game);
  buildings.deserialize({ counts: starters });
  resources.setRate('data', 0.2);
  expect(update()).toBe(3);
  expect(host.textContent).toContain('Coder');
  resources.setRate('data', 2);
  update();
  expect(host.textContent).toContain('Reasoner');
  expect(agents.startTraining('coder')).toBe(true);
  update();
  expect(host.textContent).toContain('Training first agent: Coder');
  agents.deserialize({ population: { coder: 10 } });
  buildings.deserialize({ counts: { ...starters, 'data-mine': 47 } });
  expect(update()).toBe(7);
  expect(host.textContent).toContain('49/50');
  buildings.deserialize({ counts: { ...starters, 'data-mine': 48 } });
  resources.setCapBonus('alignment', 0.0001);
  expect(update()).toBe(8);
  expect(host.textContent).toContain('Vision epoch');
  resources.setCapBonus('alignment', 0.005);
  expect(update()).toBe(9);
  expect(host.textContent).toContain('Prestige ready');
});
