import { getKstDate } from './date'

export interface TenureInfo {
  ym: string // '2024-05'
  shortLabel: string // '24.05~'
  fullLabel: string // '2024.05 가입 · 3년차'
  months: number
  tier: 'VETERAN' | 'SENIOR' | 'MEMBER'
  badgeClass: string
  darkBadgeClass: string
}

/**
 * 크루 가입년월(YYYY-MM)을 바탕으로 활동 연차와 리스펙 배지 스타일을 계산합니다.
 */
export function getTenureInfo(joinedYm?: string | null): TenureInfo | null {
  if (!joinedYm || !/^\d{4}-\d{2}$/.test(joinedYm.trim())) return null

  const [yStr, mStr] = joinedYm.trim().split('-')
  const year = parseInt(yStr, 10)
  const month = parseInt(mStr, 10)
  if (Number.isNaN(year) || Number.isNaN(month) || month < 1 || month > 12) return null

  const now = getKstDate()
  const months = Math.max(0, (now.getFullYear() - year) * 12 + (now.getMonth() + 1 - month))
  const yearOrder = Math.floor(months / 12) + 1
  const shortYear = yStr.slice(2)
  const shortLabel = `${shortYear}.${mStr}~`
  const fullLabel = `${yStr}.${mStr} 가입 · ${yearOrder}년차`

  if (months >= 24) {
    // 2년 이상 오래된 베테랑 크루원 (골드/앰버 리스펙 배지)
    return {
      ym: `${yStr}-${mStr}`,
      shortLabel: `🏅 ${shortLabel}`,
      fullLabel: `🏅 ${fullLabel}`,
      months,
      tier: 'VETERAN',
      badgeClass: 'bg-amber-50 border-amber-200 text-amber-700',
      darkBadgeClass: 'bg-amber-500/20 border-amber-400/40 text-amber-300',
    }
  }

  if (months >= 12) {
    // 1년 이상 꾸준한 크루원
    return {
      ym: `${yStr}-${mStr}`,
      shortLabel: `✨ ${shortLabel}`,
      fullLabel: `✨ ${fullLabel}`,
      months,
      tier: 'SENIOR',
      badgeClass: 'bg-emerald-50 border-emerald-200 text-emerald-700',
      darkBadgeClass: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300',
    }
  }

  // 1년 미만 크루원
  return {
    ym: `${yStr}-${mStr}`,
    shortLabel,
    fullLabel,
    months,
    tier: 'MEMBER',
    badgeClass: 'bg-gray-100 border-gray-200 text-gray-600',
    darkBadgeClass: 'bg-white/10 border-white/20 text-gray-300',
  }
}
