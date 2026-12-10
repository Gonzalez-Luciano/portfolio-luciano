import { describe, expect, it } from 'vitest'
import { createFrameLoop } from './frame-loop'

function harness(options: { more: () => boolean; canRun?: () => boolean }) {
  let nextId = 1
  const pending = new Map<number, (t: number) => void>()
  const steps: boolean[] = []
  let canRun = options.canRun ?? (() => true)
  const loop = createFrameLoop({
    request: (cb) => {
      const id = nextId++
      pending.set(id, cb)
      return id
    },
    cancel: (id) => void pending.delete(id),
    canRun: () => canRun(),
    step: (_now, resumed) => {
      steps.push(resumed)
      return options.more()
    },
  })
  const flush = (now = 16) => {
    const callbacks = [...pending.values()]
    pending.clear()
    for (const cb of callbacks) cb(now)
  }
  return { loop, pending, steps, flush, setCanRun: (fn: () => boolean) => (canRun = fn) }
}

describe('createFrameLoop (A-2: no permanent rAF loop)', () => {
  it('does not schedule anything until woken', () => {
    const h = harness({ more: () => false })
    expect(h.pending.size).toBe(0)
  })

  it('keeps scheduling while step reports work and stops after the final settle frame ran', () => {
    let work = 3
    const h = harness({ more: () => --work > 0 })
    h.loop.wake()
    for (let i = 0; i < 10; i++) h.flush()
    expect(h.steps).toHaveLength(3) // the last (settling) frame was rendered
    expect(h.pending.size).toBe(0)
  })

  it('wakes again after settling', () => {
    const h = harness({ more: () => false })
    h.loop.wake()
    h.flush()
    expect(h.pending.size).toBe(0)
    h.loop.wake()
    expect(h.pending.size).toBe(1)
    h.flush()
    expect(h.steps).toEqual([true, true])
  })

  it('flags only the first frame after an idle period as resumed', () => {
    let work = 3
    const h = harness({ more: () => --work > 0 })
    h.loop.wake()
    for (let i = 0; i < 5; i++) h.flush()
    expect(h.steps).toEqual([true, false, false])
  })

  it('never double-schedules when woken repeatedly', () => {
    const h = harness({ more: () => false })
    h.loop.wake()
    h.loop.wake()
    h.loop.wake()
    expect(h.pending.size).toBe(1)
  })

  it('does not schedule while it cannot run (hidden) and resumes on wake', () => {
    const h = harness({ more: () => true, canRun: () => false })
    h.loop.wake()
    expect(h.pending.size).toBe(0)
    h.setCanRun(() => true)
    h.loop.wake()
    expect(h.pending.size).toBe(1)
  })

  it('stops mid-flight when canRun turns false and does not step', () => {
    const h = harness({ more: () => true })
    h.loop.wake()
    h.setCanRun(() => false)
    h.flush()
    expect(h.steps).toHaveLength(0)
    expect(h.pending.size).toBe(0)
  })

  it('stop() cancels the pending frame', () => {
    const h = harness({ more: () => true })
    h.loop.wake()
    h.loop.stop()
    expect(h.pending.size).toBe(0)
    h.loop.wake()
    expect(h.pending.size).toBe(1)
  })

  it('dispose() cancels and ignores later wakes', () => {
    const h = harness({ more: () => true })
    h.loop.wake()
    h.loop.dispose()
    expect(h.pending.size).toBe(0)
    h.loop.wake()
    expect(h.pending.size).toBe(0)
  })
})
