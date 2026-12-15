'use client'

import React, { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { RunningRecord } from './DashboardClient'

import { isAdminRole } from '@/utils/survival'
import { processChallengePointsForRecord } from '@/utils/challengePipeline'

interface RunningAuthFormProps {
  userId: string
  userRole: string
  onSuccess: () => void
  onClose: () => void
  editingRecord?: RunningRecord | null
  onOpenShareModal?: (record: { distance: number; runDate: string }) => void
}

interface LocationItem {
  id: string
  name: string
  address?: string | null
  parking_info?: string | null
  map_url?: string | null
}

export default function RunningAuthForm({
  userId,
  userRole,
  onSuccess,
  onClose,
  editingRecord = null,
  onOpenShareModal,
}: RunningAuthFormProps) {
  const supabase = createClient() as any

  // 폼 상태
  const [distance, setDistance] = useState<string>('')
  const [locationId, setLocationId] = useState<string>('')
  const [runDate, setRunDate] = useState<string>('')
  const [runType, setRunType] = useState<'PERSONAL' | 'REGULAR'>('PERSONAL')
  const [isPacing, setIsPacing] = useState<boolean>(false)
  const [isHost, setIsHost] = useState<boolean>(false)
  const [customLocationName, setCustomLocationName] = useState<string>('')

  // 상태 관리
  const [locations, setLocations] = useState<LocationItem[]>([])
  const [loading, setLoading] = useState<boolean>(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [isSuccess, setIsSuccess] = useState<boolean>(false)

  // 사용자의 소감 및 최종 저장된 정보 관리
  const [userComment, setUserComment] = useState<string>('')
  const [finalInfo, setFinalInfo] = useState<{ nickname: string; runDate: string; locationName: string; distNum: number } | null>(null)
  const [challengeEarnedPoints, setChallengeEarnedPoints] = useState<any[]>([])

  // 카카오톡 자랑하기 문구 동적 생성
  const kakaoText = React.useMemo(() => {
    if (!finalInfo) return ''
    const commentPart = userComment.trim()
      ? `💬 한마디: "${userComment.trim()}"`
      : `"오늘도 에쌀씨와 함께 즐겁게 달렸습니다! 🏃‍♂️💨"`

    return `🏃 SRC 오늘의 러닝 인증!
👤 러너: ${finalInfo.nickname}
🗓 날짜: ${finalInfo.runDate.replace(/-/g, '.')}
📍 장소: ${finalInfo.locationName}
🔥 거리: ${finalInfo.distNum}km

${commentPart}

망설이고 계시다면 신발끈을 묶고 일단 나와보세요! 함께 뛸 사람 언제든 환영합니다! 🙌`
  }, [finalInfo, userComment])

  // 오늘 날짜 계산 (KST 기준 YYYY-MM-DD)
  const getTodayString = () => {
    const today = new Date()
    const year = today.getFullYear()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = String(today.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  // 최소 날짜 계산 (30일 전, ADMIN 제외)
  const getMinDateString = () => {
    if (isAdminRole(userRole)) return '' // 무기한 소급 가능
    const today = new Date()
    today.setDate(today.getDate() - 30)
    const year = today.getFullYear()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = String(today.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  // 장소 데이터 로드 & 수정용 데이터 매핑
  useEffect(() => {
    let isMounted = true;
    const fetchLocations = async () => {
      try {
        const { data, error } = await supabase
          .from('locations')
          .select('id, name, address, parking_info, map_url')
          .eq('is_active', true)
          .order('name') as { data: LocationItem[] | null; error: any }

        if (error) throw error
        
        if (!isMounted) return;

        const fetchedLocations = data || []
        const locationsWithOther = [
          ...fetchedLocations, 
          { id: 'OTHER_SUWON', name: '수원천' },
          { id: 'OTHER', name: '기타 (직접 입력)' }
        ]
        
        setLocations(locationsWithOther)

        if (editingRecord) {
          setDistance(parseFloat(String(editingRecord.distance_km)).toString())
          setRunDate(editingRecord.run_date)
          setRunType(editingRecord.run_type as any)
          setIsPacing(!!editingRecord.is_pacing)
          
          if (editingRecord.location_id) {
            setLocationId(editingRecord.location_id)
            setCustomLocationName('')
          } else {
            setLocationId('OTHER')
            setCustomLocationName(editingRecord.location_name_snapshot || '')
          }
        } else {
          if (locationsWithOther.length > 0) {
            setLocationId(locationsWithOther[0].id)
          }
          setRunDate(getTodayString())
        }
      } catch (err) {
        if (!isMounted) return;
        setErrorMsg('장소 목록을 불러오지 못했습니다.')
      }
    };

    fetchLocations()
    return () => { isMounted = false; }
  }, [supabase, editingRecord])

  // 모바일 스크롤 및 당겨서 새로고침(Pull-to-refresh) 차단
  useEffect(() => {
    const originalOverflow = document.documentElement.style.overflow
    const originalOverscroll = document.documentElement.style.overscrollBehavior
    const originalBodyOverflow = document.body.style.overflow
    const originalBodyOverscroll = document.body.style.overscrollBehavior

    document.documentElement.style.overflow = 'hidden'
    document.documentElement.style.overscrollBehavior = 'none'
    document.body.style.overflow = 'hidden'
    document.body.style.overscrollBehavior = 'none'

    return () => {
      document.documentElement.style.overflow = originalOverflow
      document.documentElement.style.overscrollBehavior = originalOverscroll
      document.body.style.overflow = originalBodyOverflow
      document.body.style.overscrollBehavior = originalBodyOverscroll
    }
  }, [])

  // 거리 빠른 추가 헬퍼
  const handleQuickAddDistance = (val: number) => {
    const current = parseFloat(distance) || 0
    const nextVal = current + val
    if (nextVal > 0) {
      setDistance(parseFloat(nextVal.toFixed(2)).toString())
    } else {
      setDistance('')
    }
  }

  // 실시간 유효성 계산
  const distNum = parseFloat(distance)
  const isDistanceInvalid = distance !== '' && (isNaN(distNum) || distNum < 3.0)

  const todayStr = getTodayString()
  const minDateStr = getMinDateString()
  const isFutureDate = runDate !== '' && runDate > todayStr
  const isPastLimitDate = runDate !== '' && !isAdminRole(userRole) && runDate < minDateStr
  const isDateInvalid = isFutureDate || isPastLimitDate

  // 폼 검증
  const validateForm = (): boolean => {
    setErrorMsg(null)

    // 1. 거리 검증
    if (isNaN(distNum)) {
      setErrorMsg('거리를 올바른 숫자로 입력해 주세요.')
      return false
    }
    if (distNum < 3.0) {
      setErrorMsg('러닝 최소 인증 거리는 3.0km 이상입니다.')
      return false
    }

    // 2. 장소 검증
    if (!locationId) {
      setErrorMsg('러닝 장소를 선택해 주세요.')
      return false
    }
    if (locationId === 'OTHER' && !customLocationName.trim()) {
      setErrorMsg('기타 장소의 이름을 입력해 주세요.')
      return false
    }

    // 3. 날짜 검증
    if (!runDate) {
      setErrorMsg('러닝 날짜를 입력해 주세요.')
      return false
    }

    if (runDate > todayStr) {
      setErrorMsg('미래의 날짜는 선택할 수 없습니다.')
      return false
    }

    if (!isAdminRole(userRole)) {
      if (runDate < minDateStr) {
        setErrorMsg('일반 회원은 최근 30일 이내의 기록만 입력 가능합니다.')
        return false
      }
    }

    return true
  }

  // 전송 처리
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validateForm()) return

    setLoading(true)
    setErrorMsg(null)

    try {
      const selectedLoc = locations.find((l) => l.id === locationId)
      if (!selectedLoc) {
        throw new Error('선택된 장소가 올바르지 않습니다.')
      }

      const finalLocationId = (locationId === 'OTHER' || locationId === 'OTHER_SUWON') ? null : locationId
      const finalLocationName = locationId === 'OTHER' 
        ? customLocationName.trim() 
        : locationId === 'OTHER_SUWON' 
          ? '수원천' 
          : selectedLoc.name

      // Supabase INSERT 또는 UPDATE 실행
      let savedRecordId: string | undefined = editingRecord?.id

      if (editingRecord) {
        const { error } = await supabase
          .from('running_records')
          .update({
            run_date: runDate,
            distance_km: distNum,
            location_id: finalLocationId,
            location_name_snapshot: finalLocationName,
            run_type: runType,
            is_pacing: isPacing,
          })
          .eq('id', editingRecord.id)

        if (error) throw error
      } else {
        const { data: inserted, error } = await supabase.from('running_records').insert({
          user_id: userId,
          run_date: runDate,
          distance_km: distNum,
          location_id: finalLocationId,
          location_name_snapshot: finalLocationName,
          run_type: runType,
          is_pacing: isPacing,
        } as any).select('id').maybeSingle()

        if (error) throw error
        savedRecordId = inserted?.id
      }

      // 12월 원팀 챌린지 자동 점수 판별 (완료 후 성공 화면 및 대시보드 동시 갱신 / 오류 격리)
      setChallengeEarnedPoints([])
      const earnedPoints = await processChallengePointsForRecord({
        userId,
        recordId: savedRecordId,
        distance: distNum,
        runDate,
        locationId: finalLocationId,
        locationName: finalLocationName,
        isScheduledRun: runType === 'REGULAR',
        isHost,
      }).catch(() => [])
      if (earnedPoints && earnedPoints.length > 0) {
        setChallengeEarnedPoints(earnedPoints)
      }

      // 카카오톡 공유에 쓰일 최종 정보 상태 저장
      const { data: profile } = await supabase.from('profiles').select('nickname').eq('id', userId).single()
      const nickname = profile?.nickname || '러너'
      
      setFinalInfo({
        nickname,
        runDate,
        locationName: finalLocationName,
        distNum,
      })

      setIsSuccess(true)
      onSuccess()
    } catch (err: any) {
      setErrorMsg(err.message || '인증 저장 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(kakaoText)
      alert('인증 양식이 복사되었습니다!\n카카오톡 대화방에 붙여넣기 해주세요. 🚀')
    } catch (err) {
      alert('복사에 실패했습니다. 아래 텍스트를 직접 복사해 주세요.')
    }
  }

  if (isSuccess) {
    return (
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 relative overflow-hidden text-center">
        <h2 className="text-2xl font-bold text-gray-900 mb-2">
          {editingRecord ? '기록 수정 완료!' : '인증 완료!'}
        </h2>
        <p className="text-sm text-gray-500 mb-4">오늘도 달린 당신, 정말 멋집니다</p>

        {/* 12월 원팀 챌린지 팀 점수 획득 팝업 이펙트 */}
        {challengeEarnedPoints.length > 0 && (
          <div className="mb-5 rounded-2xl bg-[#CCFF00]/20 border-2 border-[#b8e600] p-4 text-left space-y-2 animate-in zoom-in-95">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-gray-950 flex items-center gap-1.5">
                <span>🔥</span> 12월 원팀 챌린지 점수 획득!
              </span>
              <span className="text-xs font-black text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-lg">
                +{challengeEarnedPoints.reduce((a, b) => a + b.points, 0)}점 적립
              </span>
            </div>
            <div className="space-y-1">
              {challengeEarnedPoints.map((p, idx) => (
                <div key={idx} className="flex items-center justify-between text-[11px] font-bold text-gray-800">
                  <span>• {p.description}</span>
                  <span className="font-mono text-emerald-800">+{p.points}점</span>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* 소감 한마디 작성 (선택) */}
        <div className="mb-5 text-left space-y-1.5">
          <label className="block text-xs font-bold text-gray-500">
            💬 오늘의 한마디 소감 (선택)
          </label>
          <input
            type="text"
            placeholder="예) 날씨가 좋아 뛰기 시원했네요! 🏃‍♂️"
            value={userComment}
            onChange={(e) => setUserComment(e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs text-gray-900 focus:border-gray-400 focus:outline-none placeholder-gray-400 transition-colors"
          />
        </div>

        <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 mb-6 text-left relative group">
          <pre className="text-xs text-gray-900 whitespace-pre-wrap font-mono leading-relaxed">{kakaoText}</pre>
        </div>

        {onOpenShareModal && (
          <button
            onClick={() => {
              const d = distNum
              const rDate = runDate
              onClose()
              onOpenShareModal({
                distance: d,
                runDate: rDate,
              })
            }}
            className="w-full py-4 mb-2.5 rounded-2xl bg-[#CCFF00] border border-[#b8e600] text-gray-950 font-extrabold text-[15px] flex items-center justify-center gap-2 hover:bg-[#b8e600] transition-colors shadow-sm active:scale-[0.98]"
          >
            <span>📸</span>
            <span>이 기록으로 인증샷 카드 만들기</span>
          </button>
        )}
        <button
          onClick={copyToClipboard}
          className="w-full py-3.5 mb-2.5 rounded-2xl bg-[#FEE500] text-gray-900 font-extrabold text-[14px] flex items-center justify-center gap-2 hover:bg-[#e5ce00] transition-colors"
        >
          <svg viewBox="0 0 32 32" className="w-5 h-5 fill-current"><path d="M16 4.64c-6.96 0-12.64 4.48-12.64 10 0 3.52 2.24 6.64 5.6 8.48l-1.44 5.28c-.08.4.32.72.72.48l6.16-4.08c.56.08 1.12.16 1.68.16 6.96 0 12.64-4.48 12.64-10s-5.68-10-12.72-10z"/></svg>
          카톡방에 인증 내역 자랑하기
        </button>
        <button
          onClick={onClose}
          className="w-full py-3 rounded-2xl border border-gray-200 text-gray-600 font-bold text-sm hover:bg-gray-50 transition-colors"
        >
          닫기
        </button>
      </div>
    )
  }

  return (
    <div className="w-full rounded-2xl border border-gray-200 bg-white p-6 relative">
      <div className="flex items-center justify-between border-b border-gray-200 pb-4">
        <h3 className="text-xl font-bold text-gray-900">
          {editingRecord ? '러닝 기록 수정하기' : '러닝 기록 인증하기'}
        </h3>
        <button
          onClick={onClose}
          className="w-10 h-10 flex items-center justify-center rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900 active:scale-95 transition-all shrink-0"
          aria-label="닫기"
        >
          <svg
            className="h-5 w-5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-5">
        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-center text-sm font-semibold text-red-600">
            {errorMsg}
          </div>
        )}

        {/* 거리 입력 */}
        <div className="space-y-2">
          <label className="block text-sm font-bold text-gray-500">
            러닝 거리 (km) <span className="text-red-500">**</span>
          </label>
          <div className={`relative rounded-2xl bg-gray-50 border transition-colors ${
            isDistanceInvalid
              ? 'border-red-500 focus-within:border-red-500'
              : 'border-gray-200 focus-within:border-gray-400'
          }`}>
            <input
              type="text"
              inputMode="decimal"
              required
              value={distance}
              onChange={(e) => {
                const val = e.target.value
                if (val === '' || /^\d*\.?\d*$/.test(val)) {
                  setDistance(val)
                }
              }}
              placeholder="0.0"
              className="w-full bg-transparent px-4 py-3.5 text-lg font-bold text-gray-900 outline-none placeholder-gray-400"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-gray-400">
              KM
            </span>
          </div>
          {isDistanceInvalid && (
            <p className="text-xs text-red-600 font-bold mt-1">
              ⚠️ 러닝 최소 인증 거리는 3.0km 이상입니다.
            </p>
          )}
          {!isDistanceInvalid && parseFloat(distance) >= 10 && (
            <div className="mt-1.5 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] leading-relaxed text-amber-900 break-keep">
              <strong className="font-extrabold">⚡ 장거리(LSD) 인증 기준 안내:</strong>{' '}
              워치/앱 <strong>1회 연속 지속주(단일 기록 1건)</strong> 기준입니다. 장소를 이동하거나 장시간 휴식 후 나눠 뛴 거리를 합산 입력할 경우, 사후 검수 시 단일 최장거리 기준으로 재산정(또는 회수)됩니다.
            </div>
          )}
          {/* 빠른 입력 버튼 */}
          <div className="flex items-center justify-between gap-1 pt-1 w-full text-center">
            {[3.0, 5.0, 10.0].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setDistance(val.toString())}
                className="flex-1 rounded-lg bg-gray-50 border border-gray-200 py-1 text-[11px] font-bold text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors"
              >
                {val}k
              </button>
            ))}
            <div className="h-4 w-[1px] bg-gray-200 mx-0.5 shrink-0" />
            {['-5', '-1', '+1', '+5'].map((label) => {
              const val = parseInt(label)
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => handleQuickAddDistance(val)}
                  className={`flex-1 rounded-lg bg-gray-50 border border-gray-200 py-1 text-[11px] font-bold ${
                    val > 0 ? 'text-gray-950 hover:bg-gray-100' : 'text-gray-400 hover:bg-gray-100'
                  } transition-colors`}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>

        {/* 장소 선택 */}
        <div className="space-y-2">
          <label className="block text-sm font-bold text-gray-500">
            러닝 장소 <span className="text-red-500">**</span>
          </label>
          <div className="relative rounded-2xl bg-gray-50 border border-gray-200 focus-within:border-gray-400 transition-colors">
            <select
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="w-full bg-transparent px-4 py-3.5 text-sm font-bold text-gray-900 outline-none appearance-none cursor-pointer"
            >
              {locations.map((loc) => (
                <option
                  key={loc.id}
                  value={loc.id}
                  className="bg-white text-gray-900"
                >
                  {loc.name}
                </option>
              ))}
            </select>
            <div className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </div>
          </div>
          
          {/* 기타 입력 폼 */}
          {locationId === 'OTHER' && (
            <div className="mt-2 relative rounded-2xl bg-gray-50 border border-gray-200 focus-within:border-gray-400 transition-colors">
              <input
                type="text"
                placeholder="예) 올림픽공원, 광교호수공원 등"
                value={customLocationName}
                onChange={(e) => setCustomLocationName(e.target.value)}
                className="w-full bg-transparent px-4 py-3.5 text-sm font-bold text-gray-900 outline-none placeholder-gray-400"
              />
            </div>
          )}
        </div>

        {/* 날짜 선택 */}
        <div className="space-y-2">
          <label className="block text-sm font-bold text-gray-500">
            러닝 날짜 <span className="text-red-500">**</span>
          </label>
          <div className={`relative rounded-2xl bg-gray-50 border transition-colors ${
            isDateInvalid
              ? 'border-red-500 focus-within:border-red-500'
              : 'border-gray-200 focus-within:border-gray-400'
          }`}>
            <input
              type="date"
              required
              value={runDate}
              max={getTodayString()}
              min={getMinDateString()}
              onChange={(e) => setRunDate(e.target.value)}
              className="w-full bg-transparent px-4 py-3.5 text-sm font-bold text-gray-900 outline-none cursor-pointer"
            />
          </div>
          {isFutureDate && (
            <p className="text-xs text-red-600 font-bold mt-1">
              ⚠️ 미래의 날짜는 선택할 수 없습니다.
            </p>
          )}
          {isPastLimitDate && (
            <p className="text-xs text-red-600 font-bold mt-1">
              ⚠️ 일반 회원은 최근 30일 이내의 기록만 입력 가능합니다. (기준일: {minDateStr})
            </p>
          )}
        </div>

        {/* 인증 종류 선택 (개인런 / 정기런) */}
        <div className="space-y-2">
          <label className="block text-sm font-bold text-gray-500">인증 종류</label>
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-gray-50 p-1 border border-gray-200">
            <button
              type="button"
              onClick={() => setRunType('PERSONAL')}
              className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-bold transition-all ${
                runType === 'PERSONAL'
                  ? 'bg-white border border-gray-200 text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              개인런
            </button>
            <button
              type="button"
              onClick={() => setRunType('REGULAR')}
              className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-bold transition-all ${
                runType === 'REGULAR'
                  ? 'bg-[#CCFF00] border border-[#b8e600] text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              정기런(벙)
            </button>
          </div>
        </div>

        {/* 페이싱 유무 (페이스메이커) */}
        <div className="flex items-center justify-between rounded-2xl bg-gray-50 border border-gray-200 p-4">
          <div className="space-y-0.5">
            <span className="text-sm font-bold text-gray-900">페이스메이커 활동</span>
            <p className="text-[11px] text-gray-500">
              기록 인증 내역에 페이서 배지가 표기됩니다.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsPacing(!isPacing)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none ${
              isPacing ? 'bg-[#CCFF00]' : 'bg-gray-200'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                isPacing ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* 벙 개설자 (벙주) 토글 */}
        <div className="flex items-center justify-between rounded-2xl bg-gray-50 border border-gray-200 p-4">
          <div className="space-y-0.5">
            <span className="text-sm font-bold text-gray-900">오늘의 벙 개설자 (벙주)</span>
            <p className="text-[11px] text-gray-500">
              오늘 모임/번개 러닝을 직접 주최한 경우 체크해 주세요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsHost(!isHost)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none ${
              isHost ? 'bg-[#CCFF00]' : 'bg-gray-200'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                isHost ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* 제출 버튼 */}
        <button
          type="submit"
          disabled={loading}
          className="
            relative overflow-hidden w-full py-4 rounded-2xl
            bg-[#CCFF00]
            text-gray-900 font-extrabold text-[15px] tracking-wide
            hover:bg-[#b8e600]
            disabled:opacity-50 transition-all duration-300
            active:scale-[0.98] mt-2
          "
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <svg
                className="animate-spin h-5 w-5 text-gray-900"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
              기록 전송 중...
            </span>
          ) : (
            editingRecord ? '기록 수정 완료하기' : '기록 저장 완료하기'
          )}
        </button>
      </form>
    </div>
  )
}
