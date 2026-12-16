/**
 * Prestige panel — shows persistent Insight and the Realignment action.
 *
 * Desktop: sits below Controls in the right column.
 * Mobile: rendered as its own tab.
 */
import type { Game } from '@core/Game';
import { PrestigeModule, PRESTIGE_DEFS } from '@modules/prestige';
import { BuildingsModule } from '@modules/buildings';
import { ResourcesModule } from '@modules/resources';
import { REALIGN_BUILDINGS, hasAlignmentBonus } from '@modules/prestige/PrestigeModule';

export function renderPrestigePanel(
  host: HTMLElement,
  game: Game,
  { hideLockedAction = false }: { hideLockedAction?: boolean } = {},
): void {
  const prestige = game.modules.get('prestige') as PrestigeModule | undefined;
  if (!prestige) return;

  let container = host.querySelector<HTMLElement>('.prestige-panel');
  if (!container) {
    container = document.createElement('div');
    container.className = 'prestige-panel';
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.gap = '10px';

    const heading = document.createElement('h2');
    heading.textContent = 'Prestige';
    container.appendChild(heading);

    const card = document.createElement('div');
    card.className = 'building-card';
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.style.gap = '6px';

    const insightRow = document.createElement('div');
    insightRow.className = 'title';
    insightRow.textContent = 'Lifetime Insight';
    const insightValue = document.createElement('span');
    insightValue.id = 'prestige-insight-value';
    insightValue.style.cssText = 'float:right;color:var(--accent);';
    insightValue.textContent = '0';
    insightRow.appendChild(insightValue);
    card.appendChild(insightRow);

    const multiplierRow = document.createElement('div');
    multiplierRow.className = 'meta';
    multiplierRow.textContent = 'Global production multiplier: ';
    const multiplierValue = document.createElement('span');
    multiplierValue.id = 'prestige-multiplier-value';
    multiplierValue.style.color = 'var(--good)';
    multiplierValue.textContent = '×1.00';
    multiplierRow.appendChild(multiplierValue);
    card.appendChild(multiplierRow);

    const headStartRow = document.createElement('div');
    headStartRow.className = 'meta';
    headStartRow.textContent = 'Next-run head start: ';
    const headStartValue = document.createElement('span');
    headStartValue.id = 'prestige-headstart-value';
    headStartValue.style.color = 'var(--fg)';
    headStartValue.textContent = 'Locked';
    headStartRow.appendChild(headStartValue);
    card.appendChild(headStartRow);

    const gainedRow = document.createElement('div');
    gainedRow.className = 'meta';
    gainedRow.textContent = 'Insight on realign: ';
    const gainedValue = document.createElement('span');
    gainedValue.id = 'prestige-gained-value';
    gainedValue.style.color = 'var(--warn)';
    gainedValue.textContent = '+0';
    gainedRow.appendChild(gainedValue);
    card.appendChild(gainedRow);

    const realignBtn = document.createElement('button');
    realignBtn.id = 'prestige-realign-btn';
    realignBtn.className = 'primary';
    realignBtn.textContent = 'Realign Lab';
    realignBtn.setAttribute('aria-haspopup', 'dialog');
    card.appendChild(realignBtn);

    const dialog = document.createElement('dialog');
    dialog.className = 'realign-dialog';
    dialog.setAttribute('aria-labelledby', 'realign-dialog-title');
    dialog.setAttribute('aria-describedby', 'realign-dialog-reset');
    dialog.innerHTML = `
      <h2 id="realign-dialog-title">Realign this run?</h2>
      <p id="realign-dialog-reset"><strong>Reset:</strong> Current resources, buildings, agents and training, research, epochs and run stats.</p>
      <p><strong>Keep:</strong> Permanent Insight, unlocked specializations, achievements, lifetime stats and settings. Choose a new focus next run.</p>
      <p id="realign-dialog-preview"></p>
      <p class="meta">Realigning saves immediately. For a backup, cancel and use Controls → Export.</p>
      <div class="realign-dialog-actions">
        <button type="button" data-realign-cancel autofocus>Cancel</button>
        <button type="button" class="danger" data-realign-confirm>Confirm Realignment</button>
      </div>`;
    const cancel = dialog.querySelector<HTMLButtonElement>('[data-realign-cancel]')!;
    const approve = dialog.querySelector<HTMLButtonElement>('[data-realign-confirm]')!;
    const summary = dialog.querySelector<HTMLElement>('#realign-dialog-preview')!;
    realignBtn.addEventListener('click', () => {
      if (!prestige.realignAllowed() || dialog.open || typeof dialog.showModal !== 'function') return;
      summary.textContent = describeNextRun(prestige.previewRealign());
      dialog.showModal();
      cancel.focus();
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => realignBtn.focus());
    approve.addEventListener('click', () => {
      // Ignore a stale action after Cancel, Escape, or a layout replacement.
      if (!dialog.open || !dialog.isConnected) return;
      const applied = prestige.performRealign();
      dialog.close();
      if (applied) location.reload();
    });
    card.appendChild(dialog);

    const requirementNote = document.createElement('div');
    requirementNote.id = 'prestige-requirement-note';
    requirementNote.className = 'meta';
    requirementNote.style.color = 'var(--fg-dim)';
    realignBtn.setAttribute('aria-describedby', requirementNote.id);
    card.appendChild(requirementNote);

    container.appendChild(card);
    host.appendChild(container);
  }

  const insightValue = container.querySelector<HTMLElement>('#prestige-insight-value');
  const multiplierValue = container.querySelector<HTMLElement>('#prestige-multiplier-value');
  const headStartValue = container.querySelector<HTMLElement>('#prestige-headstart-value');
  const gainedValue = container.querySelector<HTMLElement>('#prestige-gained-value');
  const realignBtn = container.querySelector<HTMLButtonElement>('#prestige-realign-btn');
  const requirementNote = container.querySelector<HTMLElement>('#prestige-requirement-note');

  if (
    !insightValue ||
    !multiplierValue ||
    !headStartValue ||
    !gainedValue ||
    !realignBtn ||
    !requirementNote
  ) {
    return;
  }

  const insight = prestige.insight();
  renderSpecializations(container, prestige);
  const multiplier = prestige.globalProductionMult();
  const preview = prestige.previewRealign();
  const { headStart, insightGained } = preview;
  const allowed = prestige.realignAllowed();

  const buildings = game.modules.get('buildings') as BuildingsModule | undefined;
  const resources = game.modules.get('resources') as ResourcesModule | undefined;
  const totalBuildings = buildings?.totalBuildings() ?? 0;
  const capBonus = resources?.getCapBonus('alignment') ?? 0;

  insightValue.textContent = insight.toLocaleString();
  multiplierValue.textContent = `×${multiplier.toFixed(2)}`;
  headStartValue.textContent = allowed ? describeHeadStart(headStart) : 'Locked';
  gainedValue.textContent = allowed ? `+${insightGained.toLocaleString()}` : 'Locked';
  const dialog = container.querySelector<HTMLDialogElement>('.realign-dialog');
  if (dialog?.open) {
    if (!allowed) dialog.close();
    else {
      const summary = dialog.querySelector<HTMLElement>('#realign-dialog-preview');
      const text = describeNextRun(preview);
      if (summary && summary.textContent !== text) summary.textContent = text;
    }
  }
  realignBtn.disabled = !allowed;
  realignBtn.hidden = hideLockedAction && !allowed;
  const remaining = Math.max(0, REALIGN_BUILDINGS - totalBuildings);
  const alignmentOk = hasAlignmentBonus(capBonus);
  const note = [
    remaining ? `Buildings ${totalBuildings}/${REALIGN_BUILDINGS}: build ${remaining} more.` : '✓ Building target met.',
    alignmentOk ? '✓ Alignment cap raised.' :
      'Raise the Alignment cap: research Ethical Oversight or earn a Vision epoch.',
    allowed ? 'Ready to realign for permanent Insight.' : '',
  ].join(' ').trim();
  if (requirementNote.textContent !== note) requirementNote.textContent = note;
}

function describeHeadStart(headStart: { data: number; compute: number }): string {
  return `+${headStart.data.toLocaleString()} Data · +${headStart.compute.toLocaleString()} Compute`;
}

function describeNextRun(preview: ReturnType<PrestigeModule['previewRealign']>): string {
  return `Next run: +${preview.insightGained.toLocaleString()} Insight (${preview.totalInsight.toLocaleString()} total) · ×${preview.productionMultiplier.toFixed(2)} global production · Start bonus: ${describeHeadStart(preview.headStart)}.`;
}

function renderSpecializations(container: HTMLElement, prestige: PrestigeModule): void {
  let panel = container.querySelector<HTMLDetailsElement>('.specializations');
  if (!prestige.insight()) {
    panel?.remove();
    return;
  }
  if (!panel) {
    panel = document.createElement('details');
    panel.className = 'specializations';
    panel.innerHTML = `
      <summary></summary>
      <p class="meta">Unlock permanently or save your Insight. Spending never reduces lifetime production or head starts.</p>
      <p class="meta">Choose one unlocked focus at any time. Only that focus applies until Realignment, when you can choose again.</p>
      <p class="focus-goal"></p>
      <div role="alert"></div>`;
    const error = panel.querySelector('[role="alert"]')!;
    for (const def of PRESTIGE_DEFS) {
      const row = document.createElement('div');
      row.className = 'building-card';
      row.innerHTML = `<strong>${def.name}</strong><div class="meta">${def.description}</div>
        <button type="button" data-specialization="${def.id}"></button>`;
      const button = row.querySelector('button')!;
      button.addEventListener('click', () => {
        if (!button.isConnected) return;
        const owned = prestige.owns(def.id);
        const prompt = owned
          ? `Focus on ${def.name}? You cannot switch until Realignment.`
          : `Spend ${def.cost} Insight to unlock ${def.name} permanently? No refunds. Choose your focus separately.`;
        if (!window.confirm(prompt)) return;
        const saved = owned ? prestige.chooseFocus(def.id) : prestige.unlock(def.id);
        error.textContent = saved ? ''
          : 'Could not save this change. Nothing changed. Check browser storage or reload if another tab updated your save.';
        renderSpecializations(container, prestige);
      });
      panel.appendChild(row);
    }
    container.appendChild(panel);
  }

  const available = prestige.availableInsight();
  const focus = prestige.activeFocus();
  const count = prestige.unlockedCount();
  const key = [available, focus, ...PRESTIGE_DEFS.map(def => prestige.owns(def.id))].join(':');
  if (panel.dataset.state === key) return;
  panel.dataset.state = key;
  panel.querySelector('summary')!.textContent =
    `Specializations · ${available} Insight available · ${focus ? 'Focus: ' + focus : 'Choose focus'}`;
  panel.querySelector('.focus-goal')!.textContent =
    `Full Spectrum · ${count}/${PRESTIGE_DEFS.length} unlocked · +5% Insight gain at completion`;
  for (const def of PRESTIGE_DEFS) {
    const button = panel.querySelector<HTMLButtonElement>(`[data-specialization="${def.id}"]`)!;
    const owned = prestige.owns(def.id);
    button.disabled = owned ? !!focus : available < def.cost;
    button.textContent = !owned ? `Unlock · ${def.cost} Insight`
      : focus === def.id ? 'Active focus' : focus ? 'Unlocked' : 'Choose focus';
    button.setAttribute('aria-label', `${def.name}: ${button.textContent}`);
  }
}
