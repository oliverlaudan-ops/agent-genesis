import { GOAL_COUNT } from './runGoal';
import type { Game } from '@core/Game';
import { AGENT_DEFS, type AgentsModule } from '@modules/agents';

// One persistent HUD across layout changes and WebGL canvas replacement.
export function createField(field: HTMLElement, game: Game, agents: AgentsModule) {
  const nodes = AGENT_DEFS.map((def, i) => {
    const node = document.createElement('div');
    node.className = 'agent-node';
    node.dataset.cloud = def.id;
    node.style.setProperty('--tone', def.color);
    const angle = 2 * Math.PI * i / AGENT_DEFS.length;
    node.style.left = 'calc(50% + ' + Math.round(28 * Math.cos(angle)) + 'cqmin)';
    node.style.top = 'calc(50% + ' + Math.round(28 * Math.sin(angle)) + 'cqmin)';
    const label = document.createElement('span');
    node.append(label);
    field.append(node);
    return { def, node, label, timer: 0 };
  });
  const badge = document.createElement('div');
  badge.className = 'milestone';
  badge.setAttribute('role', 'status');
  field.append(badge);
  let previous: number | undefined;
  let timeout = 0;

  function clear() {
    previous = undefined;
    clearTimeout(timeout);
    badge.textContent = '';
    for (const item of nodes) {
      clearTimeout(item.timer);
      item.node.querySelector('.impulse')?.remove();
    }
  }
  game.bus.on('load', clear);
  game.bus.on('reset', clear);
  game.bus.on('agents:reset', clear);
  game.bus.on('agent:created', ({ id }) => {
    const item = nodes.find(entry => entry.def.id === id);
    if (!item) return;
    clearTimeout(item.timer);
    item.node.querySelector('.impulse')?.remove();
    const spark = document.createElement('b');
    spark.className = 'impulse';
    spark.textContent = '+1';
    item.node.append(spark);
    item.timer = window.setTimeout(() => spark.remove(), 950);
  });

  return (stage?: number) => {
    if (stage !== undefined && previous !== undefined && stage > previous) {
      badge.textContent = stage === GOAL_COUNT ? '✦ Prestige ready' : `✦ Goal reached · ${stage}/${GOAL_COUNT}`;
      clearTimeout(timeout);
      timeout = window.setTimeout(() => { badge.textContent = ''; }, 1800);
    }
    previous = stage;
    for (const { def, node, label } of nodes) {
      const progress = agents.trainingProgressFor(def.id);
      const percent = Math.floor(progress * 100);
      const text = def.name + ' · ' + (progress ? percent + '%' : agents.population(def.id));
      if (label.textContent === text) continue;
      label.textContent = text;
      node.classList.toggle('training', progress > 0);
      node.style.setProperty('--arc', percent + '%');
    }
  };
}
