import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import type { Response } from 'express'
import { previewClientClosed } from '../marketingSupportListController.js'

function response() {
  const emitter = new EventEmitter()
  const res = {
    writableFinished: false,
    destroyed: false,
    on: emitter.on.bind(emitter),
    off: emitter.off.bind(emitter),
    emit: emitter.emit.bind(emitter),
  }
  return res
}

describe('preview connection close', () => {
  it('stops a preview whose response closes before it finishes', () => {
    const res = response()
    const watch = previewClientClosed(res as unknown as Response)
    expect(watch.stop()).toBe(false)
    res.emit('close')
    expect(watch.stop()).toBe(true)
    watch.detach()
  })

  it('ignores the close that follows a finished response', () => {
    const res = response()
    res.writableFinished = true
    const watch = previewClientClosed(res as unknown as Response)
    res.emit('close')
    expect(watch.stop()).toBe(false)
    watch.detach()
  })

  it('stops when the response is destroyed before it finishes', () => {
    const res = response()
    const watch = previewClientClosed(res as unknown as Response)
    res.destroyed = true
    expect(watch.stop()).toBe(true)
    watch.detach()
  })
})
