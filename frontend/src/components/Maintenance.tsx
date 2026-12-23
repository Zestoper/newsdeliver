import { Wrench } from 'lucide-react'

// 서버나 DB가 멈춰 내용을 불러오지 못할 때 빈 화면 대신 보여 주는 안내
export default function Maintenance({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="maintenance" role="status">
      <span className="maintenance-icon"><Wrench size={26} /></span>
      <h2>현재 점검 중이에요</h2>
      <p>지금은 내용을 불러올 수 없어요.<br />조금 뒤에 다시 찾아와 주세요.</p>
      <button type="button" onClick={onRetry}>다시 시도</button>
    </div>
  )
}
