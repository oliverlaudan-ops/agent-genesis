import { REALIGN_BUILDINGS, hasAlignmentBonus } from '@modules/prestige/PrestigeModule';
import type { ResourcesModule } from '@modules/resources';
import { affordability } from './affordability';
import type { Game } from '@core/Game';
import { AGENT_DEFS, type AgentsModule } from '@modules/agents';
import { BUILDING_DEFS, type BuildingsModule } from '@modules/buildings';

const starters = ['data-mine', 'vc-fund', 'gpu-rack'];

export const GOAL_COUNT = 9;

function nextGoal(buildings: BuildingsModule, agents: AgentsModule, resources?: ResourcesModule) {
  const missing = starters.filter(id => buildings.count(id) === 0);
  if (missing.length) {
    const next = BUILDING_DEFS.find(def => def.id === missing[0])!;
    return { stage: starters.length - missing.length, title: 'Build a ' + next.name, value: starters.length - missing.length, max: starters.length };
  }

  const population = agents.totalPopulation();
  if (!population) {
    const active = AGENT_DEFS.filter(def => agents.isTraining(def.id));
    const remaining = (def: typeof AGENT_DEFS[number]) =>
      agents.trainingDuration(def) * (1 - agents.trainingProgressFor(def.id));
    const chosen = active.sort((a, b) => remaining(a) - remaining(b))[0];
    if (chosen) {
      return {
        stage: 3, title: 'Training first agent: ' + chosen.name,
        value: Math.floor(agents.trainingProgressFor(chosen.id) * 100), max: 100,
      };
    }

    let fastest = Infinity;
    let title = 'Train your first agent';
    if (resources) {
      for (const def of AGENT_DEFS) {
        const finish = affordability(resources, def.trainingCost).seconds + agents.trainingDuration(def);
        if (finish < fastest) {
          fastest = finish;
          title = 'Fastest first agent: ' + def.name;
        }
      }
    }
    return { stage: 3, title, value: 0, max: 100 };
  }

  const cluster = BUILDING_DEFS.find(def => def.id === 'compute-cluster')!;
  if (buildings.totalBuildings() < cluster.unlockAt!) {
    return { stage: 4, title: 'Build to unlock Compute Cluster', value: buildings.totalBuildings(), max: cluster.unlockAt! };
  }
  if (population < 10) return { stage: 5, title: 'Train 10 agents', value: population, max: 10 };
  const value = buildings.totalBuildings();
  if (value < 25) return { stage: 6, title: 'Reach 25 buildings', value, max: 25 };
  if (value < REALIGN_BUILDINGS) {
    return { stage: 7, title: 'Build for Prestige', value, max: REALIGN_BUILDINGS };
  }
  if (!hasAlignmentBonus(resources?.getCapBonus('alignment') ?? 0)) {
    return { stage: 8, title: 'Raise Alignment cap: Ethical Oversight or Vision epoch', value: 0, max: 1 };
  }
  return { stage: GOAL_COUNT, title: 'Prestige ready: Realign Lab', value: 100, max: 100, done: true };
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
  const { stage, title, value, max, done } = nextGoal(
    buildings, agents, game.modules.get('resources') as ResourcesModule | undefined,
  );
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
