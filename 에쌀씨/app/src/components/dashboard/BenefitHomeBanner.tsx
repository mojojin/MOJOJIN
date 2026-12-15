'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'

interface HomeBenefit {
  id: string
  type: 'PARTNER' | 'GROUP_BUY' | 'AFFILIATE'
  title: string
  badge_text: string | null
  ends_at: string | null
  status: string
}

/**
 * 홈 대시보드 슬림 프로모션 배너
 * - 관리자에서 '홈 배너 노출(show_on_home)'을 켠 활성 항목이 있을 때만 1줄로 깔끔하게 표시됩니다.
 * - 진행 중인 공구/제휴가 없거나 테이블 미생성 시에는 아무것도 렌더링하지 않습니다.
 */
export default function BenefitHomeBanner() {
  const [item, setItem] = useState<HomeBenefit | null>(null)

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const supabase = createClient() as any
        const { data, error } = await supabase
          .from('crew_benefits')
          .select('id, type, title, badge_text, ends_at, status')
          .eq('is_active', true)
          .eq('show_on_home', true)
          .neq('status', 'CLOSED')
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false })
          .limit(1)

        if (!error && Array.isArray(data) && data.length > 0 && alive) {
          setItem(data[0])
        }
      } catch {
        // 테이블 미생성 등 오류 시 조용히 숨김
      }
    }
    load()
    return () => {
      alive = false
    }
  }, [])

  if (!item) return null

  let dday: string | null = null
  if (item.ends_at) {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const end = new Date(`${item.ends_at}T00:00:00`)
    const diff = Math.ceil((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
    if (diff < 0) return null
    dday = diff === 0 ? '오늘마감' : `D-${diff}`
  }

  const prefix =
    item.type === 'GROUP_BUY' ? '🛒 공구' : item.type === 'PARTNER' ? '🤝 제휴' : '🔗 추천'

  return (
    <Link
      href="/benefits"
      className="flex items-center justify-between gap-2.5 rounded-2xl bg-gray-950 text-white px-4 py-3 shadow-sm hover:bg-gray-900 active:scale-[0.99] transition"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="shrink-0 px-2 py-0.5 rounded-md bg-[#CCFF00] text-gray-950 text-[10px] font-black">
          {prefix}
        </span>
        <span className="text-xs font-bold truncate">{item.title}</span>
        {dday && (
          <span className="shrink-0 text-[10px] font-black text-amber-300">{dday}</span>
        )}
      </div>
      <span className="shrink-0 text-xs font-black text-[#CCFF00]">→</span>
    </Link>
  )
}
