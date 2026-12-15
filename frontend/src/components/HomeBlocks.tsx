import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { excerpt, fmtShort, usableImage } from '../lib/format'
import type { Category, NewsItem } from '../lib/types'

// 분류 · 언론사 · 시각을 한 줄로 (값이 없는 칸은 빼고 보여준다)
function Meta({ n, views = false }: { n: NewsItem; views?: boolean }) {
  const parts: React.ReactNode[] = []
  if (n.category_name) parts.push(<b key="c" className="hb-tag">{n.category_name}</b>)
  if (n.source) parts.push(<span key="s">{n.source}</span>)
  if (views && n.view_count) parts.push(<span key="v">조회 {n.view_count.toLocaleString()}</span>)
  const t = fmtShort(n.created_at)
  if (t) parts.push(<span key="t">{t}</span>)
  return (
    <span className="hb-meta">
      {parts.map((p, i) => <span key={i} className="hb-meta-part">{i > 0 && <span className="hb-dot" aria-hidden="true">·</span>}{p}</span>)}
    </span>
  )
}

// 최신 뉴스: 큰 기사 1개 + 썸네일 목록
export function LatestBlock({ items, loading }: { items: NewsItem[] | undefined; loading: boolean }) {
  if (loading && !items) {
    return <div className="hb-latest"><div className="hb-lead skeleton" style={{ minHeight: 320 }} /><div className="hb-rows">{Array.from({ length: 4 }, (_, i) => <span key={i} className="skeleton skeleton-line" style={{ width: '90%', margin: '18px 0' }} />)}</div></div>
  }
  if (!items || items.length === 0) return <div className="empty-state"><p>보여 줄 뉴스가 없어요.</p></div>
  const [lead, ...rest] = items
  return (
    <div className="hb-latest">
      <Link to={`/news/${lead.id}`} className="hb-lead">
        {usableImage(lead.image_url)
          ? <div className="hb-lead-img" style={{ backgroundImage: `url('${lead.image_url}')` }} />
          : null}
        <Meta n={lead} />
        <h3 className="hb-lead-title">{lead.title}</h3>
        {lead.content && <p className="hb-lead-desc">{excerpt(lead.content, 110)}</p>}
      </Link>
      <div className="hb-rows">
        {rest.slice(0, 4).map((n) => (
          <Link key={n.id} to={`/news/${n.id}`} className="hb-row">
            {usableImage(n.image_url) && <div className="hb-thumb" style={{ backgroundImage: `url('${n.image_url}')` }} />}
            <span className="hb-row-info">
              <span className="hb-row-title">{n.title}</span>
              <Meta n={n} />
            </span>
          </Link>
        ))}
      </div>
    </div>
  )
}

// 전체 / 내 구독 탭: 내 구독은 구독한 국내 카테고리 기사만 남긴다
export function useFeedTab(items: NewsItem[] | undefined) {
  const { user } = useAuth()
  const [tab, setTab] = useState<'all' | 'mine'>('all')
  const [mine, setMine] = useState<string[] | null>(null)
  useEffect(() => {
    if (tab !== 'mine' || !user || mine) return
    api<{ categories: Category[]; domestic_subscribed_ids: number[] }>('/api/v1/subscribe')
      .then((d) => setMine(d.categories.filter((c) => d.domestic_subscribed_ids.includes(c.id)).map((c) => c.name)))
      .catch(() => setMine([]))
  }, [tab, user, mine])
  const filtered = tab === 'all' ? items : items?.filter((n) => n.category_name && (mine ?? []).includes(n.category_name))
  return { tab, setTab, user, mine, filtered }
}

export function FeedTabs({ tab, setTab, loggedIn, mine }: { tab: 'all' | 'mine'; setTab: (t: 'all' | 'mine') => void; loggedIn: boolean; mine: string[] | null }) {
  let note: React.ReactNode = null
  if (tab === 'mine') {
    if (!loggedIn) note = <><Link to="/login" className="hb-note-link">로그인</Link>하면 구독한 카테고리 뉴스만 모아서 보여 줘요</>
    else if (mine && mine.length === 0) note = <>아직 구독한 카테고리가 없어요 · <Link to="/subscribe" className="hb-note-link">카테고리 고르기</Link></>
    else if (mine) note = <>구독 중: {mine.join(' · ')}</>
  }
  return (
    <div className="hb-tabs-row">
      <div className="hb-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>전체</button>
        <button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>내 구독</button>
      </div>
      {note && <span className="hb-note">{note}</span>}
    </div>
  )
}

const SECTIONS = ['정치', '경제', 'IT', '문화', '스포츠', '연예', '국제', '사회']

export function SectionLinks() {
  return (
    <section className="hb-sections">
      <h2 className="hb-h2">분야별 모아보기</h2>
      <div className="hb-section-grid">
        <Link to="/news">전체</Link>
        {SECTIONS.map((s) => <Link key={s} to={`/news?category=${encodeURIComponent(s)}`}>{s}</Link>)}
      </div>
    </section>
  )
}

// 좋아요 · 댓글: 탭 하나로 합치고 0개짜리는 빼서 보여준다
export function PopularTabs({ liked, commented, loading }: { liked: NewsItem[] | undefined; commented: NewsItem[] | undefined; loading: boolean }) {
  const [tab, setTab] = useState<'like' | 'comment'>('like')
  const list = (tab === 'like' ? liked : commented)?.filter((n) => (tab === 'like' ? n.like_count : n.comment_count)) ?? []
  return (
    <section className="hb-popular">
      <div className="hb-pop-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'like'} className={tab === 'like' ? 'on' : ''} onClick={() => setTab('like')}>좋아요 많은 뉴스</button>
        <button type="button" role="tab" aria-selected={tab === 'comment'} className={tab === 'comment' ? 'on' : ''} onClick={() => setTab('comment')}>댓글 많은 뉴스</button>
      </div>
      {loading && !liked ? <span className="skeleton skeleton-line" style={{ width: '80%', margin: '20px 0' }} /> : list.length === 0 ? (
        <div className="hb-empty">
          <b>{tab === 'like' ? '아직 좋아요를 받은 기사가 없어요' : '아직 댓글이 달린 기사가 없어요'}</b>
          <span>{tab === 'like' ? '마음에 드는 기사에 첫 좋아요를 눌러 보세요' : '기사를 읽고 첫 댓글을 남겨 보세요'}</span>
        </div>
      ) : (
        <ol className="hb-pop-list">
          {list.slice(0, 5).map((n, i) => (
            <li key={n.id}>
              <Link to={`/news/${n.id}`} className="hb-pop-item">
                <b className="hb-pop-rank">{i + 1}</b>
                <span className="hb-row-info">
                  <span className="hb-row-title">{n.title}</span>
                  <span className="hb-meta">{tab === 'like' ? `좋아요 ${n.like_count}` : `댓글 ${n.comment_count}`} · {fmtShort(n.created_at)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

// 실시간 BEST: 순위 칸 폭 고정 · 제목 두 줄 · 분야 · 조회수
export function BestList({ items }: { items: NewsItem[] | undefined }) {
  return (
    <ol className="sidebar-list hb-best">
      {(items ?? []).map((n, i) => (
        <li key={n.id} className="sidebar-item">
          <Link to={`/news/${n.id}`} className="hb-best-link">
            <b className={`hb-best-rank${i < 3 ? ' top' : ''}`}>{i + 1}</b>
            <span className="hb-row-info">
              <span className="hb-row-title">{n.title}</span>
              <Meta n={n} views />
            </span>
          </Link>
        </li>
      ))}
      {!items && Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="sidebar-item"><span className="skeleton skeleton-line" style={{ width: '90%', margin: '12px 14px' }} /></li>
      ))}
    </ol>
  )
}
