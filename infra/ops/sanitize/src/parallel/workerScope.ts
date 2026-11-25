import { AsyncLocalStorage } from 'node:async_hooks'

/** Something that can tell a worker to start no new page. */
export interface StopCheck {
  readonly stopped: boolean
}

interface Scope {
  worker: number
  stop: StopCheck
}

const store = new AsyncLocalStorage<Scope>()

/** Thrown at a page or table boundary after the run asked its workers to stop. */
export class WorkerStopped extends Error {
  constructor() {
    super('worker stopped')
    this.name = 'WorkerStopped'
  }
}

/**
 * The run's stop request. A SIGTERM sets it. Workers read it before each page and each table,
 * and the signal handler waits for them to close their connections before it tears down.
 */
export class RunStop implements StopCheck {
  private requested = false
  private readonly running = new Set<Promise<void>>()

  get stopped(): boolean {
    return this.requested
  }

  request(): void {
    this.requested = true
  }

  /** Remembers a pool until it has settled, so `settled` can wait for it. */
  track(work: Promise<unknown>): void {
    const done = work.then(
      () => undefined,
      () => undefined,
    )
    this.running.add(done)
    void done.then(() => this.running.delete(done))
  }

  /** Resolves when every tracked pool has closed its connections, or after `timeoutMs`. */
  async settled(timeoutMs: number): Promise<boolean> {
    if (this.running.size === 0) return true
    let timer: NodeJS.Timeout | undefined
    const expired = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs)
    })
    const all = Promise.all([...this.running]).then(() => true)
    try {
      return await Promise.race([all, expired])
    } finally {
      clearTimeout(timer)
    }
  }
}

/** Runs `body` as worker number `worker`. Log lines and page loops inside it see that scope. */
export function runAsWorker<T>(
  worker: number,
  stop: StopCheck,
  body: () => Promise<T>,
): Promise<T> {
  return store.run({ worker, stop }, body)
}

/** The worker number of the running task, or undefined on the main connection. */
export function currentWorker(): number | undefined {
  return store.getStore()?.worker
}

/** A worker starts no new page or table once the run is stopping. The main connection never stops here. */
export function assertNotStopped(): void {
  if (store.getStore()?.stop.stopped === true) throw new WorkerStopped()
}
