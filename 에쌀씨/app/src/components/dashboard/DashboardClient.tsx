'use client'

import dynamic from 'next/dynamic'
import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { calculateSurvival, isDuesExemptRole, fetchAllRunningRecords } from '@/utils/survival'
import { getKstDate, getKstMonthStr, formatKstYMD } from '@/utils/date'
import SurvivalProgress from './SurvivalProgress'
const RunningAuthForm = dynamic(() => import('./RunningAuthForm'), { loading: () => <div className="animate-pulse bg-gray-100 rounded-2xl h-48" /> })
const ProfileEditForm = dynamic(() => import('./ProfileEditForm'), { loading: () => <div className="animate-pulse bg-gray-100 rounded-2xl h-48" /> })
const ExpenseClaimForm = dynamic(() => import('./ExpenseClaimForm'), { loading: () => <div className="animate-pulse bg-gray-100 rounded-2xl h-48" /> })
const GoodsRequestForm = dynamic(() => import('./GoodsRequestForm'), { loading: () => <div className="animate-pulse bg-gray-100 rounded-2xl h-48" /> })
import InstallPrompt from '@/components/pwa/InstallPrompt'
import MigrationPrompt from './MigrationPrompt'
import type { Database } from '@/lib/types/database.types'
import FrogIcon from './FrogIcon'
import RankingBoard from './RankingBoard'
import MonthlyRecordList from './MonthlyRecordList'
import QuickAccessGrid from './QuickAccessGrid'
import DuesStatusBanner from './DuesStatusBanner'
import { getTenureInfo } from '@/utils/tenure'
const NoticePopup = dynamic(() => import('@/components/common/NoticePopup'), { ssr: false })
const ChallengeTeamCard = dynamic(() => import('@/components/dashboard/ChallengeTeamCard'), { ssr: false })
const BenefitHomeBanner = dynamic(() => import('@/components/dashboard/BenefitHomeBanner'), { ssr: false })
const HardCarryCelebrationModal = dynamic(() => import('@/components/dashboard/HardCarryCelebrationModal'), { ssr: false })
const ShareCardModal = dynamic(() => import('@/components/common/ShareCardModal'), { ssr: false })

type Profile = Database['public']['Tables']['profiles']['Row']
export type RunningRecord = Database['public']['Tables']['running_records']['Row']

type DuesRow = Database['public']['Tables']['dues']['Row']

interface DashboardClientProps {
  userId: string
  initialProfile: Profile
  initialRecords: RunningRecord[]
  initialDues?: DuesRow | null
  totalDistanceKm?: number
}

// 누적거리 기반 개구리 등급 시스템
function getDistanceLevel(km: number) {
  if (km < 300) return {
    emoji: '🐸', label: '동메달 개구리', sub: `${km.toFixed(0)} / 300km`,
    color: 'text-orange-600', borderColor: 'border-orange-200',
    bg: 'bg-orange-50',
    bar: 'bg-orange-500',
    glow: '',
    glowColor: '#f97316',
    prevKm: 0, nextKm: 300, pulse: false
  }
  if (km < 600) return {
    emoji: '🐸', label: '은메달 개구리', sub: `${km.toFixed(0)} / 600km`,
    color: 'text-gray-600', borderColor: 'border-gray-200',
    bg: 'bg-gray-50',
    bar: 'bg-gray-400',
    glow: '',
    glowColor: '#9ca3af',
    prevKm: 300, nextKm: 600, pulse: false
  }
  if (km < 1000) return {
    emoji: '🐸', label: '금메달 개구리', sub: `${km.toFixed(0)} / 1,000km`,
    color: 'text-yellow-600', borderColor: 'border-yellow-200',
    bg: 'bg-yellow-50',
    bar: 'bg-yellow-400',
    glow: '',
    glowColor: '#facc15',
    prevKm: 600, nextKm: 1000, pulse: false
  }
  if (km < 1600) return {
    emoji: '🐸', label: '동트로피 개구리', sub: `${km.toFixed(0)} / 1,600km`,
    color: 'text-orange-700', borderColor: 'border-orange-300',
    bg: 'bg-orange-100',
    bar: 'bg-orange-600',
    glow: '',
    glowColor: '#c2410c',
    prevKm: 1000, nextKm: 1600, pulse: false
  }
  if (km < 2300) return {
    emoji: '🐸', label: '은트로피 개구리', sub: `${km.toFixed(0)} / 2,300km`,
    color: 'text-gray-700', borderColor: 'border-gray-300',
    bg: 'bg-gray-100',
    bar: 'bg-gray-500',
    glow: '',
    glowColor: '#6b7280',
    prevKm: 1600, nextKm: 2300, pulse: false
  }
  if (km < 3000) return {
    emoji: '🐸', label: '금트로피 개구리', sub: `${km.toFixed(0)} / 3,000km`,
    color: 'text-yellow-700', borderColor: 'border-yellow-300',
    bg: 'bg-yellow-100',
    bar: 'bg-yellow-500',
    glow: '',
    glowColor: '#eab308',
    prevKm: 2300, nextKm: 3000, pulse: false
  }
  if (km < 4000) return {
    emoji: '🐸', label: '동비행기 개구리', sub: `${km.toFixed(0)} / 4,000km`,
    color: 'text-sky-700', borderColor: 'border-sky-200',
    bg: 'bg-sky-50',
    bar: 'bg-sky-500',
    glow: '',
    glowColor: '#0ea5e9',
    prevKm: 3000, nextKm: 4000, pulse: false
  }
  if (km < 5500) return {
    emoji: '🐸', label: '은비행기 개구리', sub: `${km.toFixed(0)} / 5,500km`,
    color: 'text-indigo-700', borderColor: 'border-indigo-200',
    bg: 'bg-indigo-50',
    bar: 'bg-indigo-500',
    glow: '',
    glowColor: '#4f46e5',
    prevKm: 4000, nextKm: 5500, pulse: false
  }
  return {
    emoji: '🐸', label: '금비행기 개구리 🚀', sub: `${km.toFixed(0)}km 달성!`,
    color: 'text-purple-700', borderColor: 'border-purple-200',
    bg: 'bg-purple-50',
    bar: 'bg-purple-500',
    glow: '',
    glowColor: '#9333ea',
    prevKm: 5500, nextKm: null, pulse: true
  }
}

export default function DashboardClient({
  userId,
  initialProfile,
  initialRecords,
  initialDues,
  totalDistanceKm = 0,
}: DashboardClientProps) {
  const router = useRouter()
  const supabase = createClient() as any

  // 상태 관리
  const [profile, setProfile] = useState<Profile>(initialProfile)
  const [records, setRecords] = useState<RunningRecord[]>(initialRecords)
  const [dues, setDues] = useState<DuesRow | null>(initialDues || null)
  const [isDuesActionLoading, setIsDuesActionLoading] = useState(false)
  const [totalDistance, setTotalDistance] = useState<number>(totalDistanceKm)
  const [challengeRefreshKey, setChallengeRefreshKey] = useState<number>(0)

  // 랭킹 및 경쟁 데이터 상태
  const [weeklyRanking, setWeeklyRanking] = useState<{ userId: string; nickname: string; distance: number; rank: number }[]>([])
  const [monthlyRanking, setMonthlyRanking] = useState<{ userId: string; nickname: string; distance: number; rank: number }[]>([])
  const [encouragedRunner, setEncouragedRunner] = useState<{ nickname: string; distance: number; title: string } | null>(null)
  const [rankTab, setRankTab] = useState<'WEEKLY' | 'MONTHLY'>('WEEKLY')
  
  // 모달 제어
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false)
  const [isProfileEditOpen, setIsProfileEditOpen] = useState<boolean>(false)

  // 🚀 백그라운드 자동 마이그레이션 (누적 기록 & 마라톤 데이터 클레임)
  useEffect(() => {
    let isMounted = true;
    const claimLegacy = async () => {
      try {
        const res = await fetch('/api/legacy/claim-accumulated', { method: 'POST' })
        const data = await res.json()
        
        const marathonRes = await fetch('/api/legacy/claim-marathons', { method: 'POST' })
        const marathonData = await marathonRes.json()

        if (isMounted && (data.processed || marathonData.processed)) {
          router.refresh()
        }
      } catch (e) {
      }
    }
    claimLegacy()
    return () => { isMounted = false; }
  }, [router])
  const [isExpenseFormOpen, setIsExpenseFormOpen] = useState<boolean>(false)
  const [isLevelGuideOpen, setIsLevelGuideOpen] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [showAllRecords, setShowAllRecords] = useState(false)
  const [editingRecord, setEditingRecord] = useState<RunningRecord | null>(null)

  // 월별 조회용 기준 날짜 (현재 화면에서 보고 있는 달의 1일)
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const today = getKstDate()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })

  // 선택된 달이 이번 달인지 여부 (이번 달에만 '오늘 인증하기' 활성화)
  const today = getKstDate()
  const isCurrentMonth = 
    selectedDate.getFullYear() === today.getFullYear() && 
    selectedDate.getMonth() === today.getMonth()

  const joinDate = new Date(profile.created_at)
  const isLegacy = joinDate.getTime() < new Date('2026-07-23T00:00:00+09:00').getTime()
  const isJoinMonthSelected = !isLegacy && (
    selectedDate.getFullYear() === joinDate.getFullYear() && 
    selectedDate.getMonth() === joinDate.getMonth()
  )

  // 생존 상태 실시간 계산 (선택된 달의 기록 기반)
  const survivalStatus = useMemo(() => calculateSurvival(records, profile.is_exempted || isJoinMonthSelected), [records, profile.is_exempted, isJoinMonthSelected])

  const [isShareModalOpen, setIsShareModalOpen] = useState(false)
  const [selectedShareRecord, setSelectedShareRecord] = useState<{
    distance?: number | string
    pace?: string
    runDate?: string
    durationMinutes?: number | string
  } | undefined>()

  const handleOpenShareModal = (record?: { distance?: number | string; runDate?: string }) => {
    if (record) {
      setSelectedShareRecord({
        distance: record.distance,
        runDate: record.runDate,
      })
    } else if (records && records.length > 0) {
      const latest = records[0]
      setSelectedShareRecord({
        distance: latest.distance_km,
        runDate: latest.run_date,
      })
    } else {
      setSelectedShareRecord(undefined)
    }
    setIsShareModalOpen(true)
  }
  const selectedMonthStr = useMemo(() => {
    const y = selectedDate.getFullYear()
    const m = String(selectedDate.getMonth() + 1).padStart(2, '0')
    return `${y}-${m}`
  }, [selectedDate])

  // 누적 거리 다시 불러오기 (기록 추가/삭제 시 개구리 색상 갱신)
  const fetchTotalDistance = useCallback(async (isMounted = true) => {
    try {
      const { data: allRecs } = await supabase
        .from('running_records')
        .select('distance_km')
        .eq('user_id', userId)
        .limit(10000)

      const total = (allRecs || []).reduce(
        (sum: number, r: any) => sum + parseFloat(String(r.distance_km || 0)),
        0
      )
      if (isMounted) setTotalDistance(total)
    } catch (err) {
    }
  }, [userId])

  // 특정 달의 기록을 다시 불러오는 함수
  const fetchRecordsForDate = useCallback(async (targetDate: Date, isMounted = true) => {
    try {
      const startOfMonth = new Date(targetDate.getFullYear(), targetDate.getMonth(), 1)
      const endOfMonth = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0)

      const formatDate = (date: Date) => {
        const y = date.getFullYear()
        const m = String(date.getMonth() + 1).padStart(2, '0')
        const d = String(date.getDate()).padStart(2, '0')
        return `${y}-${m}-${d}`
      }

      const { data, error } = await supabase
        .from('running_records')
        .select('*')
        .eq('user_id', userId)
        .gte('run_date', formatDate(startOfMonth))
        .lte('run_date', formatDate(endOfMonth))
        .order('run_date', { ascending: false })
        .limit(5000)

      if (error) throw error
      if (isMounted) setRecords(data || [])
    } catch (err) {
    }
  }, [userId])

  // 전체 랭킹 및 격려 러너 데이터 로드
  const fetchRankings = useCallback(async (isMounted = true) => {
    try {
      const { data: pRes, error: pErr } = await supabase
        .from('profiles')
        .select('id, nickname, role')
        .eq('is_active', true)
        .neq('role', 'WAITING')
      
      if (pErr) throw pErr
      const activeProfiles = pRes || []

      const now = getKstDate()
      const day = now.getDay()
      const diff = now.getDate() - day + (day === 0 ? -6 : 1)
      const startOfWeek = new Date(now.getFullYear(), now.getMonth(), diff)
      startOfWeek.setHours(0, 0, 0, 0)
      
      const formatYMD = formatKstYMD
      
      const startOfWeekStr = formatYMD(startOfWeek)
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
      const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      const startOfMonthStr = formatYMD(startOfMonth)
      const endOfMonthStr = formatYMD(endOfMonth)

      const [weeklyRecs, monthlyRecs] = await Promise.all([
        fetchAllRunningRecords(supabase, 'user_id, distance_km', startOfWeekStr),
        fetchAllRunningRecords(supabase, 'user_id, distance_km', startOfMonthStr, endOfMonthStr)
      ])

      const weeklyMap: Record<string, number> = {}
      weeklyRecs.forEach((r: any) => {
        weeklyMap[r.user_id] = (weeklyMap[r.user_id] || 0) + parseFloat(String(r.distance_km || 0))
      })

      const monthlyMap: Record<string, number> = {}
      monthlyRecs.forEach((r: any) => {
        monthlyMap[r.user_id] = (monthlyMap[r.user_id] || 0) + parseFloat(String(r.distance_km || 0))
      })

      const weeklyList = activeProfiles.map((p: any) => ({
        userId: p.id,
        nickname: p.nickname,
        distance: weeklyMap[p.id] || 0
      })).sort((a: any, b: any) => b.distance - a.distance)

      const weeklyRanked = weeklyList.map((item: any, index: number) => ({
        ...item,
        rank: index + 1
      }))

      const monthlyList = activeProfiles.map((p: any) => ({
        userId: p.id,
        nickname: p.nickname,
        distance: monthlyMap[p.id] || 0
      })).sort((a: any, b: any) => b.distance - a.distance)

      const monthlyRanked = monthlyList.map((item: any, index: number) => ({
        ...item,
        rank: index + 1
      }))

      if (isMounted) {
        setWeeklyRanking(weeklyRanked)
        setMonthlyRanking(monthlyRanked)

        const minDistance = monthlyList.length > 0 ? monthlyList[monthlyList.length - 1].distance : 0
        const candidates = monthlyList.filter((item: any) => item.distance === minDistance)
        
        if (candidates.length > 0) {
          const randomIndex = Math.floor(Math.random() * candidates.length)
          const chosen = candidates[randomIndex]
          const titles = [
            "🌱 포텐셜 러너 (충전 완료 시 무한 질주!)",
            "🚂 다음 달 폭주기관차 예약 완료!",
            "⚡️ 무시무시한 잠재력을 지닌 다크호스",
            "🐾 한 발짝씩 전진 중인 아기 거북이 러너",
            "🔋 엔진 가열 중! 다음 달 폭풍 성장 기대주"
          ]
          const chosenTitle = titles[Math.floor(Math.random() * titles.length)]
          
          setEncouragedRunner({
            nickname: chosen.nickname,
            distance: chosen.distance,
            title: chosenTitle
          })
        } else {
          setEncouragedRunner(null)
        }
      }
    } catch (err) {
    }
  }, [])

  // 월이 바뀔 때마다 데이터를 새로고침
  useEffect(() => {
    let isMounted = true;
    fetchRecordsForDate(selectedDate, isMounted);
    return () => { isMounted = false; };
  }, [selectedDate, fetchRecordsForDate])

  // 최초 로드 시 랭킹 데이터를 가져옴
  useEffect(() => {
    let isMounted = true;
    fetchRankings(isMounted);
    return () => { isMounted = false; };
  }, [fetchRankings])

  const refreshRecords = useCallback(async () => {
    await fetchRecordsForDate(selectedDate)
    await fetchTotalDistance()
    await fetchRankings()
  }, [selectedDate, fetchRecordsForDate, fetchTotalDistance, fetchRankings])

  // 월 이동 핸들러
  const handlePrevMonth = useCallback(() => {
    setSelectedDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))
  }, [])
  const handleNextMonth = useCallback(() => {
    setSelectedDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))
  }, [])

  // 로그아웃
  const handleLogout = useCallback(async () => {
    await supabase.auth.signOut()
    router.refresh()
    router.push('/')
  }, [router])

  // 기록 삭제
  const handleDeleteRecord = useCallback(async (id: string) => {
    if (!confirm('정말로 이 러닝 기록을 삭제하시겠습니까?')) return

    setDeletingId(id)
    try {
      const { error } = await supabase
        .from('running_records')
        .delete()
        .eq('id', id)

      if (error) throw error
      setRecords(prev => prev.filter((r) => r.id !== id))
      // 누적거리도 갱신하여 개구리 색상 반영
      await fetchTotalDistance()
      // 12월 챌린지 팀 점수/출석 즉시 재집계
      setChallengeRefreshKey((k) => k + 1)
    } catch (err) {
      alert('기록 삭제 중 오류가 발생했습니다.')
    } finally {
      setDeletingId(null)
    }
  }, [fetchTotalDistance])

  // 프로필 업데이트 핸들러
  const handleProfileUpdate = useCallback((updatedFields: Partial<Profile>) => {
    setProfile(prev => ({ ...prev, ...updatedFields }))
  }, [])

  // 회비 입금 확인 요청
  const handleDuesRequest = useCallback(async () => {
    setIsDuesActionLoading(true)
    try {
      const currentMonthStr = getKstMonthStr()
      
      let res
      if (dues) {
        res = await supabase
          .from('dues')
          .update({ status: 'PENDING' })
          .eq('id', dues.id)
          .select()
          .single()
      } else {
        res = await supabase
          .from('dues')
          .insert({
            user_id: userId,
            target_month: currentMonthStr,
            status: 'PENDING',
            amount: 10000
          })
          .select()
          .single()
      }

      if (res.error) throw res.error
      if (res.data) setDues(res.data)
      alert('입금 확인 요청이 완료되었습니다.')
    } catch (err) {
      alert('오류가 발생했습니다.')
    } finally {
      setIsDuesActionLoading(false)
    }
  }, [dues, userId])

  // 상태값 계산
  const todayDate = today.getDate()
  const isDuesPeriod = todayDate >= 28
  
  // 신규 가입자(게스트) 승급 조건: 가입한 달이 이번 달 && 면제 상태 && 회비 납부 완료
  const isNewMemberThisMonth = joinDate.getFullYear() === today.getFullYear() && joinDate.getMonth() === today.getMonth()
  const showSecretKakaoLink = profile.is_exempted && isNewMemberThisMonth && dues?.status === 'PAID'

  // 프로필 역할 한글 변환
  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'OWNER':
        return { label: '크루장 👑', style: 'bg-red-50 border-red-200 text-red-600 font-bold' }
      case 'STAFF':
        return { label: '스태프 💜', style: 'bg-purple-50 border-purple-200 text-purple-650 font-bold' }
      case 'PACER_LEADER':
        return { label: '페이서팀장 💎', style: 'bg-teal-50 border-teal-200 text-teal-650 font-bold' }
      case 'PACER':
        return { label: '페이서 🎈', style: 'bg-emerald-50 border-emerald-200 text-emerald-600 font-bold' }
      case 'REGULAR':
        return { label: '크루원 🏃', style: 'bg-blue-50 border-blue-200 text-blue-600 font-bold' }
      case 'ADMIN':
        return { label: '스태프 💜', style: 'bg-purple-50 border-purple-200 text-purple-650 font-bold' }
      default:
        return { label: '대기회원 ⏳', style: 'bg-gray-100 border-gray-200 text-gray-500 font-bold' }
    }
  }

  const roleInfo = getRoleLabel(profile.role)

  // 회비 미니 배지 가공 (월 명시 + 납부 기간 28일~말일 전 미납 배지 숨김으로 오해 방지)
  const getDuesBadge = () => {
    if (profile.role === 'WAITING') return null

    const currentMonthNum = today.getMonth() + 1
    const nextMonthNum = currentMonthNum === 12 ? 1 : currentMonthNum + 1
    const isExempt = isDuesExemptRole(profile.role)
    const isPaid = dues?.status === 'PAID'
    const isPending = dues?.status === 'PENDING'

    if (isExempt) {
      return { label: '회비면제 👑', style: 'bg-blue-50 border-blue-150 text-blue-600' }
    }
    if (isPaid) {
      return { label: `${currentMonthNum}월 납부완료 ✓`, style: 'bg-emerald-50 border-emerald-150 text-emerald-600' }
    }
    if (isPending) {
      return { label: `${currentMonthNum}월 확인대기 ⏳`, style: 'bg-orange-50 border-orange-150 text-orange-600' }
    }
    if (!isDuesPeriod) {
      return null
    }
    return { label: `${nextMonthNum}월 회비안내 💰`, style: 'bg-red-50 border-red-150 text-red-500' }
  }

  const duesBadge = getDuesBadge()

  return (
    <div className="min-h-screen bg-white px-4 py-8 pb-24 font-sans">
      <NoticePopup userId={userId} />
      <HardCarryCelebrationModal
        userId={userId}
        nickname={profile.nickname}
        refreshKey={challengeRefreshKey}
      />
      <div className="mx-auto max-w-lg space-y-6">
        
        {/* 1. 상단 헤더: 사용자 정보 & 액션 (2단 정돈 레이아웃) */}
        <div className="border-b border-gray-150 pb-4 space-y-3">
          {/* 1줄: 로고 + 닉네임/인사 (좌) | 수원날씨 + 설정 (우) */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl overflow-hidden bg-black border border-gray-800 shadow-sm shrink-0">
                <img
                  src="/src-logo.png"
                  alt="SRC Logo"
                  className="h-full w-full object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    const fallback = document.createElement('div');
                    fallback.className = 'text-xs font-bold text-white text-center w-full';
                    fallback.textContent = 'SRC';
                    e.currentTarget.parentElement?.appendChild(fallback);
                  }}
                />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl font-extrabold text-gray-950 tracking-tight truncate">
                  {profile.nickname}
                </h1>
                <p className="text-xs text-gray-500 mt-0.5 truncate">
                  러너님 오늘도 즐겁게 달려요!
                </p>
              </div>
            </div>

            {/* 우측 액션 버튼 그룹 (수원 날씨 + 설정) */}
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href="https://suwonsrc.github.io/weather/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 h-9 rounded-full bg-blue-50 px-3 text-[11px] font-bold text-blue-600 hover:bg-blue-100 active:scale-95 transition-all border border-blue-100/80 shadow-xs"
                aria-label="수원 기상 정보"
              >
                <span className="relative flex h-3.5 w-3.5 items-center justify-center">
                  <span className="text-[11px] relative z-10">⛅️</span>
                  <span className="absolute inset-0 bg-blue-200 rounded-full animate-ping opacity-50"></span>
                </span>
                <span>수원 날씨</span>
              </a>
              <button
                onClick={() => setIsProfileEditOpen(true)}
                className="w-9 h-9 flex items-center justify-center rounded-full bg-gray-50 border border-gray-200/80 text-gray-600 hover:text-gray-950 hover:bg-gray-100 active:scale-95 transition-all"
                aria-label="프로필 수정"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </button>
            </div>
          </div>

          {/* 2줄: 등급 · 회비 · 가입연차 배지 통합 정렬 */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-[11px] font-bold leading-none ${roleInfo.style}`}>
              {roleInfo.label}
            </span>
            {duesBadge && (
              <span className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-[11px] font-bold leading-none ${duesBadge.style}`}>
                {duesBadge.label}
              </span>
            )}
            {(() => {
              const tenure = getTenureInfo(profile.joined_ym)
              return tenure ? (
                <span className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-[11px] font-bold leading-none ${tenure.badgeClass}`}>
                  {tenure.fullLabel}
                </span>
              ) : null
            })()}
          </div>
        </div>

        {/* 누적거리 등급 배지 */}
        {(() => {
          const lv = getDistanceLevel(totalDistance)
          const range = lv.nextKm ? lv.nextKm - lv.prevKm : 1
          const progress = lv.nextKm ? Math.min(100, ((totalDistance - lv.prevKm) / range) * 100) : 100
          return (
            <button
              onClick={() => setIsLevelGuideOpen(true)}
              className={`w-full rounded-2xl border ${lv.borderColor} ${lv.bg} p-3 flex items-center gap-3 ${lv.pulse ? 'animate-pulse' : ''} transition-all hover:brightness-110 active:scale-[0.99] text-left`}
            >
              <div className="flex-shrink-0 transition-all duration-300">
                <FrogIcon km={totalDistance} size="md" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-xs font-bold ${lv.color}`}>{lv.label}</span>
                  <span className="text-xs font-mono text-gray-900 font-bold">{totalDistance.toFixed(2)} km</span>
                </div>
                <div className="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden mt-1">
                  <div className={`h-full rounded-full transition-all duration-700 ${lv.bar}`} style={{ width: `${progress}%` }} />
                </div>
                {lv.nextKm ? (
                  <p className="text-[10px] text-gray-500 mt-1">다음 등급까지 {(lv.nextKm - totalDistance).toFixed(0)}km · 터치해서 등급표 보기</p>
                ) : (
                  <p className="text-[10px] text-[#CCFF00] font-bold bg-gray-900 px-2 py-0.5 rounded inline-block mt-1">🚀 최고 등급 달성! · 터치해서 등급표 보기</p>
                )}
              </div>
            </button>
          )
        })()}

        {/* 12월 원팀 챌린지 팀 대시보드 위젯 (팀 배정된 회원에게만 조용히 렌더링) */}
        <BenefitHomeBanner />
        <ChallengeTeamCard userId={userId} refreshKey={challengeRefreshKey} />

        {/* 회비 납부 기간 배너 (미납/대기인 경우에만 콤팩트 노출) */}
        {profile.role !== 'WAITING' && 
         !showSecretKakaoLink && 
         dues?.status !== 'PAID' && 
         !isDuesExemptRole(profile.role) && (
          <DuesStatusBanner
            isNewMemberThisMonth={isNewMemberThisMonth}
            role={profile.role}
            duesStatus={dues?.status || null}
            isDuesPeriod={isDuesPeriod}
            month={today.getMonth() === 11 ? 1 : today.getMonth() + 2}
            onRequestPayment={handleDuesRequest}
            isLoading={isDuesActionLoading}
          />
        )}

        {/* 2. 월 선택 (월별 히스토리 네비게이션) */}
        <div className="flex items-center justify-between px-2 pt-2">
          <button 
            onClick={handlePrevMonth}
            className="p-2 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-full transition-colors active:scale-95"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          
          <h2 className="text-lg font-bold text-gray-950">
            {selectedDate.getFullYear()}년 {selectedDate.getMonth() + 1}월
          </h2>

          <button 
            onClick={handleNextMonth}
            disabled={isCurrentMonth}
            className={`p-2 rounded-full transition-colors active:scale-95 ${
              isCurrentMonth 
                ? 'text-gray-200 cursor-not-allowed' 
                : 'text-gray-400 hover:text-gray-900 hover:bg-gray-100'
            }`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        {/* 3. 러닝 인증 버튼 (CTA 액션 - 최우선 노출) */}
        <div className="pt-2">
          {isCurrentMonth ? (
            <div className="flex gap-4">
              <button
                onClick={() => {
                  setEditingRecord(null)
                  setIsFormOpen(true)
                }}
                className="
                  flex-1 py-4 rounded-2xl
                  bg-[#CCFF00] text-gray-900 font-extrabold text-sm tracking-wide
                  flex items-center justify-center gap-2
                  hover:bg-[#b8e600]
                  transition-all duration-300 active:scale-[0.98]
                "
              >
                러닝 인증하기
              </button>
              
              <button
                onClick={() => handleOpenShareModal()}
                className="
                  min-w-[70px] px-3 py-4 rounded-2xl
                  bg-amber-50 border border-amber-200
                  text-amber-800 text-xs font-bold
                  flex flex-col items-center justify-center gap-1
                  hover:bg-amber-100 hover:text-amber-900
                  transition-all duration-300 active:scale-[0.98]
                "
                title="인증샷 카드 생성"
              >
                <span>📸</span>
                인증샷
              </button>

              <button
                onClick={() => setIsExpenseFormOpen(true)}
                className="
                  min-w-[70px] px-3 py-4 rounded-2xl
                  bg-gray-100 border border-gray-200
                  text-gray-600 text-xs font-bold
                  flex flex-col items-center justify-center gap-1
                  hover:bg-gray-200 hover:text-gray-900
                  transition-all duration-300 active:scale-[0.98]
                "
                title="지출 청구"
              >
                <span>💸</span>
                지출청구
              </button>
            </div>
          ) : (
            <div className="w-full py-4 rounded-2xl border border-gray-200 bg-gray-50 text-center text-xs font-medium text-gray-500">
              {selectedDate.getMonth() + 1}월은 이미 마감된 달입니다.
            </div>
          )}
        </div>

        {/* 4. 생존 대시보드 진행도 (개인 상태 피드백) */}
        <SurvivalProgress status={survivalStatus} />

        {/* 5. 이번 달 인증 기록 + 전체 분석 리포트 (개인 기록 - 즉시 확인) */}
        <MonthlyRecordList
          records={records}
          selectedDate={selectedDate}
          isCurrentMonth={isCurrentMonth}
          deletingId={deletingId}
          showAllRecords={showAllRecords}
          onDeleteRecord={handleDeleteRecord}
          onToggleShowAll={() => setShowAllRecords(!showAllRecords)}
          onEditRecord={(record) => {
            setEditingRecord(record)
            setIsFormOpen(true)
          }}
          onOpenShareModal={(rec) => handleOpenShareModal({ distance: rec.distance, runDate: rec.runDate })}
        />

        {/* 6. 실시간 마일리지 랭킹보드 (커뮤니티 동기부여) */}
        <RankingBoard
          weeklyRanking={weeklyRanking}
          monthlyRanking={monthlyRanking}
          encouragedRunner={encouragedRunner}
          userId={userId}
        />

        {/* 7. 퀵 액세스 그리드 (네비게이션) */}
        <QuickAccessGrid
          userRole={profile.role}
          onLogout={handleLogout}
        />
      </div>

      {/* 모달 1. 러닝 기록 입력 */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="flex min-h-full items-start justify-center px-4 pt-[calc(env(safe-area-inset-top)+24px)] pb-24 text-center">
            <div className="w-full max-w-md my-auto text-left">
              <RunningAuthForm
                userId={userId}
                userRole={profile.role}
                editingRecord={editingRecord}
                onSuccess={() => {
                  setEditingRecord(null)
                  refreshRecords()
                  setChallengeRefreshKey((k) => k + 1)
                }}
                onClose={() => {
                  setIsFormOpen(false)
                  setEditingRecord(null)
                }}
                onOpenShareModal={(rec) => {
                  setIsFormOpen(false)
                  handleOpenShareModal(rec)
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* 모달 2. 프로필 수정 */}
      {isProfileEditOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="flex min-h-full items-start justify-center px-4 pt-[calc(env(safe-area-inset-top)+24px)] pb-24 text-center">
            <div className="w-full max-w-md my-auto text-left">
              <ProfileEditForm
                userId={userId}
                initialNickname={profile.nickname}
                initialPhone={profile.phone || ''}
                initialJoinedYm={profile.joined_ym || null}
                onSuccess={handleProfileUpdate}
                onClose={() => setIsProfileEditOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* 모달 3. 지출 청구 */}
      {isExpenseFormOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="flex min-h-full items-start justify-center px-4 pt-[calc(env(safe-area-inset-top)+24px)] pb-24 text-center">
            <div className="w-full max-w-md my-auto text-left">
              <ExpenseClaimForm
                userId={userId}
                onSuccess={() => setIsExpenseFormOpen(false)}
                onClose={() => setIsExpenseFormOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* 모달 4. 개구리 등급 가이드 */}
      {isLevelGuideOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/40 backdrop-blur-sm px-4 pt-[calc(env(safe-area-inset-top)+24px)] pb-8 flex items-start md:items-center justify-center animate-in fade-in duration-200" onClick={() => setIsLevelGuideOpen(false)}>
          <div 
            className="w-full max-w-sm rounded-2xl bg-white border border-gray-200 p-6 space-y-4 relative overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Level guide header */}
            <div className="flex justify-between items-center border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-xl">🐸</span>
                <div>
                  <h3 className="font-extrabold text-sm text-gray-900">개구리 뱃지 등급 안내</h3>
                  <p className="text-[10px] text-gray-400">누적 거리에 따라 뱃지 색상이 업그레이드 됩니다</p>
                </div>
              </div>
              <button 
                onClick={() => setIsLevelGuideOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 active:scale-95 font-bold text-sm shrink-0"
              >
                ✕
              </button>
            </div>

            {/* Level list */}
            <div className="space-y-2 text-xs">
              {[
                { name: '초보 개구리 (초록)', dist: '0 ~ 99 km', color: 'bg-[#22c55e]', current: totalDistance < 100 },
                { name: '숙련 개구리 (파랑)', dist: '100 ~ 299 km', color: 'bg-[#3b82f6]', current: totalDistance >= 100 && totalDistance < 300 },
                { name: '고수 개구리 (보라)', dist: '300 ~ 499 km', color: 'bg-[#a855f7]', current: totalDistance >= 300 && totalDistance < 500 },
                { name: '달인 개구리 (황금)', dist: '500 ~ 999 km', color: 'bg-[#eab308]', current: totalDistance >= 500 && totalDistance < 1000 },
                { name: '전설 개구리 (무지개/다이아)', dist: '1,000 km 이상', color: 'bg-gradient-to-r from-red-500 via-green-500 to-blue-500', current: totalDistance >= 1000 },
              ].map((lvl, idx) => {
                return (
                  <div 
                    key={idx} 
                    className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                      lvl.current 
                        ? 'bg-amber-50/60 border-amber-300 shadow-sm font-bold text-gray-900' 
                        : 'bg-gray-50/50 border-gray-100 text-gray-600'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className={`w-3.5 h-3.5 rounded-full ${lvl.color} shrink-0 shadow-xs`} />
                      <span>{lvl.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-gray-400 font-mono">{lvl.dist}</span>
                      {lvl.current && (
                        <span className="text-[9px] bg-amber-500 text-white font-extrabold px-1.5 py-0.5 rounded-full">
                          내 등급
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Bottom info */}
            <div className="pt-2 text-center">
              <button 
                onClick={() => setIsLevelGuideOpen(false)}
                className="w-full py-3 rounded-2xl bg-gray-100 hover:bg-gray-200 text-gray-900 text-xs font-bold transition-all border border-gray-200"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PWA 설치 안내 */}
      <InstallPrompt />
      {/* 레거시 기록 이관 팝업 (WAITING 제외한 기존 회원 대상) */}
      {profile.role !== 'WAITING' && (
        <MigrationPrompt nickname={profile.nickname} />
      )}

      {/* 러닝 인증샷 카드 공유 모달 */}
      <ShareCardModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        initialRecord={selectedShareRecord}
        userNickname={profile.nickname}
      />
    </div>
  )
}
