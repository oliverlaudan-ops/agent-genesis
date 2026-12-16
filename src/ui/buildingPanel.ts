/**
 * Building panel — left column, below resources.
 * Each card shows count, description, current cost, and a "Buy" button.
 */
import type { Game } from '@core/Game';
import { BUILDING_DEFS } from '@modules/buildings';
import { BuildingsModule } from '@modules/buildings';
import { ResourcesModule } from '@modules/resources';
import { RESOURCE_DEFS } from '@modules/resources';

export function renderBuildingPanel(host: HTMLElement, game: Game): void {
  const bld = game.modules.get('buildings') as BuildingsModule | undefined;
  const res = game.modules.get('resources') as ResourcesModule | undefined;
  if (!bld || !res) return;

  let container = host.querySelector<HTMLElement>('.building-panel');
  if (!container) {
    container = document.createElement('div');
    container.className = 'building-panel';
    const h = document.createElement('h2');
    h.textContent = 'Buildings';
    const tip = document.createElement('p');
    tip.className = 'start-tip';
    tip.textContent = 'Start with one Data Mine, one VC Fund and one GPU Rack to produce all three resources.';
    container.append(h, tip);
    const list = document.createElement('div');
    list.className = 'building-list';
    container.appendChild(list);
    host.appendChild(container);
  }
  container.querySelector<HTMLElement>('.start-tip')!.hidden = bld.totalBuildings() > 0;
  const list = container.querySelector('.building-list')!;

  for (const def of BUILDING_DEFS) {
    // Update existing controls in place: replacing a pressed button before
    // pointerup drops the click and rebuilding also takes keyboard focus away.
    let card = list.querySelector<HTMLElement>(`[data-building-id="${def.id}"]`);
    if (!card) {
      card = document.createElement('div');
      card.className = 'building-card';
      card.dataset.buildingId = def.id;
      card.innerHTML = `
        <div class="title">${def.name} <span style="float:right;color:var(--accent)"></span></div>
        <div class="meta">${def.description}</div>
        <div class="meta" style="color:var(--good)">+${def.produces.amount} ${resourceName(def.produces.resourceId)}/s each</div>
        <div class="meta building-lock" style="color:var(--fg-dim)">🔒 Unlocks at ${def.unlockAt} buildings</div>
        <button type="button" class="primary"></button>
      `;
      card.querySelector('button')!.addEventListener('click', () => bld.purchase(def.id));
      list.appendChild(card);
    }
    const unlocked = bld.isUnlocked(def);
    const cost = bld.costFor(def);
    card.querySelector('.title span')!.textContent = `×${bld.count(def.id)}`;
    card.querySelector<HTMLElement>('.building-lock')!.hidden = unlocked;
    const button = card.querySelector('button')!;
    button.hidden = !unlocked;
    button.disabled = !unlocked || !canAffordCost(res, cost);
    const text = `Buy · ${formatCost(cost)}`;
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
