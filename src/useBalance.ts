import { useEffect, useRef, useState } from 'react'
import type { Stroke, ValveWindow } from './glide.ts'
import {
  StrokeBalance,
  type BalanceState,
  type ValveAction,
  type ValveLimits,
  type ValveProgram,
} from './strokeBalance.ts'

export type BalanceApi = {
  valveBalance: (limits?: ValveLimits, reset?: boolean) => Promise<BalanceState>
  watchBalance: (fn: (state: BalanceState) => void) => void
  pilotValves: (program: ValveProgram) => Promise<void>
  pilotPulse: (side: Stroke, manual: boolean) => Promise<boolean>
}

export function useBalance(fail: (e: unknown) => void) {
  const [real, show] = useState<BalanceState>()
  const [sim, update] = useState(() => new StrokeBalance().state)
  const [sandbox] = useState(() => new StrokeBalance(undefined, update))
  const release = useRef<(() => void) | null>(null)
  const [target, setTarget] = useState<{ field: keyof ValveLimits | 'reset' | 'limits' }>()
  const [pending, setPending] = useState(false)
  useEffect(() => {
    window.pulse.watchBalance(show)
    window.pulse.valveBalance().then(show).catch(fail)
    return () => release.current?.()
  }, [])
  const limits = real?.limits
  useEffect(() => {
    if (limits && !sandbox.state.pending) sandbox.configure(limits)
  }, [limits, !!sim.pending])
  async function configure(config: ValveLimits, reset: boolean, live: boolean) {
    setPending(true)
    try {
      const next = await window.pulse.valveBalance(config, reset && live)
      show(next)
      sandbox.configure(next.limits, reset && !live)
      return true
    } catch (e) {
      fail(e)
      return false
    } finally {
      setPending(false)
    }
  }
  function simulate(side: Stroke, width: number, action: ValveAction, done?: () => void) {
    const request = sandbox.begin(side, width, action)
    if (!request) return null
    const start = performance.now()
    const ms = action === 'hold' ? request.cap : width
    const timer = Number.isFinite(ms) ? window.setTimeout(() => finish(ms), ms) : undefined
    function finish(time: number) {
      if (release.current !== finishNow) return
      release.current = null
      clearTimeout(timer)
      request!.finish(time, true)
      done?.()
    }
    function finishNow() {
      finish(Math.min(ms, performance.now() - start))
    }
    release.current = finishNow
    return finishNow
  }
  const cancel = () => release.current?.()
  return { real, sim, configure, simulate, cancel, pending, target, setTarget }
}

export function useSimulatedWindows(
  windows: ValveWindow[] | undefined,
  at: number,
  balance: ReturnType<typeof useBalance>,
  paired: boolean,
) {
  const last = useRef(-1)
  const index = useRef(0)
  useEffect(() => {
    index.current = 0
    last.current = -1
    if (!windows) return
    return balance.cancel
  }, [windows])
  useEffect(() => {
    if (!windows) return
    const seek = at < last.current || at - last.current > 500
    if (seek) {
      balance.cancel()
      index.current = 0
    }
    const earliest = seek || last.current < 0 ? Math.max(0, at - 80) : last.current
    last.current = at
    while (index.current < windows.length && windows[index.current].start <= at) {
      const w = windows[index.current++]
      if (w.start >= earliest && w.end > at)
        balance.simulate(w.side, w.end - w.start, paired ? 'paired' : 'solo')
    }
  }, [windows, at])
}
