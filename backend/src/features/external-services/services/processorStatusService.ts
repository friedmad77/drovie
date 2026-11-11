import { createServiceLogger } from '../../../utils/logger';
import { fetchProcessorStatus, resolveStatusdUrl } from './processorStatusClient';
import { ProcessorUnreachableReason, PutioStatus } from '../types/processorStatus';

const logger = createServiceLogger('ProcessorStatus');

/** Daemon refreshes every 2s; polling faster returns the same snapshot. */
export const ACTIVE_POLL_MS = 3_000;
export const IDLE_POLL_MS = 30_000;

export interface ProcessorSnapshot {
  reachable: boolean;
  unreachableReason: ProcessorUnreachableReason | null;
  /** Last GOOD reading. Retained across failures on purpose. */
  status: PutioStatus | null;
  /** Age of `status` in ms, or null if we have never had a reading. */
  snapshotAgeMs: number | null;
}

export class ProcessorStatusService {
  private timer: NodeJS.Timeout | null = null;
  private active = false;
  private lastStatus: PutioStatus | null = null;
  private lastStatusAt: number | null = null;
  private reachable = false;
  private unreachableReason: ProcessorUnreachableReason | null = null;
  private loggedUnreachable = false;
  private generation = 0;

  constructor(private readonly baseUrl: string = resolveStatusdUrl()) {}

  start(): void {
    if (this.timer) return;
    logger.info(`Polling putio-statusd at ${this.baseUrl}`);
    void this.refreshNow();
    this.schedule();
  }

  stop(): void {
    this.generation++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Active while transfers are in flight; idle otherwise. */
  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (this.timer) { this.generation++; clearTimeout(this.timer); this.schedule(); }
  }

  currentIntervalMs(): number {
    return this.active ? ACTIVE_POLL_MS : IDLE_POLL_MS;
  }

  getSnapshot(): ProcessorSnapshot {
    return {
      reachable: this.reachable,
      unreachableReason: this.unreachableReason,
      status: this.lastStatus,
      snapshotAgeMs: this.lastStatusAt === null ? null : Date.now() - this.lastStatusAt,
    };
  }

  /**
   * One refresh. Never throws and never spams the log: an absent daemon is
   * expected operation, so it is logged once per outage, not once per poll.
   */
  async refreshNow(): Promise<void> {
    try {
      const result = await fetchProcessorStatus(this.baseUrl);
      if (result.reachable) {
        this.lastStatus = result.status;
        this.lastStatusAt = Date.now();
        this.reachable = true;
        this.unreachableReason = null;
        if (this.loggedUnreachable) {
          logger.info('putio-statusd reachable again');
          this.loggedUnreachable = false;
        }
        return;
      }
      this.reachable = false;
      this.unreachableReason = result.reason;
      if (!this.loggedUnreachable) {
        logger.info(`putio-statusd unavailable (${result.reason}) — progress view degraded, downloads unaffected`);
        this.loggedUnreachable = true;
      }
    } catch (error) {
      this.reachable = false;
      this.unreachableReason = 'bad_response';
      if (!this.loggedUnreachable) {
        logger.warn('putio-statusd refresh threw unexpectedly:', error);
        this.loggedUnreachable = true;
      }
    }
  }

  private schedule(): void {
    const gen = ++this.generation;
    this.timer = setTimeout(async () => {
      await this.refreshNow();
      if (gen === this.generation) this.schedule();
    }, this.currentIntervalMs());
  }
}

export const processorStatusService = new ProcessorStatusService();
