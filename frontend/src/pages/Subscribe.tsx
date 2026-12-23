import { useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Check, CircleCheck, Lock, TriangleAlert } from 'lucide-react'
import Layout from '../components/Layout'
import Maintenance from '../components/Maintenance'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import type { Category } from '../lib/types'
import { useApi } from '../lib/useApi'
import '../styles/subscribe.css'

interface SubState {
  categories: Category[]
  domestic_subscribed_ids: number[]
  global_subscribed_ids: number[]
  current_email: string | null
  is_subscribed: boolean
  is_verified: boolean
  toss_client_key: string
  skip_payment: boolean
}

const CAT_LIST = ['정치', '경제', 'IT', '문화', '스포츠', '예술', '연예', '국제', '사회']
const SUB_PRICE = 2900

declare global {
  interface Window {
    TossPayments?: (key: string) => { requestPayment: (method: string, opts: Record<string, unknown>) => Promise<void> }
  }
}

function loadToss(): Promise<void> {
  if (window.TossPayments) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://js.tosspayments.com/v1/payment'
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('결제 모듈을 불러오지 못했어요.'))
    document.head.appendChild(s)
  })
}

const STEPS = [
  ['카테고리 고르기', '국내 · 해외 9개 중 원하는 것만'],
  ['이메일 · 결제', '받을 주소를 적고 구독 시작'],
  ['메일 인증', '받은 메일의 링크 누르기'],
  ['하루 두 번 받기', '카테고리별 최신 뉴스 5건'],
]

const BENEFITS = [
  ['AI 요약', '긴 기사도 3~4줄로'],
  ['맞춤 구성', '고른 카테고리만 모아서'],
  ['자동 수집', '발송 직전 최신 기사로'],
  ['앱 설치 없이', '메일함에서 바로 읽기'],
]

function Steps() {
  return (
    <section className="sb-card">
      <h2 className="sb-h2">어떻게 받나요?</h2>
      <ol className="sb-steps">
        {STEPS.map(([t, d], i) => (
          <li key={t}><b className="sb-step-no">{i + 1}</b><strong>{t}</strong><span>{d}</span></li>
        ))}
      </ol>
    </section>
  )
}

function Benefits() {
  return (
    <section className="sb-benefits">
      {BENEFITS.map(([k, t]) => <div key={k} className="sb-benefit"><span>{k}</span><strong>{t}</strong></div>)}
    </section>
  )
}

export default function Subscribe() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const { data, down, reload, setData } = useApi<SubState>('/api/v1/subscribe')
  const [tab, setTab] = useState<'domestic' | 'global'>('domestic')
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null)
  const [email, setEmail] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(() => {
    if (params.get('verified') === '1') return { text: '이메일 인증이 완료되었습니다! 구독이 활성화되었어요.', type: 'success' }
    if (params.get('mail_sent') === '1') return { text: '인증 메일을 발송했어요. 이메일을 확인해 인증을 완료해주세요.', type: 'success' }
    if (params.get('pay_error') === '1') return { text: '결제가 완료되지 않았어요. 다시 시도해주세요.', type: 'error' }
    return null
  })
  // 누르는 즉시 화면부터 바꾸고 저장은 뒤에서 한다 (Render 서버가 자고 있으면 응답까지 수십 초 걸려서)
  // 같은 카테고리를 빠르게 여러 번 눌러도 요청이 순서대로 가도록 카테고리별로 줄을 세운다
  const saveQueue = useRef<Record<string, Promise<void>>>({})
  const toggleCategory = (cat: Category, isGlobal: boolean) => {
    if (!data) return
    const key = isGlobal ? 'global_subscribed_ids' : 'domestic_subscribed_ids'
    const want = !data[key].includes(cat.id)
    setData((prev) => prev && {
      ...prev,
      [key]: want ? [...prev[key].filter((x) => x !== cat.id), cat.id] : prev[key].filter((x) => x !== cat.id),
    })
    const label = isGlobal ? '해외' : '국내'
    setResult({ text: want ? `${label} ${cat.name} 구독했어요!` : `${label} ${cat.name} 구독을 해지했어요.`, ok: want })

    const qk = `${key}:${cat.id}`
    saveQueue.current[qk] = (saveQueue.current[qk] ?? Promise.resolve()).then(async () => {
      try {
        const d = await api<{ success: boolean; message?: string }>(`/categories/${cat.id}/subscribe`, {
          method: 'POST', body: { is_global: isGlobal ? 1 : 0, subscribed: want },
        })
        if (!d.success) throw new Error(d.message ?? '')
      } catch {
        setResult({ text: `${cat.name} 구독을 저장하지 못했어요. 다시 눌러주세요.`, ok: false })
        reload()  // 서버에 저장된 상태로 되돌린다
      }
    })
  }

  const subscribeDirect = async (addr: string) => {
    setBusy(true)
    try {
      await api('/api/v1/subscribe', { method: 'POST', body: { email: addr } })
      setMsg({ text: '인증 메일을 발송했어요. 이메일을 확인해 인증을 완료해주세요.', type: 'success' })
      setEmail(''); setNewEmail('')
      reload()
    } catch (e) {
      setMsg({ text: (e as Error).message, type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const pay = async (e: FormEvent) => {
    e.preventDefault()
    if (!data) return
    if (data.skip_payment) return subscribeDirect(email.trim())
    try {
      await loadToss()
      const toss = window.TossPayments!(data.toss_client_key)
      const orderId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      await toss.requestPayment('카드', {
        amount: SUB_PRICE,
        orderId,
        orderName: 'News Delivery 뉴스레터 구독',
        successUrl: `${location.origin}/subscribe/payment/success?email=${encodeURIComponent(email.trim())}`,
        failUrl: `${location.origin}/subscribe?pay_error=1`,
        customerEmail: email.trim(),
      })
    } catch (err) {
      const e2 = err as { code?: string; message?: string }
      if (e2.code !== 'USER_CANCEL') alert(`결제 중 오류가 발생했습니다: ${e2.message}`)
    }
  }

  const unsubscribe = async () => {
    if (!confirm('구독을 취소할까요?')) return
    await api('/api/v1/unsubscribe', { method: 'POST' })
    reload()
  }

  const cats = (data?.categories ?? []).filter((c) => CAT_LIST.includes(c.name))
  const subscribedIds = tab === 'global' ? data?.global_subscribed_ids ?? [] : data?.domestic_subscribed_ids ?? []
  const subscribed = !!data?.is_subscribed

  if (down && !data) {
    return <Layout title="구독하기"><main className="main-content"><Maintenance onRetry={reload} /></main></Layout>
  }

  return (
    <Layout title="구독하기">
      <div className="pg-subscribe">
        <section className="sb-intro">
          <p className="sb-eyebrow">NewsDeliver 뉴스레터</p>
          <h1>관심 있는 뉴스만 골라<br />하루 두 번 메일로 받아 보세요</h1>
          <p className="sb-lead">AI가 기사를 3~4줄로 요약해서 아침 7:30 · 저녁 6:30에 보내 드려요</p>
        </section>

        <div className="sb-layout">
          <div className="sb-main">
            {msg && <div className={`message ${msg.type}`}>{msg.text}</div>}
            {user ? (
              <>
                <section className="sb-card">
                  <div className="sb-card-head">
                    <h2 className="sb-h2"><span className="sb-no">1</span>관심 카테고리 고르기</h2>
                    <div className="sb-seg" role="tablist">
                      <button type="button" role="tab" aria-selected={tab === 'domestic'} className={tab === 'domestic' ? 'on' : ''} onClick={() => { setTab('domestic'); setResult(null) }}>국내</button>
                      <button type="button" role="tab" aria-selected={tab === 'global'} className={tab === 'global' ? 'on' : ''} onClick={() => { setTab('global'); setResult(null) }}>해외</button>
                    </div>
                  </div>
                  <p className="sb-sub">누르는 즉시 저장돼요 · 국내와 해외를 따로 고를 수 있어요</p>
                  <div className="sb-cats">
                    {!data && Array.from({ length: 9 }, (_, i) => <span key={i} className="sb-cat skeleton" />)}
                    {cats.map((c) => {
                      const on = subscribedIds.includes(c.id)
                      return (
                        <button key={c.id} type="button" aria-pressed={on} className={`sb-cat${on ? ' on' : ''}`} onClick={() => toggleCategory(c, tab === 'global')}>
                          <span className="sb-box" aria-hidden="true">{on && <Check size={13} strokeWidth={3} />}</span>{c.name}
                        </button>
                      )
                    })}
                  </div>
                  {result && (
                    <p className={`sb-toast${result.ok ? '' : ' off'}`} role="status">
                      {result.ok && <Check size={15} strokeWidth={2.6} />}{result.text}
                    </p>
                  )}
                </section>

                <section className="sb-card">
                  <h2 className="sb-h2"><span className="sb-no">2</span>받을 이메일</h2>
                  {subscribed ? (
                    <>
                      <p className="sb-status">
                        <CircleCheck size={16} /> 지금 <strong>{data?.current_email}</strong> 로 받고 있어요
                        {data?.is_verified
                          ? <span className="sb-pill ok">인증완료</span>
                          : <span className="sb-pill warn"><TriangleAlert size={12} /> 인증 필요 · 받은 메일을 확인해 주세요</span>}
                      </p>
                      <form className="sb-email-row" onSubmit={(e) => { e.preventDefault(); subscribeDirect(newEmail.trim()) }}>
                        <label htmlFor="sb-new-mail" className="sb-label">바꿀 이메일</label>
                        <input id="sb-new-mail" type="email" placeholder="새 이메일 주소" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
                        <button type="submit" className="sb-btn-line" disabled={busy}>이메일 변경</button>
                      </form>
                    </>
                  ) : (
                    <form id="sb-form" onSubmit={pay}>
                      <label htmlFor="sb-mail" className="sb-label">이메일 주소</label>
                      <input id="sb-mail" className="sb-input" type="email" placeholder="example@email.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                      <p className="sb-hint">{data?.skip_payment ? '이 주소로 인증 메일이 가요. 인증을 마치면 발송이 시작돼요' : '결제 후 이 주소로 인증 메일이 가요. 인증을 마쳐야 발송이 시작돼요'}</p>
                    </form>
                  )}
                </section>
              </>
            ) : (
              <section className="sb-card sb-login">
                <Lock size={36} aria-hidden="true" />
                <h2 className="sb-h2">로그인하고 구독을 시작하세요</h2>
                <p className="sb-sub">카테고리 선택과 뉴스레터 구독은 로그인 후에 할 수 있어요</p>
                <Link to="/login" className="sb-btn">로그인하기</Link>
                <p className="sb-hint">계정이 없으신가요? <Link to="/signup" className="sb-link">회원가입</Link></p>
              </section>
            )}
          </div>

          <aside className="sb-side">
            <section className="sb-price">
              <span className="sb-price-label">1개월 구독</span>
              <strong className="sb-price-num">₩{SUB_PRICE.toLocaleString()}<small> / 월</small></strong>
              <div className="sb-chips"><span>오전 7:30</span><span>오후 6:30</span><span>카테고리별 5건</span></div>
            </section>
            {user && (
              <section className="sb-card sb-bill">
                <h2 className="sb-h3">{subscribed ? '구독 정보' : '결제 정보'}</h2>
                <div className="sb-line"><span>국내 카테고리</span><b>{data?.domestic_subscribed_ids.length ?? 0}개</b></div>
                <div className="sb-line"><span>해외 카테고리</span><b>{data?.global_subscribed_ids.length ?? 0}개</b></div>
                <div className="sb-line"><span>발송</span><b>하루 2회</b></div>
                {subscribed ? (
                  <button type="button" onClick={unsubscribe} className="sb-btn-text">구독 취소</button>
                ) : (
                  <>
                    <div className="sb-total"><b>결제 금액</b><b>{data?.skip_payment ? '테스트 모드 · 결제 생략' : `월 ${SUB_PRICE.toLocaleString()}원`}</b></div>
                    <label className="sb-agree">
                      <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                      <span>[필수] {data?.skip_payment ? '이용약관' : '정기 결제와 이용약관'}에 동의해요</span>
                    </label>
                    <button type="submit" form="sb-form" className="sb-btn" disabled={!agreed || busy || !data}>
                      {data?.skip_payment ? '인증 메일 받기' : `월 ${SUB_PRICE.toLocaleString()}원으로 구독 시작하기`}
                    </button>
                    <p className="sb-hint">결제 후 이메일 인증을 마치면 구독이 시작돼요. 구독 중에는 여기서 이메일 변경과 구독 취소를 할 수 있어요</p>
                  </>
                )}
              </section>
            )}
          </aside>
        </div>
        <div className="sb-more">
          <Steps />
          <Benefits />
        </div>
      </div>
    </Layout>
  )
}
