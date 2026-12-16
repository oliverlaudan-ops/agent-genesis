/**
 * Prestige / Realignment module.
 *
 * Owns the persistent meta-resource `insight`, which persists across runs.
 * Realignment resets the current run and grants insight based on the
 * accomplishments of that run.
 */
import type { Game } from '@core/Game';
import type { GameModule } from '@core/GameModule';
import type { AgentsModule, AgentArchetype } from '@modules/agents';
import type { BuildingsModule } from '@modules/buildings';
import type { ResearchModule } from '@modules/research';
import type { ResourcesModule } from '@modules/resources';
import { AchievementsModule } from '@modules/achievements';

export interface PrestigeNodeDef {
  id: AgentArchetype;
  extraBoost: number;
  name: string;
  description: string;
  cost: number;
}

export const PRESTIGE_DEFS: readonly PrestigeNodeDef[] = [
  { id: 'reasoner', name: 'Reasoner · Deep Logic', cost: 5, extraBoost: 0.06,
    description: 'Compute boost per trained Reasoner: 25% → 31%.' },
  { id: 'coder', name: 'Coder · Rapid Delivery', cost: 6, extraBoost: 0.07,
    description: 'Capital boost per trained Coder: 30% → 37%.' },
  { id: 'vision', name: 'Vision · Calibration', cost: 5, extraBoost: 0.12,
    description: 'Alignment boost per trained Vision: 40% → 52%. Cap unchanged.' },
  { id: 'planner', name: 'Planner · Orchestration', cost: 10, extraBoost: 0.03,
    description: 'Global production boost per trained Planner: 15% → 18%.' },
];

interface PrestigeState {
  insight: number;
  unlocked: AgentArchetype[];
  focus: AgentArchetype | null;
}

interface RealignPreview {
  insightGained: number;
  totalInsight: number;
  productionMultiplier: number;
  headStart: { data: number; compute: number };
}

interface ModulesLike {
  agents?: {
    totalPopulation(): number;
    resetRun(): void;
  };
  buildings?: {
    totalBuildings(): number;
    resetRun(): void;
  };
  research?: {
    totalRanks?(): number;
    getEffect(kind: string, targetId: string): number;
    resetRun(): void;
  };
  resources?: {
    getCapBonus(id: string): number;
    resetRun(): void;
  };
}

export const REALIGN_BUILDINGS = 50;

export function hasAlignmentBonus(bonus: number) {
  return bonus > 0.0001;
}

export class PrestigeModule implements GameModule {
  readonly id = 'prestige';

  private state: PrestigeState = { insight: 0, unlocked: [], focus: null };
  private modules: ModulesLike = {};
  private bus!: Game['bus'];
  private gameRef?: Game;
  private achievements?: AchievementsModule;

  init(game: Game): void {
    this.gameRef = game;
    this.bus = game.bus;

    const agents = game.modules.get('agents');
    if (agents && typeof (agents as AgentsModule).totalPopulation === 'function') {
      this.modules.agents = agents as AgentsModule;
    }

    const buildings = game.modules.get('buildings');
    if (buildings && typeof (buildings as BuildingsModule).totalBuildings === 'function') {
      this.modules.buildings = buildings as BuildingsModule;
    }

    const research = game.modules.get('research');
    if (research && typeof (research as ResearchModule).getEffect === 'function') {
      this.modules.research = research as ResearchModule;
    }

    const resources = game.modules.get('resources');
    if (resources && typeof (resources as ResourcesModule).getCapBonus === 'function') {
      this.modules.resources = resources as ResourcesModule;
    }

    const achievements = game.modules.get('achievements');
    if (achievements && typeof (achievements as AchievementsModule).bonusFor === 'function') {
      this.achievements = achievements as AchievementsModule;
    }
  }

  tick(): void {
    // Insight is a persistent meta-resource; nothing updates per-frame.
  }

  /** Total insight accumulated across all realignments. */
  insight(): number {
    return this.state.insight;
  }

  // Permanent, fixed-price unlocks are the spending ledger.
  availableInsight(): number {
    return PRESTIGE_DEFS.reduce((balance, def) =>
      balance - (this.owns(def.id) ? def.cost : 0), this.insight());
  }

  owns(id: AgentArchetype): boolean {
    return this.state.unlocked.includes(id);
  }

  unlockedCount(): number {
    return this.state.unlocked.length;
  }

  activeFocus(): AgentArchetype | null {
    return this.state.focus;
  }

  focusBonus(id: AgentArchetype): number {
    if (this.activeFocus() !== id) return 0;
    return PRESTIGE_DEFS.find(def => def.id === id)?.extraBoost ?? 0;
  }

  unlock(id: AgentArchetype): boolean {
    const def = PRESTIGE_DEFS.find(node => node.id === id);
    if (!def || this.owns(id) || this.availableInsight() < def.cost) return false;
    this.state.unlocked.push(id);
    if (!this.gameRef?.save.saveLocal()) {
      this.state.unlocked.pop();
      return false;
    }
    return true;
  }

  chooseFocus(id: AgentArchetype): boolean {
    if (this.activeFocus() || !this.owns(id)) return false;
    this.state.focus = id;
    if (!this.gameRef?.save.saveLocal()) {
      this.state.focus = null;
      return false;
    }
    return true;
  }

  /** Insight that would be gained by realigning right now. */
  insightGainedOnRealign(): number {
    const totalResearchRanks = this.modules.research?.totalRanks?.() ?? 0;
    const totalAgents = this.modules.agents?.totalPopulation() ?? 0;
    const totalBuildings = this.modules.buildings?.totalBuildings() ?? 0;
    const base = Math.floor(totalResearchRanks * 0.5 + totalAgents * 0.2 + totalBuildings * 0.1);
    const achievementMult = this.achievements
      ? this.achievements.bonusFor('insightGain')
      : 1;
    return Math.floor(base * achievementMult);
  }

  /** Whether the current run can be converted into insight. */
  realignAllowed(): boolean {
    const capBonus = this.modules.resources?.getCapBonus('alignment') ?? 0;
    const totalBuildings = this.modules.buildings?.totalBuildings() ?? 0;
    return hasAlignmentBonus(capBonus) && totalBuildings >= REALIGN_BUILDINGS;
  }

  /** Project the reward with the earned Insight included, without changing the run. */
  previewRealign(): RealignPreview {
    const insightGained = this.insightGainedOnRealign();
    const totalInsight = this.state.insight + insightGained;
    return {
      insightGained,
      totalInsight,
      productionMultiplier: this.globalProductionMult(totalInsight),
      headStart: this.headStartBonus(totalInsight),
    };
  }

  /** Convert the current run into insight, reset the run, save, and emit bus events. */
  performRealign(): boolean {
    if (!this.realignAllowed()) return false;
    const { insightGained, totalInsight } = this.previewRealign();
    const previous = this.state.insight;
    this.state.insight = totalInsight;
    this.state.focus = null;

    // Reset every other module's current-run state before saving so the
    // next run starts fresh while preserving our newly earned insight.
    this.modules.resources?.resetRun();
    this.modules.buildings?.resetRun();
    this.modules.agents?.resetRun();
    this.modules.research?.resetRun();

    // Emit events after reset so listeners see the post-realignment state.
    this.bus.emit('prestige:realign', {
      insightGained,
      totalInsight: this.state.insight,
    });
    this.bus.emit('prestige:insightChanged', {
      total: this.state.insight,
      delta: this.state.insight - previous,
    });

    // Persist immediately so the reset state survives the page reload.
    this.gameRef?.save?.saveLocal();
    return true;
  }

  /** Global multiplier applied to all production, based on insight. */
  globalProductionMult(insight = this.state.insight): number {
    return 1 + insight * 0.02;
  }

  /** Starting bonus resources for the next run after realigning. */
  headStartBonus(insight = this.state.insight): { data: number; compute: number } {
    return {
      data: Math.floor(insight / 5) * 10,
      compute: Math.floor(insight / 10) * 10,
    };
  }

  serialize(): unknown {
    return { ...this.state, unlocked: [...this.state.unlocked] };
  }

  deserialize(data: unknown): void {
    if (typeof data !== 'object' || data === null) return;
    const d = data as Partial<PrestigeState>;
    if (typeof d.insight !== 'number' || !Number.isSafeInteger(d.insight) || d.insight < 0) return;
    this.state = { insight: d.insight, unlocked: [], focus: null };
    if (Array.isArray(d.unlocked)) {
      for (const id of d.unlocked) {
        const def = PRESTIGE_DEFS.find(node => node.id === id);
        if (def && !this.owns(id) && this.availableInsight() >= def.cost) this.state.unlocked.push(id);
      }
    }
    if (d.focus && this.owns(d.focus)) this.state.focus = d.focus;
  }
}
