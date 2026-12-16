import { updateHint } from './affordability';
/**
 * Agent panel — right column.
 * One card per agent archetype with population, training progress, and a
 * "Train" button that kicks off the training timer.
 */
import type { Game } from '@core/Game';
import { AGENT_DEFS } from '@modules/agents';
import { AgentsModule } from '@modules/agents';
import type { PlannerAutomationStatus } from '@modules/agents/AgentsModule';
import { ResourcesModule } from '@modules/resources';
import { RESOURCE_DEFS } from '@modules/resources';
import { renderEpochWheel } from '@ui/epochWheel';

export function renderAgentPanel(host: HTMLElement, game: Game): void {
  const ag = game.modules.get('agents') as AgentsModule | undefined;
  const res = game.modules.get('resources') as ResourcesModule | undefined;
  if (!ag || !res) return;

  let container = host.querySelector<HTMLElement>('.agent-panel');
  if (!container) {
    container = document.createElement('div');
    container.className = 'agent-panel';
    const h = document.createElement('h2');
    h.textContent = 'Agents';
    container.appendChild(h);
    const list = document.createElement('div');
    list.className = 'agent-list';
    container.appendChild(list);
    host.appendChild(container);
  }
  renderPlannerRule(container, ag, res, game);
  const list = container.querySelector('.agent-list')!;

  for (const def of AGENT_DEFS) {
    const pop = ag.population(def.id);
    const training = ag.trainingProgressFor(def.id);
    const inTraining = ag.isTraining(def.id);

    let card = list.querySelector<HTMLElement>(`[data-agent-id="${def.id}"]`);
    if (!card) {
      card = document.createElement('div');
      card.className = 'agent-card';
      card.dataset.agentId = def.id;
      card.style.borderLeft = `3px solid ${def.color}`;
      card.innerHTML = `
        <div class="title">${def.name} <span style="float:right;color:var(--accent)"></span></div>
        <div class="meta">${def.description}</div>
        <div class="epoch-wheel-slot" style="display:flex;justify-content:flex-end;margin:-4px 0 2px 0">
          <div class="epoch-wheel-container"></div>
        </div>
        <div class="boost-badge"></div>
        <div class="training-bar" style="height:6px;background:var(--bg-elev);border-radius:3px;overflow:hidden">
          <div style="height:100%;background:${def.color};transition:width 0.2s"></div>
        </div>
        <div class="meta training-label"></div>
        <button type="button" class="primary">Train · ${formatCost(def.trainingCost)} · ${def.trainingTime}s</button>
      `;
      card.querySelector('button')!.addEventListener('click', () => ag.startTraining(def.id));
      list.appendChild(card);
    }
    card.querySelector('.title span')!.textContent = `×${pop}`;
    if (game.modules.get('epoch')) {
      renderEpochWheel(card.querySelector<HTMLElement>('.epoch-wheel-container')!, def.id, game);
    }

    // Boost badge: shows the current effective multiplier for this agent's
    // target. Stays visible at all times so the player can see at a glance
    // which agents are doing work and how much. Greyed out at pop=0.
    const boostBadge = card.querySelector('.boost-badge')!;
    const target = def.boosts.resourceId === '*'
      ? 'all resources'
      : resourceName(def.boosts.resourceId);
    const perAgentPct = (def.boosts.multiplierPerAgent * 100).toFixed(0);
    const effectiveMult = def.boosts.resourceId === '*'
      ? res.getAgentGlobalMult()
      : 1 + res.getAgentMultFor(def.boosts.resourceId);
    const effectivePct = ((effectiveMult - 1) * 100).toFixed(0);
    boostBadge.innerHTML = pop > 0
      ? `<span class="boost-active">+${effectivePct}%</span> ${target} <span class="boost-detail">(base ${perAgentPct}%/pop · ×${pop})</span>`
      : `<span class="boost-idle">+${perAgentPct}%/pop</span> ${target}`;

    const bar = card.querySelector<HTMLElement>('.training-bar')!;
    const label = card.querySelector<HTMLElement>('.training-label')!;
    const trainButton = card.querySelector('button')!;
    bar.hidden = label.hidden = !inTraining;
    trainButton.hidden = inTraining;
    updateHint(trainButton, res, def.trainingCost, 'agent-' + def.id);
    if (inTraining) {
      bar.querySelector('div')!.style.width = `${(training * 100).toFixed(1)}%`;
      label.textContent = `Training… ${(training * 100).toFixed(0)}%`;
    }
  }
}

const PLANNER_STATUS: Record<PlannerAutomationStatus, string> = {
  locked: 'Train a Planner to unlock this order.',
  off: 'Off. Manual training is unchanged.',
  training: 'Reasoner training in progress. No second order will start.',
  waiting: 'Waiting for enough Data and Compute above the reserve.',
  saving: 'Holding resources for Data Compression before starting another Reasoner.',
  ready: 'Ready to start the next Reasoner.',
};

function renderPlannerRule(container: HTMLElement, ag: AgentsModule, res: ResourcesModule, game: Game): void {
  let rule = container.querySelector<HTMLElement>('.planner-rule');
  if (!rule) {
    // Create controls once so input focus and in-progress edits survive ticks.
    rule = document.createElement('section');
    rule.className = 'agent-card planner-rule';
    rule.setAttribute('aria-label', 'Planner order');
    rule.innerHTML = `
      <div class="title">Planner order</div>
      <p class="meta">Automatically train one Reasoner at a time when you can afford it.
        The Planner leaves your Compute reserve unspent. Realignment turns this order off.</p>
      <div class="planner-rule-controls">
        <label><input type="checkbox" class="planner-rule-enabled"> Auto-train Reasoners</label>
        <label>Compute reserve
          <input type="number" class="planner-rule-reserve" min="0" step="1" inputmode="numeric">
        </label>
      </div>
      <div class="planner-rule-controls">
        <label><input type="checkbox" class="planner-rule-goal" aria-describedby="planner-goal-detail"> Save for Data Compression</label>
      </div>
      <p class="meta" id="planner-goal-detail"></p>
      <p class="meta planner-rule-status" role="status"></p>
    `;
    const enabled = rule.querySelector<HTMLInputElement>('.planner-rule-enabled')!;
    const reserve = rule.querySelector<HTMLInputElement>('.planner-rule-reserve')!;
    enabled.addEventListener('change', () => {
      ag.setPlannerAutomationEnabled(enabled.checked);
      game.saveNow();
    });
    reserve.addEventListener('change', () => {
      if (ag.setPlannerComputeReserve(reserve.valueAsNumber)) game.saveNow();
      reserve.value = String(ag.plannerAutomation().computeReserve);
    });
    const goalToggle = rule.querySelector<HTMLInputElement>('.planner-rule-goal')!;
    goalToggle.addEventListener('change', () => {
      if (ag.setPlannerResearchGoal(goalToggle.checked)) game.saveNow();
      renderPlannerRule(container, ag, res, game);
    });
    reserve.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') reserve.blur();
    });
    container.insertBefore(rule, container.querySelector('.agent-list'));
  }

  const settings = ag.plannerAutomation();
  const status = ag.plannerAutomationStatus();
  const enabled = rule.querySelector<HTMLInputElement>('.planner-rule-enabled')!;
  const reserve = rule.querySelector<HTMLInputElement>('.planner-rule-reserve')!;
  enabled.disabled = reserve.disabled = status === 'locked';
  enabled.checked = settings.enabled;
  const reserveValue = String(settings.computeReserve);
  if (document.activeElement !== reserve && reserve.value !== reserveValue) reserve.value = reserveValue;
  const goal = ag.plannerResearchGoal();
  const nextRank = ag.nextDataCompressionRank();
  const goalToggle = rule.querySelector<HTMLInputElement>('.planner-rule-goal')!;
  const goalActive = goal !== undefined && !goal.complete;
  goalToggle.checked = goalActive;
  goalToggle.disabled = status === 'locked' || (!goalActive && nextRank === undefined);
  const detail = rule.querySelector<HTMLElement>('#planner-goal-detail')!;
  let goalMessage = 'Pick a research goal to protect it from automatic training. You buy the research yourself.';
  if (goalActive) {
    const target = `Data Compression rank ${goal.rank}`;
    const missing: Partial<Record<string, number>> = {};
    for (const [id, cost] of Object.entries(goal.cost)) {
      const remaining = Math.ceil((cost ?? 0) - res.get(id));
      if (remaining > 0) missing[id] = remaining;
    }
    goalMessage = Object.keys(missing).length > 0
      ? `${target}: still need ${formatCost(missing)}.`
      : `${target}: ready to buy in Research.`;
    if (status === 'off') goalMessage += ' Auto-train is off.';
  } else if (goal?.complete) {
    goalMessage = `Goal complete: Data Compression rank ${goal.rank}. ` +
      (nextRank === undefined ? 'Data Compression is maxed.' : 'Select the goal again to save for the next rank.');
  } else if (nextRank === undefined && status !== 'locked') {
    goalMessage = 'No Data Compression rank available.';
  }
  if (detail.textContent !== goalMessage) detail.textContent = goalMessage;

  const statusEl = rule.querySelector('.planner-rule-status')!;
  const message = PLANNER_STATUS[status];
  if (statusEl.textContent !== message) statusEl.textContent = message;
}

function formatCost(cost: Partial<Record<string, number>>): string {
  return Object.entries(cost)
    .map(([id, amt]) => `${resourceName(id)} ${amt}`)
    .join(' + ');
}

function resourceName(id: string): string {
  return RESOURCE_DEFS.find((r) => r.id === id)?.name ?? id;
}
