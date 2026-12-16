import { updateHint } from '../src/ui/affordability';
import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/Game';
import { AgentsModule } from '../src/modules/agents/AgentsModule';
import { BuildingsModule } from '../src/modules/buildings/BuildingsModule';
import { ResearchModule } from '../src/modules/research/ResearchModule';
import { ResourcesModule } from '../src/modules/resources/ResourcesModule';
import { renderRunGoal } from '../src/ui/runGoal';
import { renderAgentPanel } from '../src/ui/agentPanel';
import { renderBuildingPanel } from '../src/ui/buildingPanel';
import { renderResearchPanel } from '../src/ui/researchPanel';

describe('live panel buttons', () => {
  it('keeps actionable buttons and their keyboard focus across render ticks', async () => {
    localStorage.clear();
    const resources = new ResourcesModule();
    const agents = new AgentsModule();
    const buildings = new BuildingsModule();
    const research = new ResearchModule();
    const game = new Game();
    game.register(resources).register(research).register(agents).register(buildings);
    await game.boot();
    resources.add('data', 200);
    resources.add('compute', 100);
    resources.add('capital', 100);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const render = () => {
      renderRunGoal(host, game);
      renderBuildingPanel(host, game);
      renderResearchPanel(host, game);
      renderAgentPanel(host, game);
    };
    try {
      render();
      const goal = host.querySelector('.run-goal')!;
      expect(goal.textContent).toContain('Data Mine');
      const actions = [
        ['data-building-id', 'data-mine', () => buildings.count('data-mine') === 1],
        ['data-research-id', 'data-compression', () => research.rank('data-compression') === 1],
        ['data-agent-id', 'reasoner', () => agents.isTraining('reasoner')],
      ] as const;
      for (const [attribute, id, applied] of actions) {
        const selector = `[${attribute}="${id}"] button`;
        const button = host.querySelector<HTMLButtonElement>(selector)!;
        button.focus();
        for (let i = 0; i < 3; i++) render();
        expect(host.querySelector(selector)).toBe(button);
        expect(document.activeElement).toBe(button);
        button.click();
        render();
        expect(applied()).toBe(true);
        expect(goal.textContent).toContain('VC Fund');
      }
    } finally {
      host.remove();
      localStorage.clear();
    }
  });
});

it('counts down the slowest deficit and suppresses blocked, hidden and paid estimates', () => {
  const res = new ResourcesModule();
  res.init(new Game());
  const button = document.createElement('button');
  const card = document.createElement('div');
  card.append(button);
  const cost = { data: 30, compute: 60 };
  const render = () => updateHint(button, res, cost, 'example');
  res.setRate('data', 1);
  render();
  expect(card.textContent).toBe('Need 5 Data, 10 Compute (no income)');
  res.setRate('compute', 1.5);
  render();
  expect(card.textContent).toContain('~7s');
  res.tick(5);
  render();
  expect(card.textContent).toBe('Need 3 Compute · ~2s');
  button.hidden = true;
  render();
  expect(card.textContent).toBe('');
  button.hidden = false;
  res.tick(2);
  render();
  expect(button.disabled).toBe(false);
  expect(card.textContent).toBe('');
  res.setRate('alignment', 1);
  updateHint(button, res, { alignment: 2 }, 'example');
  expect(card.textContent).toBe('Need 2 Alignment (cap)');
});
