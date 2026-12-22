import type { Actorum } from '../types/cursus.js'
import type { Phasis, Progressus, PhaseDurations } from '../types/progressus.js'
import { averagePhaseMs, estimateEtaMs, phaseStartedAt, PHASE_ORDER } from './progressus.js'

const CACHE_TTL_MS = 5 * 60_000
const HISTORY_LIMIT = 20

interface CacheEntry { avg: Partial<Record<Phasis, number>>; sampleCount: number; at: number }

/**
 * EtaEstimator — "an ETA derived from recent run timings" (first-image-honest-wait), shared by
 * every surface that reports a run's progress (web SSE, Telegram `/status`) so neither invents
 * its own number.
 *
 * Caches the per-modus historical average so attaching an ETA to a progress report never costs
 * a database round trip per report — refreshed every `CACHE_TTL_MS`, not per call. Stateful
 * (holds the cache + the store it reads); the math it calls into (`averagePhaseMs`/
 * `estimateEtaMs`/`phaseStartedAt`) stays pure in `./progressus.js`.
 */
export class EtaEstimator {
  private readonly cache = new Map<string, CacheEntry>()
  constructor(private readonly actorum: Pick<Actorum, 'findRecentCompleted'>) {}

  /**
   * The ETA (ms remaining) for a run now reporting `phase`, or `undefined` when there is
   * nothing honest to say — the store can't answer `findRecentCompleted`, too few recent runs
   * of this modus have completed, or `phase` is terminal/unordered.
   *
   * `timeline` is the run's OWN progressus history up to (not including) this report — used only
   * to find when it entered the phase it is currently in, never to source the average itself.
   */
  async estimate(
    modusId: string,
    phase: Phasis,
    timeline: readonly Progressus[],
    now: Date,
  ): Promise<number | undefined> {
    if (!PHASE_ORDER.includes(phase)) return undefined
    const entry = await this._avgFor(modusId, now)
    if (!entry) return undefined
    const startedAt = phaseStartedAt(timeline, phase, now)
    const elapsedMs = Math.max(0, now.getTime() - startedAt.getTime())
    return estimateEtaMs(entry.avg, phase, elapsedMs, entry.sampleCount)
  }

  private async _avgFor(modusId: string, now: Date): Promise<CacheEntry | undefined> {
    const cached = this.cache.get(modusId)
    if (cached && now.getTime() - cached.at < CACHE_TTL_MS) return cached
    if (!this.actorum.findRecentCompleted) return undefined
    const recent = await this.actorum.findRecentCompleted(modusId, HISTORY_LIMIT).catch(() => [])
    const histories = recent.map(a => a.phaseDurations).filter((pd): pd is PhaseDurations => !!pd)
    const entry: CacheEntry = { avg: averagePhaseMs(histories), sampleCount: histories.length, at: now.getTime() }
    this.cache.set(modusId, entry)
    return entry
  }
}
