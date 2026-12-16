import { RESOURCE_DEFS, type ResourcesModule } from '@modules/resources';

type Cost = Partial<Record<string, number>>;

export function affordability(res: ResourcesModule, cost: Cost) {
  const missing: string[] = [];
  let seconds = 0;
  for (const [id, amount = 0] of Object.entries(cost)) {
    const gap = amount - res.get(id);
    if (gap <= 0) continue;
    const def = RESOURCE_DEFS.find(r => r.id === id);
    const rate = res.getRate(id);
    const capped = def?.cap !== undefined && amount > def.cap + res.getCapBonus(id);
    const stalled = !Number.isFinite(rate) || rate <= 0;
    const reason = capped ? ' (cap)' : stalled ? ' (no income)' : '';
    missing.push(Math.ceil(gap) + ' ' + (def?.name ?? id) + reason);
    seconds = reason ? Infinity : Math.max(seconds, gap / rate);
  }
  return { missing, seconds };
}

function countdown(seconds: number) {
  const s = Math.ceil(seconds);
  return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + s % 60 + 's';
}

export function updateHint(button: HTMLButtonElement, res: ResourcesModule, cost: Cost, id: string) {
  let hint = button.parentElement!.querySelector<HTMLElement>('.cost-hint');
  if (!hint) {
    hint = document.createElement('div');
    hint.className = 'meta cost-hint';
    hint.id = 'cost-' + id;
    button.setAttribute('aria-describedby', hint.id);
    button.after(hint);
  }
  const { missing, seconds } = affordability(res, cost);
  button.disabled = button.hidden || !!missing.length;
  hint.hidden = button.hidden || !missing.length;
  const eta = Number.isFinite(seconds) ? ' · ~' + countdown(seconds) : '';
  const text = hint.hidden ? '' : 'Need ' + missing.join(', ') + eta;
  if (hint.textContent !== text) hint.textContent = text;
}
