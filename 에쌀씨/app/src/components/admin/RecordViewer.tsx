'use client'

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Database } from '@/lib/types/database.types'

type RunningRecord = Database['public']['Tables']['running_records']['Row']
type Profile = Database['public']['Tables']['profiles']['Row']

interface RecordViewerProps {
  initialRecords: RunningRecord[]
  profiles: Profile[]
}

export default function RecordViewer({ initialRecords, profiles }: RecordViewerProps) {
  const supabase = createClient() as any
  const [records, setRecords] = useState<RunningRecord[]>(initialRecords)
  const [currentDate, setCurrentDate] = useState(() => new Date())
  const [isLoading, setIsLoading] = useState(false)
  const [actionInProgress, setActionInProgress] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [filterRunType, setFilterRunType] = useState<'ALL' | 'REGULAR' | 'PERSONAL'>('ALL')
  const [filterDate, setFilterDate] = useState('')
  const [filterMinDist, setFilterMinDist] = useState<number>(0)
  
  const isMounted = useRef(true)
  useEffect(() => {
    return () => { isMounted.current = false }
  }, [])
  
  // 편집 모달 상태
  const [editingRecord, setEditingRecord] = useState<RunningRecord | null>(null)
  const [editDistance, setEditDistance] = useState<number>(0)
  const [editDate, setEditDate] = useState<string>('')
  const [editLocation, setEditLocation] = useState<string>('')
  const [editRunType, setEditRunType] = useState<'PERSONAL' | 'REGULAR'>('PERSONAL')
  const [editIsPacing, setEditIsPacing] = useState<boolean>(false)

  // 특정 년/월의 시작일과 종료일 계산
  const getMonthDateRange = (date: Date) => {
    const y = date.getFullYear()
    const m = date.getMonth()
    const start = new Date(y, m, 1)
    const end = new Date(y, m + 1, 0)

    const format = (d: Date) => {
      const year = d.getFullYear()
      const month = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return `${year}-${month}-${day}`
    }

    return {
      start: format(start),
      end: format(end),
    }
  }

  // 데이터 로딩 (1,000건 초과 월도 누락 없이 페이지네이션 전체 조회)
  const fetchRecords = useCallback(async (date: Date) => {
    setIsLoading(true)
    const { start, end } = getMonthDateRange(date)

    try {
      const allRows: RunningRecord[] = []
      const pageSize = 1000
      for (let page = 0; page < 10; page++) {
        const from = page * pageSize
        const to = from + pageSize - 1
        const { data, error } = await supabase
          .from('running_records')
          .select('*')
          .gte('run_date', start)
          .lte('run_date', end)
          .order('run_date', { ascending: false })
          .order('created_at', { ascending: false })
          .range(from, to)

        if (error) throw error
        const rows = (data ?? []) as RunningRecord[]
        allRows.push(...rows)
        if (rows.length < pageSize) break
      }

      if (isMounted.current) setRecords(allRows)
    } catch (err) {
      alert('기록을 불러오는 중 오류가 발생했습니다.')
    } finally {
      if (isMounted.current) setIsLoading(false)
    }
  }, [supabase])

  // 초기 마운트 시 현재 월 전체 기록(1,000건 초과 포함) 자동 동기화
  useEffect(() => {
    fetchRecords(currentDate)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 월 이동
  const handlePrevMonth = () => {
    const nextDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1)
    setCurrentDate(nextDate)
    fetchRecords(nextDate)
  }

  const handleNextMonth = () => {
    const nextDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1)
    setCurrentDate(nextDate)
    fetchRecords(nextDate)
  }

  // 삭제
  const handleDelete = async (record: RunningRecord) => {
    const userNickname = profiles.find((p) => p.id === record.user_id)?.nickname || '알 수 없는 크루원'
    const confirmMsg = `${userNickname}님의 ${record.run_date} (${record.distance_km}km) 기록을 정말 삭제하시겠습니까?`
    if (!confirm(confirmMsg)) return

    setActionInProgress(record.id)
    try {
      const { error } = await supabase
        .from('running_records')
        .delete()
        .eq('id', record.id)

      if (error) throw error
      setRecords((prev) => prev.filter((r) => r.id !== record.id))
    } catch (err) {
      alert('기록 삭제 중 오류가 발생했습니다.')
    } finally {
      setActionInProgress(null)
    }
  }

  // 수정 시작
  const openEditModal = (record: RunningRecord) => {
    setEditingRecord(record)
    setEditDistance(record.distance_km)
    setEditDate(record.run_date)
    setEditLocation(record.location_name_snapshot || '')
    setEditRunType(record.run_type)
    setEditIsPacing(record.is_pacing)
  }

  // 수정 저장
  const handleSaveEdit = async () => {
    if (!editingRecord) return
    
    if (editDistance <= 0 || !editDate || !(editLocation || '').trim()) {
      alert('모든 필수 항목(거리, 날짜, 장소)을 올바르게 입력해주세요.')
      return
    }

    setActionInProgress('saving_edit')
    try {
      const updates = {
        distance_km: Number(editDistance),
        run_date: editDate,
        location_name_snapshot: editLocation.trim(),
        run_type: editRunType,
        is_pacing: editIsPacing,
        updated_at: new Date().toISOString()
      }

      const { error } = await supabase
        .from('running_records')
        .update(updates)
        .eq('id', editingRecord.id)

      if (error) throw error

      setRecords(prev => prev.map(r => r.id === editingRecord.id ? { ...r, ...updates } : r))
      setEditingRecord(null)
    } catch (err) {
      alert('기록 수정 중 오류가 발생했습니다.')
    } finally {
      setActionInProgress(null)
    }
  }

  const profileNameMap = useMemo(() => {
    const map = new Map<string, string>()
    profiles.forEach((p) => map.set(p.id, p.nickname || '알 수 없는 사용자'))
    return map
  }, [profiles])

  const getNickname = useCallback(
    (userId: string) => profileNameMap.get(userId) || '알 수 없는 사용자',
    [profileNameMap]
  )

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return records.filter((rec) => {
      if (filterRunType !== 'ALL' && rec.run_type !== filterRunType) return false
      if (filterDate && rec.run_date !== filterDate) return false
      if (filterMinDist > 0 && Number(rec.distance_km || 0) < filterMinDist) return false
      if (q) {
        const nick = (profileNameMap.get(rec.user_id) || '').toLowerCase()
        const loc = (rec.location_name_snapshot || '').toLowerCase()
        const dt = (rec.run_date || '').toLowerCase()
        if (!nick.includes(q) && !loc.includes(q) && !dt.includes(q)) return false
      }
      return true
    })
  }, [records, searchQuery, filterRunType, filterDate, filterMinDist, profileNameMap])

  const filteredTotalKm = useMemo(
    () => filteredRecords.reduce((sum, r) => sum + Number(r.distance_km || 0), 0),
    [filteredRecords]
  )

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      
      {/* 편집 모달 */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-6 shadow-xl animate-in fade-in duration-100">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-gray-950">러닝 기록 수정 (관리자)</h2>
              <button
                onClick={() => setEditingRecord(null)}
                className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-950 transition-colors"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-500 block mb-1">거리 (km)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editDistance}
                    onChange={(e) => setEditDistance(parseFloat(e.target.value))}
                    className="w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 focus:border-gray-400 focus:outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="text-xs font-bold text-gray-500 block mb-1">날짜</label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full rounded-2xl border border-gray-200 bg-white px-3 py-3 text-sm text-gray-900 focus:border-gray-400 focus:outline-none [color-scheme:light] min-w-0"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-500 block mb-1">장소명</label>
                <input
                  type="text"
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  className="w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 focus:border-gray-400 focus:outline-none"
                />
              </div>
              
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="text-xs font-bold text-gray-500 block mb-1">인증 구분</label>
                  <select
                    value={editRunType}
                    onChange={(e) => setEditRunType(e.target.value as 'PERSONAL' | 'REGULAR')}
                    className="w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 focus:border-gray-400 focus:outline-none"
                  >
                    <option value="REGULAR">정기 벙</option>
                    <option value="PERSONAL">개인런</option>
                  </select>
                </div>
                <div className="flex items-center pt-5">
                  <label className="flex items-center gap-2 cursor-pointer p-2 hover:bg-gray-55 rounded-2xl transition-colors">
                    <input
                      type="checkbox"
                      checked={editIsPacing}
                      onChange={(e) => setEditIsPacing(e.target.checked)}
                      className="rounded border-gray-300 text-gray-900 focus:ring-[#CCFF00] bg-white"
                    />
                    <span className="text-sm font-bold text-gray-900">페이싱 여부</span>
                  </label>
                </div>
              </div>

              <button
                onClick={handleSaveEdit}
                disabled={actionInProgress === 'saving_edit'}
                className="mt-4 w-full py-3 rounded-2xl bg-[#CCFF00] border border-[#b8e600] text-gray-900 font-bold text-sm transition-all active:scale-[0.98] disabled:opacity-50"
              >
                {actionInProgress === 'saving_edit' ? '저장 중...' : '수정 완료'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 월 네비게이터 */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 flex items-center justify-between shadow-sm">
        <button
          onClick={handlePrevMonth}
          className="flex h-10 w-10 items-center justify-center rounded-2xl border border-gray-200 bg-gray-50 text-gray-500 transition-all hover:bg-gray-100 hover:text-gray-900 active:scale-[0.95]"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        <div className="flex items-center gap-2">
          <span className="text-base font-extrabold text-gray-900">
            📅 {currentDate.getFullYear()}년 {currentDate.getMonth() + 1}월
          </span>
          {isLoading && (
            <svg className="animate-spin h-4 w-4 text-[#CCFF00]" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
            </svg>
          )}
        </div>

        <button
          onClick={handleNextMonth}
          className="flex h-10 w-10 items-center justify-center rounded-2xl border border-gray-200 bg-gray-50 text-gray-500 transition-all hover:bg-gray-100 hover:text-gray-900 active:scale-[0.95]"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>

      {/* 검색 및 필터 바 */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3 shadow-sm">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <svg
              className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="이름(닉네임) · 장소 · 날짜 검색 (예: 구자윤, 수원천)"
              className="w-full rounded-xl border border-gray-200 bg-gray-50 pl-9 pr-8 py-2.5 text-xs font-bold text-gray-900 placeholder-gray-400 focus:bg-white focus:border-gray-400 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 hover:text-gray-700"
              >
                ✕
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-bold text-gray-700 focus:bg-white focus:border-gray-400 focus:outline-none [color-scheme:light]"
            />
            {filterDate && (
              <button
                type="button"
                onClick={() => setFilterDate('')}
                className="px-2.5 py-2 rounded-xl bg-gray-100 text-[11px] font-bold text-gray-600 hover:bg-gray-200"
              >
                날짜해제
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(['ALL', 'REGULAR', 'PERSONAL'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterRunType(t)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                  filterRunType === t
                    ? 'bg-gray-950 text-white border-gray-950'
                    : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                }`}
              >
                {t === 'ALL' ? '전체 유형' : t === 'REGULAR' ? '정기런(벙)' : '개인런'}
              </button>
            ))}
            <span className="text-gray-200 mx-0.5">|</span>
            {[0, 10, 20].map((km) => (
              <button
                key={km}
                type="button"
                onClick={() => setFilterMinDist(km)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                  filterMinDist === km
                    ? 'bg-[#CCFF00] text-gray-950 border-[#b8e600]'
                    : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                }`}
              >
                {km === 0 ? '전체 거리' : `${km}km↑`}
              </button>
            ))}
          </div>

          {(searchQuery || filterRunType !== 'ALL' || filterDate || filterMinDist > 0) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                setFilterRunType('ALL')
                setFilterDate('')
                setFilterMinDist(0)
              }}
              className="text-[11px] font-bold text-red-500 hover:underline"
            >
              필터 초기화
            </button>
          )}
        </div>
      </div>

      {/* 기록 목록 */}
      <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider">
            🏃 크루원 전체 러닝 기록
          </h2>
          <div className="flex items-center gap-1.5">
            <span className="rounded-full bg-gray-50 border border-gray-200 px-2.5 py-0.5 text-xs font-bold text-gray-700">
              {filteredRecords.length === records.length
                ? `총 ${records.length}건`
                : `검색 ${filteredRecords.length}건 / 전체 ${records.length}건`}
            </span>
            <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-extrabold text-emerald-700">
              {filteredTotalKm.toFixed(1)}km
            </span>
          </div>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center text-gray-400 text-xs">
            <p>
              {records.length === 0
                ? '선택한 월에 등록된 러닝 기록이 없습니다.'
                : '검색 조건에 맞는 러닝 기록이 없습니다.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {filteredRecords.map((rec) => {
              const inProgress = actionInProgress === rec.id

              return (
                <div key={rec.id} className="flex items-center justify-between py-4 first:pt-0 last:pb-0 group">
                  <div className="space-y-1 pr-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-gray-900">
                        {getNickname(rec.user_id)}
                      </span>
                      <span className="text-sm font-extrabold text-gray-900">
                        {rec.distance_km.toFixed(2)}km
                      </span>
                      {rec.run_type === 'REGULAR' ? (
                        <span className="inline-flex items-center rounded-2xl bg-emerald-50 border border-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-600">
                          정기 벙
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-2xl bg-gray-50 border border-gray-200 px-2 py-0.5 text-[9px] font-bold text-gray-550">
                          개인런
                        </span>
                      )}
                      {rec.is_pacing && (
                        <span className="inline-flex items-center rounded-2xl bg-amber-50 border border-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-600">
                          페이서
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-gray-500">
                      <span>{rec.run_date}</span>
                      <span>•</span>
                      <span>{rec.location_name_snapshot}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => openEditModal(rec)}
                      disabled={inProgress}
                      className="rounded-2xl p-2 text-gray-400 hover:text-gray-900 hover:bg-gray-100 transition-all disabled:opacity-50"
                      aria-label="기록 수정"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                      </svg>
                    </button>
                    <button
                      onClick={() => handleDelete(rec)}
                      disabled={inProgress}
                      className="rounded-2xl p-2 text-gray-400 hover:text-red-650 hover:bg-red-50 transition-all disabled:opacity-50"
                      aria-label="기록 삭제"
                    >
                      {inProgress ? (
                        <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                      ) : (
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
