/**
 * Save / Load system.
 *
 * v1: localStorage (fast, simple, 5–10MB limit per origin — plenty for now).
 * Plus JSON export/import for cross-device moves and backups.
 *
 * Save format is a single versioned blob:
 *   v1: { v: 1, savedAt, modules: { resources, buildings, agents } }
 *   v2: adds 'viz' to modules (cloud particle counts per archetype)
 *   v3: adds 'research' module.
 *   v4: adds 'prestige' module.
 *
 * Each module owns its own slice via `serialize()` / `deserialize()`. The
 * SaveManager just shuttles bytes in and out.
 */
import type { Game } from './Game';

export const STORAGE_KEY = 'agent-genesis:save:v1';
const CURRENT_VERSION = 4 as const;

export interface SaveBlob {
  v: number;
  savedAt: string;
  modules: Record<string, unknown>;
}

export class SaveManager {
  private rawLocal: string | null = null;
  private savedAt: number | null = null;
  localWritesEnabled = true;

  constructor(private game: Game) {}

  get localSavedAt(): number | null {
    return this.savedAt;
  }

  isLocalCurrent(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEY) === this.rawLocal;
    } catch {
      return false;
    }
  }

  /** Collect every registered module's serializable state. */
  private snapshot(): SaveBlob {
    const modules: Record<string, unknown> = {};
    for (const m of this.game.modules.values()) {
      modules[m.id] = m.serialize();
    }
    return { v: CURRENT_VERSION, savedAt: new Date().toISOString(), modules };
  }

  private restore(blob: SaveBlob): boolean {
    if (
      blob.v !== 1 &&
      blob.v !== 2 &&
      blob.v !== 3 &&
      blob.v !== CURRENT_VERSION
    ) {
      console.warn(`[save] unknown save version: ${blob.v}`);
      return false;
    }
    for (const m of this.game.modules.values()) {
      const slice = blob.modules[m.id];
      if (slice !== undefined) {
        m.deserialize(slice);
      }
    }
    return true;
  }

  /** Auto-save to localStorage. Returns true on success. */
  saveLocal(): boolean {
    try {
      if (!this.localWritesEnabled || !this.isLocalCurrent()) return false;
      const blob = this.snapshot();
      // A backward clock jump must not move the production checkpoint back.
      const savedAt = Math.max(Date.now(), this.savedAt ?? 0);
      blob.savedAt = new Date(savedAt).toISOString();
      const raw = JSON.stringify(blob);
      localStorage.setItem(STORAGE_KEY, raw);
      this.rawLocal = raw;
      this.savedAt = savedAt;
      return true;
    } catch (err) {
      console.error('[save] localStorage write failed:', err);
      return false;
    }
  }

  /** Auto-load from localStorage. Returns true if a save was applied. */
  loadLocal(): boolean {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      this.rawLocal = raw;
      this.savedAt = null;
      if (!raw) return false;
      const blob = JSON.parse(raw) as SaveBlob;
      if (!this.restore(blob)) return false;
      const parsed = typeof blob.savedAt === 'string' ? Date.parse(blob.savedAt) : NaN;
      this.savedAt = Number.isFinite(parsed) ? parsed : null;
      return true;
    } catch (err) {
      console.error('[save] localStorage read failed:', err);
      return false;
    }
  }

  /** Export current state as a downloadable JSON file. */
  exportToFile(): void {
    const blob = this.snapshot();
    const json = JSON.stringify(blob, null, 2);
    const file = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agent-genesis-${blob.savedAt.replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /** Import a save from a File object. Returns true on success. */
  async importFromFile(file: File): Promise<boolean> {
    try {
      const text = await file.text();
      const blob = JSON.parse(text) as SaveBlob;
      if (!this.localWritesEnabled || !this.isLocalCurrent()) return false;
      const slices = blob?.modules;
      if (!slices || typeof slices !== 'object' || Array.isArray(slices)) return false;
      const known = [...this.game.modules.keys()].filter((id) => Object.hasOwn(slices, id));
      if (!known.length || known.some((id) => {
        const value = slices[id];
        return !value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length;
      })) return false;

      // Some serializers return live references, so snapshot by value.
      const previous = structuredClone(this.snapshot());
      let committed = false;
      let rejectedVersion = false;
      try {
        if (!this.restore(blob)) {
          // Unsupported versions are rejected before any module is touched.
          rejectedVersion = true;
          return false;
        }
        // Imported timestamps are never used as production checkpoints.
        this.game.bus.emit('load', undefined);
        committed = this.saveLocal();
        return committed;
      } finally {
        if (!committed && !rejectedVersion) {
          this.restore(previous);
          this.game.bus.emit('load', undefined);
        }
      }
    } catch (err) {
      console.error('[save] import failed:', err);
      return false;
    }
  }

  /** Wipe all save state (memory + localStorage). */
  hardReset(): void {
    if (!this.localWritesEnabled || !this.isLocalCurrent()) return;
    this.localWritesEnabled = false; // A following pagehide must not recreate the erased save.
    localStorage.removeItem(STORAGE_KEY);
    this.game.bus.emit('reset', undefined);
  }
}
