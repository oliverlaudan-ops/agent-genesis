import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../src/core/Game';
import { AgentsModule } from '../src/modules/agents';
import { BuildingsModule } from '../src/modules/buildings';
import { createField } from '../src/ui/field';
import { renderRunGoal } from '../src/ui/runGoal';

afterEach(() => { vi.useRealTimers(); });

function setup() {
  vi.useFakeTimers();
  const game = new Game();
  const agents = new AgentsModule();
  const buildings = new BuildingsModule();
  game.register(agents).register(buildings);
  const field = document.createElement('div');
  const panel = document.createElement('section');
  const update = createField(field, game, agents);
  const render = () => update(renderRunGoal(panel, game));
  buildings.deserialize({ counts: { 'data-mine': 1, 'vc-fund': 1, 'gpu-rack': 1 } });
  render();
  return { field, agents, game, render };
}

it('distinguishes changing progress from completion and coalesces repeated impulses', () => {
  const { field, agents, game, render } = setup();
  agents.deserialize({ trainingProgress: { reasoner: 0.997 } });
  render();
  expect(field.querySelector('.training')?.textContent).toBe('Reasoner · 99%');
  expect(field.querySelector('.impulse, .milestone:not(:empty)')).toBeNull();
  agents.deserialize({ population: { reasoner: 2 }, trainingProgress: {} });
  for (const count of [1, 2]) game.bus.emit('agent:created', { id: 'reasoner', count });
  render();
  expect(field.querySelectorAll('[data-cloud=reasoner] .impulse')).toHaveLength(1);
  vi.advanceTimersByTime(1000);
  expect(field.querySelector('.impulse')).toBeNull();
  expect(field.querySelector('.milestone')?.textContent).toContain('Goal reached · 4/9');
  vi.advanceTimersByTime(1000);
  expect(field.querySelector('.milestone')?.textContent).toBe('');
});

it('cancels outstanding effects and silently baselines loaded goals', () => {
  const { field, agents, game, render } = setup();
  game.bus.emit('agent:created', { id: 'coder', count: 1 });
  game.bus.emit('load', undefined);
  agents.deserialize({ population: { coder: 1 } });
  render();
  expect(field.querySelector('.impulse, .milestone:not(:empty)')).toBeNull();
  game.bus.emit('agent:created', { id: 'coder', count: 2 });
  game.bus.emit('agents:reset', { population: {} });
  render();
  expect(field.querySelector('.impulse, .milestone:not(:empty)')).toBeNull();
});
