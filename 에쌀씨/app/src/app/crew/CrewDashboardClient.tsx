'use client'

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { getTenureInfo } from '@/utils/tenure'
import { calculateSurvival, isRunningExempt, fetchAllRunningRecords } from '@/utils/survival'
import { getKstDate, formatKstYMD, getKstMonthStr } from '@/utils/date'
import type { Database } from '@/lib/types/database.types'
import FrogIcon from '@/components/dashboard/FrogIcon'
import { generateSurvivalPokeMessage, copyToClipboard } from '@/utils/poke'

type Profile = Database['public']['Tables']['profiles']['Row']
type RunningRecord = Database['public']['Tables']['running_records']['Row']

interface CrewMemberData {
  profile: Profile
  survivalProgress: number
  isSurvived: boolean
  statusText: string
  totalDistance: number
  allTimeDistance: number
}

interface CrewDashboardClientProps {
  userId: string
  userRole: Profile['role']
}

export default function CrewDashboardClient({ userId, userRole }: CrewDashboardClientProps) {
  const router = useRouter()
  const supabase = createClient()
  const [crewData, setCrewData] = useState<CrewMemberData[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isLevelGuideOpen, setIsLevelGuideOpen] = useState(false)

  // 검색 및 필터 상태
  const [searchTerm, setSearchTerm] = useState('')
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'ADMIN' | 'PACER' | 'REGULAR'>('ALL')
  const [currentPage, setCurrentPage] = useState(1)

  // 이번 달 1일 ~ 말일 (한국 시간 기준)
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const today = getKstDate()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })

  // 검색/필터/월 변경시 페이지 리셋
  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, roleFilter, selectedDate])

  const filteredCrew = useMemo(() => {
    return crewData.filter(item => {
      const matchesSearch = item.profile.nickname.toLowerCase().includes(searchTerm.toLowerCase())
      let matchesRole = true
      if (roleFilter === 'ADMIN') {
        matchesRole = item.profile.role === 'ADMIN' || item.profile.role === 'OWNER' || item.profile.role === 'STAFF'
      } else if (roleFilter === 'PACER') {
        matchesRole = item.profile.role === 'PACER' || item.profile.role === 'PACER_LEADER'
      } else if (roleFilter === 'REGULAR') {
        matchesRole = item.profile.role === 'REGULAR'
      }
      return matchesSearch && matchesRole
    })
  }, [crewData, searchTerm, roleFilter])

  const ITEMS_PER_PAGE = 50
  const totalPages = Math.ceil(filteredCrew.length / ITEMS_PER_PAGE)
  const paginatedCrew = filteredCrew.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE)

  const isCurrentMonth = 
    selectedDate.getFullYear() === getKstDate().getFullYear() && 
    selectedDate.getMonth() === getKstDate().getMonth()

  const fetchCrewData = async (targetDate: Date) => {
    setIsLoading(true)
    try {
      // 1. 모든 활성 정회원 이상 조회
      const { data: profilesData, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .in('role', ['REGULAR', 'PACER', 'ADMIN', 'OWNER', 'STAFF', 'PACER_LEADER'])
        .eq('is_active', true)
        .order('role', { ascending: false }) // 정렬 순서는 그대로 유지
        .order('nickname')

      if (profileError) throw profileError
      const profiles = profilesData as Profile[] | null
      if (!profiles) return

      // 2. 해당 월의 러닝 기록 모두 조회
      const startOfMonth = new Date(targetDate.getFullYear(), targetDate.getMonth(), 1)
      const endOfMonth = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0)

      const formatDate = formatKstYMD

      const records = await fetchAllRunningRecords(
        supabase,
        '*',
        formatDate(startOfMonth),
        formatDate(endOfMonth)
      )

      // 3. 해당 월의 누적 거리 계산 (실시간 집계)
      const distanceMap = new Map<string, number>()
      if (records) {
        for (const r of records) {
          const current = distanceMap.get(r.user_id) || 0
          distanceMap.set(r.user_id, current + (Number(r.distance_km) || 0))
        }
      }

      // 3-1. 전체 기간 누적 거리 계산 (개구리 등급용 - 실시간 집계)
      const allRecordsData = await fetchAllRunningRecords(
        supabase,
        'user_id, distance_km'
      )
      const allTimeDistanceMap = new Map<string, number>()
      if (allRecordsData) {
        for (const r of allRecordsData) {
          const current = allTimeDistanceMap.get(r.user_id) || 0
          allTimeDistanceMap.set(r.user_id, current + (Number(r.distance_km) || 0))
        }
      }

      const recordsByUser = new Map<string, RunningRecord[]>()
      if (records) {
        for (const r of records) {
          if (!recordsByUser.has(r.user_id)) {
            recordsByUser.set(r.user_id, [])
          }
          recordsByUser.get(r.user_id)!.push(r)
        }
      }

      // 4. 데이터 조립
      const processedData: CrewMemberData[] = profiles.map(profile => {
        const userRecords = recordsByUser.get(profile.id) || []
        const totalDistance = distanceMap.get(profile.id) || 0
        const allTimeDistance = allTimeDistanceMap.get(profile.id) || 0
        const survival = calculateSurvival(userRecords, isRunningExempt(profile, selectedDate))

        return {
          profile,
          survivalProgress: survival.progressPercent,
          isSurvived: survival.isSurvived,
          statusText: survival.statusText,
          totalDistance,
          allTimeDistance
        }
      })

      // 누적 거리순 정렬 (혹은 롤/이름순 유지). 일단 누적거리 순으로 정렬해보자
      processedData.sort((a, b) => b.totalDistance - a.totalDistance)

      setCrewData(processedData)
    } catch (err) {
      // silently handled
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchCrewData(selectedDate)
  }, [selectedDate])

  const handlePrevMonth = useCallback(() => {
    setSelectedDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))
  }, [])
  const handleNextMonth = useCallback(() => {
    setSelectedDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))
  }, [])

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'OWNER': return <span className="text-red-650 font-bold bg-red-50 border border-red-200 px-1.5 py-0.5 rounded-2xl text-[10px]">크루장</span>
      case 'STAFF': return <span className="text-purple-600 font-bold bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded-2xl text-[10px]">스태프</span>
      case 'PACER_LEADER': return <span className="text-teal-600 font-bold bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded-2xl text-[10px]">페이서팀장</span>
      case 'PACER': return <span className="text-emerald-600 font-bold bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-2xl text-[10px]">페이서</span>
      case 'REGULAR': return <span className="text-blue-600 font-bold bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded-2xl text-[10px]">크루원</span>
      case 'ADMIN': return <span className="text-purple-600 font-bold bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded-2xl text-[10px]">스태프</span>
      default: return null
    }
  }

  return (
    <div className="min-h-screen bg-white px-4 py-8 text-gray-900 pb-24">
      <div className="mx-auto max-w-lg space-y-6">
        
        {/* 헤더 */}
        <div className="flex items-center justify-between border-b border-gray-100 pb-4">
          <div className="flex items-center gap-3">
            <Link href="/dashboard" className="p-2 rounded-2xl bg-gray-50 text-gray-500 border border-gray-200 hover:text-gray-900 hover:bg-gray-100 transition-all active:scale-95 group">
              <svg className="w-5 h-5 transition-transform group-active:-translate-x-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
              </svg>
            </Link>
            <div>
              <h1 className="text-xl font-bold text-gray-900 tracking-tight">크루 현황판</h1>
              <p className="text-xs text-gray-500 mt-0.5">다른 러너들의 열정을 확인해보세요!</p>
            </div>
          </div>
        </div>

        {/* 월 선택 */}
        <div className="flex items-center justify-between px-2">
          <button 
            onClick={handlePrevMonth}
            className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-full transition-colors active:scale-95"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          
          <h2 className="text-lg font-bold text-gray-900">
            {selectedDate.getFullYear()}년 {selectedDate.getMonth() + 1}월
          </h2>

          <button 
            onClick={handleNextMonth}
            disabled={isCurrentMonth}
            className={`p-2 rounded-full transition-colors active:scale-95 ${
              isCurrentMonth 
                ? 'text-gray-200 cursor-not-allowed' 
                : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'
            }`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        {/* 검색 및 역할 필터 */}
        <div className="space-y-3 bg-gray-50 border border-gray-150 p-4 rounded-2xl">
          {/* 검색창 */}
          <div className="relative">
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="닉네임으로 검색..."
              className="w-full bg-white border border-gray-200 rounded-xl pl-9 pr-4 py-2 text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:border-gray-400 transition-colors"
            />
            <svg className="absolute left-3 top-3 h-3.5 w-3.5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            {searchTerm && (
              <button 
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-650 text-[10px] font-bold"
              >
                초기화
              </button>
            )}
          </div>

          {/* 역할 필터 탭 */}
          <div className="flex gap-1 bg-white p-1 rounded-xl border border-gray-150 overflow-x-auto whitespace-nowrap scrollbar-hide">
            {(['ALL', 'ADMIN', 'PACER', 'REGULAR'] as const).map(f => {
              const label = f === 'ALL' ? '전체' : f === 'ADMIN' ? '크루장/스태프' : f === 'PACER' ? '페이서팀장/페이서' : '크루원'
              return (
                <button
                  key={f}
                  onClick={() => setRoleFilter(f)}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-[10px] font-bold transition-all ${
                    roleFilter === f
                      ? 'bg-gray-900 text-white shadow-sm'
                      : 'text-gray-500 hover:text-gray-900'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>
        {/* 크루 리스트 */}
        {isLoading ? (
          <div className="flex justify-center py-20">
            <svg className="animate-spin h-8 w-8 text-[#CCFF00]" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
            </svg>
          </div>
        ) : (
          <div className="space-y-4">
            {/* [상시 고정] 로그인한 본인의 현황 카드 (상대적 박탈감 방지 및 편의성 극대화) */}
            {(() => {
              const myData = crewData.find(d => d.profile.id === userId)
              if (!myData) return null
              
              const isExempt = myData.profile.is_exempted
              const isSurvived = myData.isSurvived || isExempt
              const survivalBadge = isExempt ? (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-600 border border-blue-200">인증면제</span>
              ) : isSurvived ? (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-[#CCFF00] text-gray-900 border border-[#b8e600]">생존완료</span>
              ) : (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-red-50 text-red-600 border border-red-200">생존도전</span>
              )

              return (
                <div className="space-y-1.5">
                  <h3 className="text-[10px] font-bold text-gray-500 uppercase tracking-wider px-1">나의 크루 현황 🏃</h3>
                  <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border bg-gray-955 text-white shadow-md border-gray-800">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[10px] font-black bg-[#CCFF00] text-gray-900 px-1.5 py-0.5 rounded shrink-0">MY</span>
                      <button
                        onClick={() => setIsLevelGuideOpen(true)}
                        className="transition-transform active:scale-90 flex items-center shrink-0 hover:brightness-110"
                        title="등급표 보기"
                      >
                        <FrogIcon km={myData.allTimeDistance} size="sm" />
                      </button>
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-black truncate text-white">{myData.profile.nickname}</span>
                          {getRoleBadge(myData.profile.role)}
                        </div>
                        {(() => {
                          const tenure = getTenureInfo(myData.profile.joined_ym)
                          if (!tenure && !myData.profile.status_text) return null
                          return (
                            <div className="flex items-center gap-1.5 mt-1 min-w-0">
                              {tenure && (
                                <span className={`rounded border px-1.5 py-[1px] text-[9px] font-bold shrink-0 ${tenure.darkBadgeClass}`}>
                                  {tenure.shortLabel}
                                </span>
                              )}
                              {myData.profile.status_text && (
                                <p className="text-[9px] font-medium truncate text-gray-400">
                                  💬 {myData.profile.status_text}
                                </p>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      {survivalBadge}
                      <div className="text-right">
                        <span className="text-xs font-extrabold text-[#CCFF00]">
                          {parseFloat(String(myData.totalDistance)).toFixed(2)}
                        </span>
                        <span className="text-[9px] text-gray-450 font-bold ml-0.5">km</span>
                      </div>
                    </div>
                  </div>
                  <hr className="border-gray-100 my-2" />
                </div>
              )
            })()}

            {/* 전체 명단 목록 헤더 */}
            <h3 className="text-[10px] font-bold text-gray-500 uppercase tracking-wider px-1">전체 크루 명부 ({filteredCrew.length}명)</h3>

            {/* 크루원 리스트 */}
            <div className="space-y-2">
              {paginatedCrew.map((data, index) => {
                const isMe = data.profile.id === userId
                const globalIndex = (currentPage - 1) * ITEMS_PER_PAGE + index + 1
                const isExempt = data.profile.is_exempted
                const isSurvived = data.isSurvived || isExempt
                
                const survivalBadge = isExempt ? (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-600 border border-blue-200">인증면제</span>
                ) : isSurvived ? (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-[#CCFF00] text-gray-900 border border-[#b8e600]">생존완료</span>
                ) : (
                  <button
                    onClick={async (e) => {
                      e.stopPropagation()
                      const monthStr = getKstMonthStr()
                      const msg = generateSurvivalPokeMessage({
                        nickname: data.profile.nickname,
                        monthStr,
                        requiredRegular: 1,
                        requiredTotal: 1
                      })
                      const success = await copyToClipboard(msg)
                      if (success) {
                        alert(`[${data.profile.nickname}]님 생존 독려 콕 찌르기 메시지가 복사되었습니다! 📋\n\n카톡 단톡방이나 1:1 메시지로 전송해 보세요:\n\n${msg}`)
                      } else {
                        alert(`[콕 찌르기 메시지]\n\n${msg}`)
                      }
                    }}
                    className="text-[9px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-all active:scale-95 shadow-sm flex items-center gap-0.5"
                    title="생존 독려 콕 찌르기"
                  >
                    <span>👉</span> 콕 찌르기
                  </button>
                )

                return (
                  <div 
                    key={data.profile.id}
                    className={`
                      flex items-center justify-between gap-3 p-3.5 rounded-2xl border transition-all active:scale-[0.99]
                      ${isMe 
                        ? 'bg-[#CCFF00]/10 border-[#CCFF00]' 
                        : 'bg-white border-gray-200 hover:bg-gray-50'
                      }
                    `}
                  >
                    {/* | 왼쪽 정보 */}
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-bold text-gray-400 w-5 shrink-0 text-center">{globalIndex}</span>
                      <button
                        onClick={() => setIsLevelGuideOpen(true)}
                        className="transition-transform active:scale-90 flex items-center shrink-0 hover:brightness-110"
                        title="등급표 보기"
                      >
                        <FrogIcon km={data.allTimeDistance} size="sm" />
                      </button>
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-bold truncate text-gray-900">{data.profile.nickname}</span>
                          {getRoleBadge(data.profile.role)}
                          {isMe && <span className="bg-gray-200 text-gray-800 text-[8px] font-black px-1 py-0.2 rounded-full shrink-0">ME</span>}
                        </div>
                        {(() => {
                          const tenure = getTenureInfo(data.profile.joined_ym)
                          if (!tenure && !data.profile.status_text) return null
                          return (
                            <div className="flex items-center gap-1.5 mt-1 min-w-0">
                              {tenure && (
                                <span className={`rounded border px-1.5 py-[1px] text-[9px] font-bold shrink-0 ${tenure.badgeClass}`}>
                                  {tenure.shortLabel}
                                </span>
                              )}
                              {data.profile.status_text && (
                                <p className="text-[9px] font-medium truncate text-amber-600">
                                  💬 {data.profile.status_text}
                                </p>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                    </div>

                    {/* 오른쪽 정보 */}
                    <div className="flex items-center gap-2.5 shrink-0">
                      {survivalBadge}
                      <div className="text-right">
                        <span className="text-xs font-extrabold text-gray-900">
                          {parseFloat(String(data.totalDistance)).toFixed(2)}
                        </span>
                        <span className="text-[9px] text-gray-450 font-bold ml-0.5">km</span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* 페이지네이션 */}
            {totalPages > 1 && (
              <div className="flex justify-between items-center pt-2">
                <button
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-500 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                >
                  이전
                </button>
                <span className="text-xs text-gray-500 font-bold">
                  {currentPage} / {totalPages} 페이지 (총 {filteredCrew.length}명)
                </span>
                <button
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-500 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                >
                  다음
                </button>
              </div>
            )}
          </div>
        )}
        {/* 개구리 등급 가이드 모달 */}
        {(() => {
          const myTotalDistance = crewData.find(d => d.profile.id === userId)?.allTimeDistance || 0
          return isLevelGuideOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" onClick={() => setIsLevelGuideOpen(false)}>
              <div 
                className="w-full max-w-sm rounded-2xl bg-white border border-gray-200 p-6 space-y-4 shadow-xl relative overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                      개구리 등급 가이드
                    </h3>
                    <p className="text-xs text-gray-500 mt-1">누적 달리기 거리에 따라 개구리 색상이 변화합니다!</p>
                  </div>
                  <button 
                    onClick={() => setIsLevelGuideOpen(false)}
                    className="text-gray-400 hover:text-gray-900 hover:bg-gray-100 p-1.5 rounded-full transition-colors"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                {/* List */}
                <div className="space-y-2 max-h-[350px] overflow-y-auto pr-1">
                  {[
                    { label: '동메달 개구리 🥉', range: '0 ~ 300km', km: 150 },
                    { label: '은메달 개구리 🥈', range: '300 ~ 600km', km: 450 },
                    { label: '금메달 개구리 🥇', range: '600 ~ 1,000km', km: 800 },
                    { label: '동트로피 개구리 🥉🏆', range: '1,000 ~ 1,600km', km: 1300 },
                    { label: '은트로피 개구리 🥈🏆', range: '1,600 ~ 2,300km', km: 1950 },
                    { label: '금트로피 개구리 🥇🏆', range: '2,300 ~ 3,000km', km: 2650 },
                    { label: '동비행기 개구리 🛩️', range: '3,000 ~ 4,000km', km: 3500 },
                    { label: '은비행기 개구리 ✈️', range: '4,000 ~ 5,500km', km: 4750 },
                    { label: '금비행기 개구리 🚀', range: '5,500km 이상', km: 6000 },
                  ].map((item, idx) => {
                    const isCurrent = idx === 0 ? myTotalDistance < 300 :
                                      idx === 1 ? myTotalDistance >= 300 && myTotalDistance < 600 :
                                      idx === 2 ? myTotalDistance >= 600 && myTotalDistance < 1000 :
                                      idx === 3 ? myTotalDistance >= 1000 && myTotalDistance < 1600 :
                                      idx === 4 ? myTotalDistance >= 1600 && myTotalDistance < 2300 :
                                      idx === 5 ? myTotalDistance >= 2300 && myTotalDistance < 3000 :
                                      idx === 6 ? myTotalDistance >= 3000 && myTotalDistance < 4000 :
                                      idx === 7 ? myTotalDistance >= 4000 && myTotalDistance < 5500 :
                                      myTotalDistance >= 5500;
                    
                    return (
                      <div 
                        key={item.label}
                        className={`flex items-center justify-between p-3 rounded-2xl border transition-all ${
                          isCurrent 
                            ? 'bg-[#CCFF00]/10 border-[#CCFF00]' 
                            : 'bg-gray-50 border-gray-200'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <FrogIcon km={item.km} size="sm" />
                          <div>
                            <p className={`text-xs font-bold ${isCurrent ? 'text-gray-900' : 'text-gray-700'}`}>
                              {item.label}
                            </p>
                            <p className="text-[10px] text-gray-500 font-mono mt-0.5">{item.range}</p>
                          </div>
                        </div>
                        {isCurrent && (
                          <span className="text-[9px] bg-[#CCFF00] border border-[#b8e600] text-gray-900 font-extrabold px-1.5 py-0.5 rounded-2xl">
                            나의 등급
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* Bottom info */}
                <div className="pt-2 text-center">
                  <button 
                    onClick={() => setIsLevelGuideOpen(false)}
                    className="w-full py-2.5 rounded-2xl bg-gray-100 hover:bg-gray-200 text-gray-900 text-xs font-bold transition-all border border-gray-200"
                  >
                    닫기
                  </button>
                </div>
              </div>
            </div>
          )
        })()}
      </div>
    </div>
  )
}
