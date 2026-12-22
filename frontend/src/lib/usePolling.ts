import { useEffect, useRef } from 'react'

const IDLE_LIMIT = 5 * 60 * 1000 // 이 시간 동안 조작이 없으면 자리를 비운 것으로 본다

/**
 * 화면을 보고 있을 때만 주기적으로 실행한다.
 * 열어만 둔 탭이 계속 요청하면 DB(Neon)가 잠들지 못해 무료 사용량을 다 쓰게 된다.
 * 탭이 가려지거나 5분 넘게 조작이 없으면 멈추고, 돌아오면 바로 한 번 확인한다.
 */
export function usePolling(fn: () => void, ms: number, enabled: boolean) {
  const saved = useRef(fn)
  useEffect(() => { saved.current = fn })

  useEffect(() => {
    if (!enabled) return
    let lastRun = 0
    let lastActive = Date.now()
    const run = () => { lastRun = Date.now(); saved.current() }
    const tick = () => {
      if (document.hidden || Date.now() - lastActive > IDLE_LIMIT) return
      run()
    }
    // 돌아왔을 때 마지막 확인이 오래됐으면 다음 주기를 기다리지 않는다
    const wake = () => {
      if (document.hidden) return
      lastActive = Date.now()
      if (Date.now() - lastRun >= ms) run()
    }
    const events = ['pointermove', 'pointerdown', 'keydown', 'scroll'] as const

    run()
    const timer = setInterval(tick, ms)
    document.addEventListener('visibilitychange', wake)
    events.forEach((e) => window.addEventListener(e, wake, { passive: true }))
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', wake)
      events.forEach((e) => window.removeEventListener(e, wake))
    }
  }, [ms, enabled])
}
