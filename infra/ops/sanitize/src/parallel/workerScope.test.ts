import { afterEach, describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import { logPhase } from '../measure/visibility.js'
import {
  assertNotStopped,
  currentWorker,
  RunStop,
  runAsWorker,
  WorkerStopped,
} from './workerScope.js'

afterEach(() => vi.restoreAllMocks())

describe('worker scope', () => {
  it('has no worker on the main connection and never stops it', () => {
    expect(currentWorker()).toBeUndefined()
    expect(() => assertNotStopped()).not.toThrow()
  })

  it('names the worker inside its scope and stops it once the run is stopping', async () => {
    const stop = new RunStop()
    await runAsWorker(2, stop, async () => {
      expect(currentWorker()).toBe(2)
      expect(() => assertNotStopped()).not.toThrow()
      stop.request()
      expect(() => assertNotStopped()).toThrow(WorkerStopped)
    })
  })

  it('puts the worker number, as a number only, on a phase line from a worker', async () => {
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    logPhase({ phase: 'assign', table: 'org', rows: 1, ms: 2 })
    await runAsWorker(3, new RunStop(), async () => {
      logPhase({ phase: 'assign', table: 'org', rows: 1, ms: 2 })
    })
    expect(spy.mock.calls[0]?.[1]).not.toHaveProperty('worker')
    expect(spy.mock.calls[1]?.[1]).toMatchObject({ worker: 3 })
    expect(typeof (spy.mock.calls[1]?.[1] as { worker: unknown }).worker).toBe('number')
  })
})

describe('run stop', () => {
  it('is settled at once when no pool is running', async () => {
    const stop = new RunStop()
    expect(stop.stopped).toBe(false)
    stop.request()
    expect(stop.stopped).toBe(true)
    expect(await stop.settled(5)).toBe(true)
  })

  it('waits for a tracked pool to finish, and gives up after the limit', async () => {
    const stop = new RunStop()
    let release: () => void = () => undefined
    stop.track(new Promise<void>((resolve) => (release = resolve)))
    expect(await stop.settled(5)).toBe(false)
    const waiting = stop.settled(1000)
    release()
    expect(await waiting).toBe(true)
    expect(await stop.settled(5)).toBe(true)
  })

  it('counts a pool that failed as settled', async () => {
    const stop = new RunStop()
    stop.track(Promise.reject(new Error('boom')))
    expect(await stop.settled(1000)).toBe(true)
  })
})
