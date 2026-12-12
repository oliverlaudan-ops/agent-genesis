import type { Game } from './Game';
import { STORAGE_KEY } from './SaveManager';
import { RESOURCE_DEFS, type ResourcesModule } from '@modules/resources';
import type { AgentsModule } from '@modules/agents';
import type { BuildingsModule } from '@modules/buildings';

export const OFFLINE_CAP_SECONDS = 8 * 60 * 60;

export interface OfflineReport {
  elapsedSeconds: number;
  creditedSeconds: number;
  gains: Record<string, number>;
}

/** Only advance passive resources at the last run's rates. No engine ticks. */
export function applyOfflineProduction(game: Game, savedAt: number | null, now: number): OfflineReport | null {
  if (savedAt === null || !Number.isFinite(savedAt) || !Number.isFinite(now)) return null;
  const elapsedSeconds = (now - savedAt) / 1000;
  if (elapsedSeconds < 1) return null;
  const resources = game.modules.get('resources') as ResourcesModule | undefined;
  if (!resources) return null;
  const agents = game.modules.get('agents') as AgentsModule | undefined;
  const buildings = game.modules.get('buildings') as BuildingsModule | undefined;
  agents?.refreshProduction();
  buildings?.refreshProduction();
  const creditedSeconds = Math.min(elapsedSeconds, OFFLINE_CAP_SECONDS);
  const before = resources.snapshot().amounts;
  resources.tick(creditedSeconds); // Includes normal caps and resource-change events.
  const gains: Record<string, number> = {};
  for (const { id } of RESOURCE_DEFS) {
    const delta = resources.get(id) - (before[id] ?? 0);
    if (delta > 0) gains[id] = delta;
  }
  return { elapsedSeconds, creditedSeconds, gains };
}

interface LifecycleView {
  setPaused(paused: boolean): void;
  showReport(report: OfflineReport): void;
  showBlocked(reason: 'other-tab' | 'save-failed'): void;
}

const LOCK_NAME = 'agent-genesis:active-save';

/** One active writer in supporting browsers; also refuse stale local writes. */
export function installOfflineLifecycle(game: Game, view: LifecycleView) {
  let active = false;
  let pending = false;
  let requiresReload = false;
  let disposed = false;
  let release: (() => void) | undefined;

  const pause = () => {
    if (active) {
      game.stop();
      game.save.saveLocal();
    }
    active = false;
    game.save.localWritesEnabled = false;
    view.setPaused(true);
    release?.();
    release = undefined;
  };

  const block = (reason: 'other-tab' | 'save-failed') => {
    requiresReload = true;
    view.showBlocked(reason);
  };

  const activate = () => {
    if (!game.save.isLocalCurrent()) {
      block('other-tab');
      return false;
    }
    game.save.localWritesEnabled = true;
    const report = applyOfflineProduction(game, game.save.localSavedAt, Date.now());
    if (!game.save.saveLocal()) {
      game.save.localWritesEnabled = false;
      block('save-failed');
      return false;
    }
    active = true;
    view.setPaused(false);
    if (report && report.elapsedSeconds >= 60 && Object.keys(report.gains).length) {
      view.showReport(report);
    }
    game.start();
    return true;
  };

  const resume = () => {
    if (document.hidden || active || pending || disposed || requiresReload) return;
    if (!navigator.locks) {
      activate();
      return;
    }
    pending = true;
    void navigator.locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => {
      pending = false;
      if (document.hidden || disposed || requiresReload) return;
      if (!lock) {
        view.showBlocked('other-tab');
        return;
      }
      if (!activate()) return;
      return new Promise<void>((resolve) => { release = resolve; });
    }).catch(() => {
      pending = false;
      pause();
      block('save-failed');
    });
  };

  const visibility = () => document.hidden ? pause() : resume();
  const storage = (e: StorageEvent) => {
    if ((e.key === STORAGE_KEY || e.key === null) && active && !game.save.isLocalCurrent()) {
      pause(); // SaveManager rejects the stale write.
      block('other-tab');
    }
  };

  game.save.localWritesEnabled = false;
  view.setPaused(true);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', resume);
  window.addEventListener('storage', storage);
  resume();
  return {
    active: () => active,
    dispose: () => {
      disposed = true;
      pause();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pause);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('storage', storage);
    },
  };
}
