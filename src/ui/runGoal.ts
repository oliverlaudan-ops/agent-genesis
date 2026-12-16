import type { Game } from '@core/Game';
import { AGENT_DEFS, type AgentsModule } from '@modules/agents';
import { BUILDING_DEFS, type BuildingsModule } from '@modules/buildings';

const starters = ['data-mine', 'vc-fund', 'gpu-rack'];

function nextGoal(buildings: BuildingsModule, agents: AgentsModule) {
  const missing = starters.filter(id => buildings.count(id) === 0);
  if (missing.length) {
    const next = BUILDING_DEFS.find(def => def.id === missing[0])!;
    return { stage: starters.length - missing.length, title: 'Build a ' + next.name, value: starters.length - missing.length, max: starters.length };
  }

  const population = agents.totalPopulation();
  if (!population) {
    const training = Math.max(...AGENT_DEFS.map(def => agents.trainingProgressFor(def.id)));
    return {
      stage: 3, title: training ? 'Training first agent' : 'Train your first agent',
      value: Math.floor(training * 100), max: 100,
    };
  }

  const cluster = BUILDING_DEFS.find(def => def.id === 'compute-cluster')!;
  if (buildings.totalBuildings() < cluster.unlockAt!) {
    return { stage: 4, title: 'Build to unlock Compute Cluster', value: buildings.totalBuildings(), max: cluster.unlockAt! };
  }
  if (population < 10) return { stage: 5, title: 'Train 10 agents', value: population, max: 10 };
  return { stage: 6, title: 'All run goals complete', value: 100, max: 100, done: true };
}

export function renderRunGoal(host: HTMLElement, game: Game): number | undefined {
  const buildings = game.modules.get('buildings') as BuildingsModule | undefined;
  const agents = game.modules.get('agents') as AgentsModule | undefined;
  if (!buildings || !agents) return;

  let strip = host.querySelector<HTMLElement>('.run-goal');
  if (!strip) {
    strip = document.createElement('div');
    strip.className = 'run-goal';
    strip.innerHTML = '<strong></strong><span role="status"></span><span aria-hidden="true"></span><progress></progress>';
    host.prepend(strip);
  }
  const { stage, title, value, max, done } = nextGoal(buildings, agents);
  const label = strip.querySelector('strong')!;
  const status = strip.querySelector('span')!;
  const count = strip.querySelector('span:last-of-type')!;
  const bar = strip.querySelector('progress')!;
  if (status.textContent !== title) {
    label.textContent = done ? 'Done' : 'Next goal';
    status.textContent = title;
    bar.setAttribute('aria-label', max === starters.length ? 'Starter buildings' : title);
    bar.max = max;
  }
  const display = max === 100 ? value + '%' : value + '/' + max;
  if (count.textContent !== display) {
    count.textContent = display;
    bar.value = value;
  }
  return stage;
}
