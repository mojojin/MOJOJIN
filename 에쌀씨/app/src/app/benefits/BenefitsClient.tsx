'use client'

import React, { useState, useEffect, useMemo } from 'react'
import { createClient } from '@/lib/supabase/client'
import { getTenureInfo } from '@/utils/tenure'

export type BenefitType = 'PARTNER' | 'GROUP_BUY' | 'AFFILIATE'
export type BenefitStatus = 'ACTIVE' | 'UPCOMING' | 'CLOSED'

export interface BenefitItem {
  id: string
  type: BenefitType
  category: string
  title: string
  badge_text: string | null
  description: string | null
  image_url: string | null
  link_url: string | null
  map_url: string | null
  address: string | null
  promo_code: string | null
  original_price: number | null
  sale_price: number | null
  starts_at: string | null
  ends_at: string | null
  status: BenefitStatus
  is_active: boolean
  show_on_home: boolean
  sort_order: number
  click_count: number
  created_at: string
}

interface BenefitsClientProps {
  initialItems: BenefitItem[]
  userProfile: {
    nickname: string
    role: string
    joinedYm: string | null
  }
}

const TABS: { id: BenefitType; label: string; icon: string }[] = [
  { id: 'PARTNER', label: '제휴업체', icon: '🤝' },
  { id: 'GROUP_BUY', label: '공동구매', icon: '🛒' },
  { id: 'AFFILIATE', label: '제휴링크', icon: '🔗' },
]

const PARTNER_CATEGORIES = ['전체', '운동·피트니스', '식당·카페', '병원·재활', '뷰티·헤어', '기타']

function getDdayLabel(endsAt: string | null): string | null {
  if (!endsAt) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const end = new Date(`${endsAt}T00:00:00`)
  const diff = Math.ceil((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
  if (diff < 0) return '마감'
  if (diff === 0) return '오늘 마감!'
  return `D-${diff}`
}

function getDiscountPercent(original: number | null, sale: number | null): number | null {
  if (!original || !sale || original <= 0 || sale >= original) return null
  return Math.round(((original - sale) / original) * 100)
}

function getRoleBadgeText(role: string): string {
  switch (role) {
    case 'OWNER':
      return '크루장 👑'
    case 'STAFF':
    case 'ADMIN':
      return '운영진 스태프 💜'
    case 'PACER_LEADER':
      return '페이서팀장 💎'
    case 'PACER':
      return '공식 페이서 🎈'
    default:
      return 'SRC 정회원 🏃‍♂️'
  }
}

export default function BenefitsClient({ initialItems, userProfile }: BenefitsClientProps) {
  const supabase = createClient() as any
  const [activeTab, setActiveTab] = useState<BenefitType>('PARTNER')
  const [selectedCategory, setSelectedCategory] = useState<string>('전체')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [isPassOpen, setIsPassOpen] = useState<boolean>(false)
  const [nowClock, setNowClock] = useState<string>('')

  // 실시간 시계 (정회원 인증패스 위변조/캡처 방지용)
  useEffect(() => {
    if (!isPassOpen) return
    const updateClock = () => {
      const d = new Date()
      const yyyy = d.getFullYear()
      const mm = String(d.getMonth() + 1).padStart(2, '0')
      const dd = String(d.getDate()).padStart(2, '0')
      const hh = String(d.getHours()).padStart(2, '0')
      const mi = String(d.getMinutes()).padStart(2, '0')
      const ss = String(d.getSeconds()).padStart(2, '0')
      setNowClock(`${yyyy}.${mm}.${dd} ${hh}:${mi}:${ss}`)
    }
    updateClock()
    const timer = setInterval(updateClock, 1000)
    return () => clearInterval(timer)
  }, [isPassOpen])

  const counts = useMemo(() => {
    return {
      PARTNER: initialItems.filter((i) => i.type === 'PARTNER').length,
      GROUP_BUY: initialItems.filter((i) => i.type === 'GROUP_BUY' && i.status !== 'CLOSED').length,
      AFFILIATE: initialItems.filter((i) => i.type === 'AFFILIATE').length,
    }
  }, [initialItems])

  const filteredItems = useMemo(() => {
    return initialItems
      .filter((i) => i.type === activeTab)
      .filter((i) => {
        if (activeTab !== 'PARTNER' || selectedCategory === '전체') return true
        return i.category === selectedCategory
      })
  }, [initialItems, activeTab, selectedCategory])

  const trackClick = async (id: string) => {
    try {
      await supabase.rpc('increment_benefit_click', { p_id: id })
    } catch {
      // 클릭 추적 실패가 사용자 이동을 방해하지 않도록 무시
    }
  }

  const handleCopyCode = async (id: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      setCopiedId(id)
      trackClick(id)
      setTimeout(() => setCopiedId(null), 1800)
    } catch {
      alert(`할인코드: ${code}`)
    }
  }

  const tenure = getTenureInfo(userProfile.joinedYm)

  return (
    <div className="min-h-screen bg-gray-50/50 pb-28 font-sans">
      {/* 상단 고정 헤더 */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-gray-100 safe-area-top">
        <div className="max-w-lg mx-auto px-4 pt-4 pb-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-extrabold text-gray-950 tracking-tight">
                SRC 크루 혜택
              </h1>
              <p className="text-[11px] text-gray-500">
                제휴업체 할인 · 크루 공동구매 · 추천 제휴링크
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsPassOpen(true)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-950 text-[#CCFF00] text-xs font-extrabold shadow-sm hover:bg-gray-800 active:scale-95 transition"
            >
              <span>🪪</span>
              <span>정회원 패스</span>
            </button>
          </div>

          {/* 3개 세그먼트 탭 */}
          <div className="grid grid-cols-3 gap-1.5 bg-gray-100 p-1 rounded-2xl">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id
              const badgeCount = counts[tab.id]
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id)
                    setSelectedCategory('전체')
                  }}
                  className={`flex items-center justify-center gap-1 py-2 rounded-xl text-xs font-extrabold transition-all ${
                    isActive
                      ? 'bg-white text-gray-950 shadow-xs'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <span>{tab.icon}</span>
                  <span>{tab.label}</span>
                  {badgeCount > 0 && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full leading-none ${
                        isActive
                          ? 'bg-[#CCFF00] text-gray-950'
                          : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* 본문 영역 */}
      <div className="max-w-lg mx-auto px-4 pt-4 space-y-4">
        {/* 제휴업체 탭일 때 카테고리 필터 + 패스 안내 배너 */}
        {activeTab === 'PARTNER' && (
          <>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
              {PARTNER_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                    selectedCategory === cat
                      ? 'bg-gray-950 text-white border-gray-950'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setIsPassOpen(true)}
              className="w-full text-left rounded-2xl bg-gradient-to-r from-gray-950 to-gray-800 p-4 text-white flex items-center justify-between gap-3 shadow-sm active:scale-[0.99] transition"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[10px] font-black text-[#CCFF00] tracking-wider">
                  <span>OFFICIAL MEMBER PASS</span>
                </div>
                <p className="text-sm font-extrabold truncate">
                  제휴 매장 방문 시 정회원 패스를 보여주세요
                </p>
                <p className="text-[11px] text-gray-300">
                  실시간 시계 인증으로 바로 할인 혜택을 받으실 수 있어요
                </p>
              </div>
              <span className="shrink-0 w-9 h-9 rounded-xl bg-[#CCFF00] text-gray-950 flex items-center justify-center font-black text-base">
                →
              </span>
            </button>
          </>
        )}

        {/* 리스트 영역 */}
        {filteredItems.length === 0 ? (
          <div className="rounded-3xl bg-white border border-gray-200/80 p-10 text-center space-y-3 shadow-2xs">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gray-100 flex items-center justify-center text-2xl">
              {activeTab === 'PARTNER' ? '🤝' : activeTab === 'GROUP_BUY' ? '🛒' : '🔗'}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-extrabold text-gray-900">
                {activeTab === 'PARTNER'
                  ? '제휴업체를 준비 중입니다!'
                  : activeTab === 'GROUP_BUY'
                    ? '현재 진행 중인 공동구매가 없습니다'
                    : '추천 제휴링크를 준비 중입니다!'}
              </p>
              <p className="text-xs text-gray-500 leading-relaxed break-keep">
                {activeTab === 'PARTNER'
                  ? '수원러닝크루 정회원 전용 제휴 할인 매장이 곧 등록될 예정입니다.'
                  : activeTab === 'GROUP_BUY'
                    ? '새로운 SRC 크루 특가 공구가 열리면 홈 배너와 여기에서 바로 알려드릴게요.'
                    : '운영진이 직접 검증한 러닝 기어·보급 추천 링크가 곧 업데이트됩니다.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredItems.map((item) => {
              const dday = getDdayLabel(item.ends_at)
              const discountPct = getDiscountPercent(item.original_price, item.sale_price)
              const isClosed = item.status === 'CLOSED' || dday === '마감'

              return (
                <div
                  key={item.id}
                  className={`rounded-3xl bg-white border border-gray-200/80 overflow-hidden shadow-2xs transition ${
                    isClosed ? 'opacity-65' : ''
                  }`}
                >
                  {item.image_url && (
                    <div className="relative h-44 w-full bg-gray-100 overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.image_url}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                      {item.type === 'GROUP_BUY' && (
                        <div className="absolute top-3 left-3 flex items-center gap-1.5">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-black shadow-sm ${
                              isClosed
                                ? 'bg-gray-800 text-white'
                                : item.status === 'UPCOMING'
                                  ? 'bg-amber-400 text-gray-950'
                                  : 'bg-[#CCFF00] text-gray-950'
                            }`}
                          >
                            {isClosed
                              ? '마감'
                              : item.status === 'UPCOMING'
                                ? '⏰ 오픈 예정'
                                : dday
                                  ? `🔥 진행중 · ${dday}`
                                  : '🔥 진행중'}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="p-4 space-y-3">
                    {/* 상단 태그 & 배지 */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-gray-100 text-gray-600">
                            {item.category}
                          </span>
                          {item.badge_text && (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700">
                              {item.badge_text}
                            </span>
                          )}
                          {!item.image_url && item.type === 'GROUP_BUY' && (
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                                isClosed
                                  ? 'bg-gray-200 text-gray-600'
                                  : item.status === 'UPCOMING'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-[#CCFF00] text-gray-950'
                              }`}
                            >
                              {isClosed
                                ? '마감'
                                : item.status === 'UPCOMING'
                                  ? '오픈 예정'
                                  : dday || '진행중'}
                            </span>
                          )}
                        </div>
                        <h2 className="text-base font-extrabold text-gray-950 leading-snug break-keep">
                          {item.title}
                        </h2>
                      </div>
                    </div>

                    {/* 공구 가격 표시 */}
                    {item.type === 'GROUP_BUY' && (item.sale_price || item.original_price) && (
                      <div className="flex items-baseline gap-2 bg-gray-50 rounded-2xl px-3.5 py-2.5 border border-gray-100">
                        {discountPct && (
                          <span className="text-base font-black text-red-600">{discountPct}%</span>
                        )}
                        {item.sale_price && (
                          <span className="text-lg font-black text-gray-950">
                            {item.sale_price.toLocaleString()}원
                          </span>
                        )}
                        {item.original_price && (
                          <span className="text-xs text-gray-400 line-through">
                            {item.original_price.toLocaleString()}원
                          </span>
                        )}
                      </div>
                    )}

                    {/* 설명 */}
                    {item.description && (
                      <p className="text-xs text-gray-600 leading-relaxed whitespace-pre-line break-keep">
                        {item.description}
                      </p>
                    )}

                    {/* 주소 */}
                    {item.address && (
                      <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                        <span>📍</span>
                        <span className="truncate">{item.address}</span>
                      </div>
                    )}

                    {/* 할인코드 복사 박스 */}
                    {item.promo_code && (
                      <div className="flex items-center justify-between gap-2 bg-amber-50/80 border border-amber-200/80 rounded-xl px-3 py-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold text-amber-800">SRC 전용 할인코드</div>
                          <div className="text-xs font-mono font-black text-gray-950 truncate">
                            {item.promo_code}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyCode(item.id, item.promo_code!)}
                          className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-400 text-gray-950 text-[11px] font-extrabold active:scale-95 transition"
                        >
                          {copiedId === item.id ? '복사됨 ✓' : '코드 복사'}
                        </button>
                      </div>
                    )}

                    {/* 하단 액션 버튼들 */}
                    <div className="flex items-center gap-2 pt-1">
                      {item.map_url && (
                        <a
                          href={item.map_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => trackClick(item.id)}
                          className="flex-1 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-extrabold text-center active:scale-[0.98] transition"
                        >
                          🗺️ 지도 보기
                        </a>
                      )}
                      {item.link_url && (
                        <a
                          href={item.link_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => trackClick(item.id)}
                          className={`flex-[2] py-2.5 rounded-xl text-xs font-extrabold text-center active:scale-[0.98] transition ${
                            isClosed
                              ? 'bg-gray-200 text-gray-500 pointer-events-none'
                              : 'bg-[#CCFF00] hover:bg-[#b8e600] border border-[#b8e600] text-gray-950'
                          }`}
                        >
                          {isClosed
                            ? '마감된 공구입니다'
                            : item.type === 'GROUP_BUY'
                              ? '🛒 공구 신청 / 구매하기 ↗'
                              : item.type === 'PARTNER'
                                ? '🔗 업체 페이지 보기 ↗'
                                : '🔗 제휴링크 바로가기 ↗'}
                        </a>
                      )}
                      {item.type === 'PARTNER' && !item.link_url && (
                        <button
                          type="button"
                          onClick={() => {
                            trackClick(item.id)
                            setIsPassOpen(true)
                          }}
                          className="flex-1 py-2.5 rounded-xl bg-gray-950 text-[#CCFF00] text-xs font-extrabold active:scale-[0.98] transition"
                        >
                          🪪 정회원 패스 보여주기
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* 🪪 SRC 정회원 실시간 인증패스 모달 */}
      {isPassOpen && (
        <div
          onClick={() => setIsPassOpen(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center px-5 pt-[calc(env(safe-area-inset-top)+24px)] pb-10 animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-gradient-to-b from-gray-950 via-gray-900 to-black text-white p-6 border border-white/15 shadow-2xl space-y-5 relative overflow-hidden"
          >
            {/* 네온 포인트 라인 */}
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-[#CCFF00]" />

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl overflow-hidden border border-white/20 bg-black">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/src-logo.png" alt="SRC" className="w-full h-full object-cover" />
                </div>
                <div>
                  <div className="text-[10px] font-black tracking-widest text-[#CCFF00]">
                    SUWON RUNNING CREW
                  </div>
                  <div className="text-xs font-bold text-gray-300">공식 정회원 인증패스</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPassOpen(false)}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-sm font-bold text-white active:scale-95 transition"
                aria-label="닫기"
              >
                ✕
              </button>
            </div>

            <div className="rounded-2xl bg-white/5 border border-white/10 p-5 text-center space-y-2.5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#CCFF00]/15 border border-[#CCFF00]/40 text-[#CCFF00] text-[11px] font-black">
                <span className="w-2 h-2 rounded-full bg-[#CCFF00] animate-pulse" />
                <span>인증 완료 · ACTIVE MEMBER</span>
              </div>
              <div className="text-2xl font-black tracking-tight text-white">
                {userProfile.nickname}
              </div>
              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-md bg-white/10 text-gray-200 text-[11px] font-bold">
                  {getRoleBadgeText(userProfile.role)}
                </span>
                {tenure && (
                  <span className="px-2.5 py-0.5 rounded-md bg-amber-400/20 text-amber-300 text-[11px] font-bold">
                    {tenure.fullLabel}
                  </span>
                )}
              </div>
            </div>

            {/* 실시간 흐르는 시계 (스샷 악용 방지) */}
            <div className="rounded-2xl bg-[#CCFF00] text-gray-950 px-4 py-3 text-center space-y-0.5">
              <div className="text-[10px] font-extrabold uppercase tracking-wider opacity-75">
                LIVE VERIFICATION TIME
              </div>
              <div className="text-lg font-mono font-black tracking-wider">
                {nowClock || '시간 불러오는 중...'}
              </div>
            </div>

            <p className="text-[11px] text-center text-gray-400 leading-relaxed break-keep">
              제휴 매장 직원분께 위 화면을 보여주시면 SRC 제휴 혜택을 바로 받으실 수 있습니다.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
