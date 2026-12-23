import { useCallback, useEffect, useState } from 'react'
import { api, isServerDown } from './api'

// GET 요청 하나를 불러오는 훅 — 경로가 바뀌면 다시 불러온다
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [down, setDown] = useState(false) // 서버 · DB가 멈춘 상태 → 점검 안내를 보여 준다
  const [loading, setLoading] = useState(!!path)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!path) return
    let alive = true
    setLoading(true)
    setError(null)
    setDown(false)
    api<T>(path)
      .then((d) => { if (alive) setData(d) })
      .catch((e: Error) => { if (alive) { setError(e.message); setDown(isServerDown(e)) } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [path, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return { data, error, down, loading, reload, setData }
}
