/**
 * On-demand requestAnimationFrame loop. A frame is scheduled only while `step` reports remaining work; once it
 * returns false the loop goes idle (no rAF at all) until `wake()` is called again. The frame that reports "no more
 * work" has already run, so the final settle frame is always rendered.
 */
export type FrameLoopOptions = {
  request: (callback: (now: number) => void) => number
  cancel: (id: number) => void
  /** False while the loop must not run at all (e.g. the document is hidden). */
  canRun: () => boolean
  /** Runs one frame. `resumed` is true for the first frame after an idle period. Returns whether more work remains. */
  step: (now: number, resumed: boolean) => boolean
}

export function createFrameLoop({ request, cancel, canRun, step }: FrameLoopOptions) {
  let id = 0
  let disposed = false
  let resumed = true

  const schedule = () => {
    id = request(frame)
  }

  function frame(now: number) {
    id = 0
    if (disposed) return
    if (!canRun()) {
      resumed = true
      return
    }
    const first = resumed
    resumed = false
    if (step(now, first)) schedule()
    else resumed = true
  }

  return {
    wake() {
      if (disposed || id !== 0 || !canRun()) return
      schedule()
    },
    stop() {
      if (id !== 0) cancel(id)
      id = 0
      resumed = true
    },
    dispose() {
      disposed = true
      if (id !== 0) cancel(id)
      id = 0
    },
  }
}
