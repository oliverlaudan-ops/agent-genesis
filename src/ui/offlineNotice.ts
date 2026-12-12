import type { OfflineReport } from '@core/OfflineProgress';
import { RESOURCE_DEFS } from '@modules/resources';

export function makeOfflineNotice(root: HTMLElement) {
  const box = document.createElement('aside');
  box.className = 'offline-notice';
  box.hidden = true;
  const title = document.createElement('h2');
  const body = document.createElement('p');
  body.setAttribute('role', 'status');
  const button = document.createElement('button');
  button.type = 'button';
  box.append(title, body, button);
  root.after(box);
  const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const duration = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  };
  return {
    setPaused(paused: boolean) {
      root.inert = paused;
      if (!paused) box.hidden = true; // Clear any previous blocked notice.
    },
    showReport(report: OfflineReport) {
      title.textContent = 'While you were away';
      const gains = RESOURCE_DEFS.filter(({ id }) => report.gains[id] > 0)
        .map(({ id, name }) => id === 'alignment'
          ? `+${format.format(report.gains[id] * 100)} pp Alignment`
          : `+${format.format(report.gains[id])} ${name}`);
      const cap = report.creditedSeconds < report.elapsedSeconds
        ? ` (${duration(report.creditedSeconds)} counted)` : '';
      body.textContent = `${duration(report.elapsedSeconds)} away${cap}: ${gains.join(' · ')}. Training, epochs and Planner orders were paused.`;
      button.textContent = 'Dismiss';
      button.onclick = () => { box.hidden = true; };
      box.hidden = false;
    },
    showBlocked(reason: 'other-tab' | 'save-failed') {
      title.textContent = 'Game paused';
      body.textContent = reason === 'other-tab'
        ? 'Agent Genesis is open elsewhere or the save changed. Close the other window, then reload to continue from the latest save.'
        : 'The game could not save safely. Check browser storage, then reload.';
      button.textContent = 'Reload';
      button.onclick = () => location.reload();
      box.hidden = false;
    },
  };
}
