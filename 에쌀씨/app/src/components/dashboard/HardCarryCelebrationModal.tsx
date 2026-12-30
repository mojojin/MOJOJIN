'use client'

import React, { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

interface HardCarryCelebrationModalProps {
  userId: string
  nickname: string
  refreshKey?: number
}

/**
 * 🔥 2026년 12월 31일 매일(3km↑) 올출석 철인 러너 전용 깜짝 축하 팝업
 * - 12/01 ~ 12/31 총 31일 모두 3km 이상 인증 완료 시 자동으로 1회 노출됩니다.
 * - 12/31 마지막 인증을 완료하는 순간 즉시 축하 팝업이 뜹니다.
 */
export default function HardCarryCelebrationModal({
  userId,
  nickname,
  refreshKey = 0,
}: HardCarryCelebrationModalProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [totalDecKm, setTotalDecKm] = useState<number>(0)

  useEffect(() => {
    let alive = true
    const checkPerfect31 = async () => {
      try {
        const storageKey = `src_hardcarry_2026_12_seen_${userId}`
        if (typeof window !== 'undefined' && localStorage.getItem(storageKey)) {
          return
        }

        const supabase = createClient() as any
        const { data, error } = await supabase
          .from('running_records')
          .select('run_date, distance_km')
          .eq('user_id', userId)
          .gte('run_date', '2026-12-01')
          .lte('run_date', '2026-12-31')
          .gte('distance_km', 3.0)

        if (error || !Array.isArray(data)) return

        const uniqueDays = new Set<string>()
        let sumKm = 0
        data.forEach((r: any) => {
          if (r.run_date) uniqueDays.add(r.run_date)
          sumKm += Number(r.distance_km || 0)
        })

        if (uniqueDays.size >= 31 && alive) {
          setTotalDecKm(sumKm)
          setIsOpen(true)
        }
      } catch {
        // 무시
      }
    }

    checkPerfect31()
    return () => {
      alive = false
    }
  }, [userId, refreshKey])

  if (!isOpen) return null

  const pureName = nickname.split('/')[0].trim() || nickname

  const handleClose = () => {
    try {
      localStorage.setItem(`src_hardcarry_2026_12_seen_${userId}`, '1')
    } catch {
      // ignore
    }
    setIsOpen(false)
  }

  return (
    <div
      onClick={handleClose}
      className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-md flex items-center justify-center px-5 pt-[calc(env(safe-area-inset-top)+24px)] pb-10 animate-in fade-in duration-300"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-gradient-to-b from-gray-950 via-gray-900 to-black text-white p-6 border border-[#CCFF00]/40 shadow-2xl space-y-5 relative overflow-hidden animate-in zoom-in-95 duration-300"
      >
        {/* 상단 네온 골드 라인 */}
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#CCFF00] via-amber-300 to-[#CCFF00]" />

        {/* 헤더 배지 & 닫기 */}
        <div className="flex items-center justify-between pt-1">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#CCFF00]/15 border border-[#CCFF00]/40 text-[#CCFF00] text-[10px] font-black tracking-wider">
            <span>🔥</span> 2026.12 PERFECT 31 DAYS
          </span>
          <button
            type="button"
            onClick={handleClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-sm font-bold text-white active:scale-95 transition"
            aria-label="닫기"
          >
            ✕
          </button>
        </div>

        {/* 메인 트로피 & 타이틀 */}
        <div className="text-center space-y-2.5">
          <div className="text-5xl animate-bounce">🏆</div>
          <h2 className="text-xl font-black leading-snug tracking-tight break-keep">
            31일, 하루도 빠짐없이
            <br />
            <span className="text-[#CCFF00]">달려주셔서 정말 감사합니다!</span>
          </h2>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-white/10 text-xs font-extrabold text-gray-100">
            <span>🏃‍♂️ {pureName} 러너님</span>
            <span className="text-white/30">|</span>
            <span className="text-[#CCFF00]">12월 총 {totalDecKm.toFixed(1)}km</span>
          </div>
        </div>

        {/* 감동 축하 메시지 */}
        <div className="rounded-2xl bg-white/5 border border-white/10 p-4 space-y-2.5 text-xs text-gray-200 leading-relaxed break-keep">
          <p>
            <strong className="text-white">{pureName}님</strong>, 추운 12월 한 달 내내
            어떤 핑계도 이겨내고 매일 신발끈을 묶어주셔서 진심으로 감사드립니다.
          </p>
          <p className="text-gray-300">
            누군가에게는 그저 추운 겨울이었겠지만, {pureName}님께는 31번의 완주와
            뜨거운 땀으로 채운 가장 빛나는 12월이었을 거예요. 한 달 내내 멈추지 않고
            SRC와 함께 달려주신 꾸준함에 깊은 존경과 박수를 보냅니다! 👏
          </p>
        </div>

        {/* 스페셜 보너스 안내 */}
        <div className="rounded-2xl bg-[#CCFF00]/15 border border-[#CCFF00]/35 px-4 py-3 text-center">
          <div className="text-xs font-black text-[#CCFF00]">
            🎁 12월 올출석 하드캐리 보너스 (+10점) 달성!
          </div>
          <div className="text-[10px] text-gray-300 mt-0.5">
            2026년 정말 고생 많으셨습니다 · 수원러닝크루(SRC) 일동 💚
          </div>
        </div>

        {/* 확인 버튼 */}
        <button
          type="button"
          onClick={handleClose}
          className="w-full py-3.5 rounded-2xl bg-[#CCFF00] hover:bg-[#b8e600] text-gray-950 font-black text-sm active:scale-[0.98] transition shadow-lg"
        >
          감사합니다! 2027년도 파이팅 🏃‍♂️🔥
        </button>
      </div>
    </div>
  )
}
