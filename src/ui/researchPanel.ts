/**
 * Research panel — shows technology tree nodes.
 * Each card shows current rank, description, cost, and a "Research" button.
 */
import type { Game } from '@core/Game';
import { RESEARCH_DEFS } from '@modules/research';
import { ResearchModule } from '@modules/research';
import { ResourcesModule } from '@modules/resources';
import { RESOURCE_DEFS } from '@modules/resources';

export function renderResearchPanel(host: HTMLElement, game: Game): void {
  const resModule = game.modules.get('research') as ResearchModule | undefined;
  const resources = game.modules.get('resources') as ResourcesModule | undefined;
  if (!resModule || !resources) return;

  let container = host.querySelector<HTMLElement>('.research-panel');
  if (!container) {
    container = document.createElement('div');
    container.className = 'research-panel';
    const h = document.createElement('h2');
    h.textContent = 'Research';
    container.appendChild(h);
    const list = document.createElement('div');
    list.className = 'research-list';
    container.appendChild(list);
    host.appendChild(container);
  }
  const list = container.querySelector('.research-list')!;

  let position = 0;
  for (const def of RESEARCH_DEFS) {
    let card = list.querySelector<HTMLElement>(`[data-research-id="${def.id}"]`);
    if (!resModule.isUnlocked(def)) {
      card?.remove();
      continue;
    }
    if (!card) {
      card = document.createElement('div');
      card.className = 'building-card research-card';
      card.dataset.researchId = def.id;
      card.innerHTML = `
        <div class="title">${def.name} <span style="float:right;color:var(--accent)"></span></div>
        <div class="meta">${def.description}</div>
        <button type="button" class="primary"></button>
        <div class="meta research-maxed" style="color:var(--good);font-weight:600">✓ Maximized</div>
      `;
      card.querySelector('button')!.addEventListener('click', () => resModule.purchase(def.id));
      list.insertBefore(card, list.children[position] ?? null);
    }
    position++;

    const rank = resModule.rank(def.id);
    const isMaxed = resModule.isMaxed(def);
    const cost = resModule.costFor(def);
    card.classList.toggle('maxed', isMaxed);
    card.querySelector('.title span')!.textContent = `Rank ${rank}/${def.maxRank}`;
    card.querySelector<HTMLElement>('.research-maxed')!.hidden = !isMaxed;
    const button = card.querySelector('button')!;
    button.hidden = isMaxed;
    button.disabled = isMaxed || !canAffordCost(resources, cost);
    const text = `Research · ${formatCost(cost)}`;
    if (button.textContent !== text) button.textContent = text;
  }
}

function canAffordCost(res: ResourcesModule, cost: Partial<Record<string, number>>): boolean {
  for (const [id, amt] of Object.entries(cost)) {
    if (res.get(id) < (amt ?? 0)) return false;
  }
  return true;
}

function formatCost(cost: Partial<Record<string, number>>): string {
  return Object.entries(cost)
    .map(([id, amt]) => `${resourceName(id)} ${amt}`)
    .join(' · ');
}

function resourceName(id: string): string {
  return RESOURCE_DEFS.find((r) => r.id === id)?.name ?? id;
}
