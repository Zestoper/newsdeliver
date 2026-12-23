import { Wrench } from 'lucide-react'

// 점검이 끝나는 날을 알 때만 적는다 (이 날이 지나면 날짜 없는 안내로 저절로 돌아간다)
// 2027-01-01: Neon 무료 사용량이 초기화되는 날
const UNTIL = { year: 2027, month: 1, day: 1 }

function untilText(now = new Date()): string | null {
  const end = new Date(UNTIL.year, UNTIL.month - 1, UNTIL.day + 1) // 그날 밤 12시까지
  return now < end ? `${UNTIL.month}월 ${UNTIL.day}일` : null
}

// 서버나 DB가 멈춰 내용을 불러오지 못할 때 빈 화면 대신 보여 주는 안내
export default function Maintenance({ onRetry }: { onRetry: () => void }) {
  const until = untilText()
  return (
    <div className="maintenance" role="status">
      <span className="maintenance-icon"><Wrench size={26} /></span>
      <h2>{until ? `${until}까지 점검 중이에요` : '현재 점검 중이에요'}</h2>
      <p>지금은 내용을 불러올 수 없어요.<br />{until ? '점검이 끝나면 다시 찾아와 주세요.' : '조금 뒤에 다시 찾아와 주세요.'}</p>
      <button type="button" onClick={onRetry}>다시 시도</button>
    </div>
  )
}
