'use client'

import React, { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { checkHiddenCardBonus, getInstaMissionPoints } from '@/utils/challengeRules'
import { getKstDate, formatKstYMD } from '@/utils/date'

interface ChallengeTeamCardProps {
  userId: string
  refreshKey?: number
}

interface TeamInfo {
  id: string
  name: string
  color: string
  intro?: string
  insta_url?: string
  insta_verified?: boolean
  chat_url?: string
}

interface MemberStatus {
  user_id: string
  nickname: string
  port_group: number
  is_captain: boolean
  run_count: number
}

interface ScoreLogItem {
  id: string
  user_id: string | null
  points: number
  description: string | null
  earned_date: string
  created_at: string
}

// 2026년 12월 1일 00:00:00 KST 정각 자동 오픈 / 12월 31일 22:00:00 KST 공식 점수 마감
const CHALLENGE_LAUNCH_AT_MS = new Date('2026-12-01T00:00:00+09:00').getTime()
const CHALLENGE_CLOSED_AT_MS = new Date('2026-12-31T22:00:00+09:00').getTime()

function getPureName(nickname: string): string {
  return nickname.split('/')[0].trim() || nickname
}

/**
 * 12월 원팀 챌린지 모바일 전용 위젯
 * - 2026-12-01 00:00:00 KST 정각에 자동으로 활성화되어 노출됩니다.
 * - 소속 팀 점수 & 150점 컷오프 게이지 + 최근 점수 적립 내역
 * - 팀 오픈채팅방 바로가기 링크 등록/수정 및 접속
 * - 인스타 피드 링크 등록
 * - 🃏 히든 카드 (전원 3회 완주 시 최고점 x3배) 달성 현황
 */
export default function ChallengeTeamCard({ userId, refreshKey = 0 }: ChallengeTeamCardProps) {
  const supabase = createClient() as any
  const [isLaunched, setIsLaunched] = useState<boolean>(() => Date.now() >= CHALLENGE_LAUNCH_AT_MS)
  const [team, setTeam] = useState<TeamInfo | null>(null)
  const [members, setMembers] = useState<MemberStatus[]>([])
  const [recentLogs, setRecentLogs] = useState<ScoreLogItem[]>([])
  const [showLogs, setShowLogs] = useState<boolean>(false)
  const [teamTotalPoints, setTeamTotalPoints] = useState<number>(0)
  const [instaInput, setInstaInput] = useState<string>('')
  const [myInstaStatus, setMyInstaStatus] = useState<'NONE' | 'PENDING' | 'APPROVED'>('NONE')
  const [teamInstaApprovedCount, setTeamInstaApprovedCount] = useState<number>(0)
  const [submittingInsta, setSubmittingInsta] = useState<boolean>(false)
  const [chatInput, setChatInput] = useState<string>('')
  const [isEditingChat, setIsEditingChat] = useState<boolean>(false)
  const [isCaptain, setIsCaptain] = useState<boolean>(false)
  const [isEditingTeamInfo, setIsEditingTeamInfo] = useState<boolean>(false)
  const [teamNameInput, setTeamNameInput] = useState<string>('')
  const [teamIntroInput, setTeamIntroInput] = useState<string>('')
  const [savingTeamInfo, setSavingTeamInfo] = useState<boolean>(false)
  const [loyalBonusBanner, setLoyalBonusBanner] = useState<boolean>(false)
  const [loading, setLoading] = useState<boolean>(true)
  const [hiddenCardStatus, setHiddenCardStatus] = useState<{
    isEligible: boolean
    currentQualified: number
    total: number
    bonusPoints: number
    hasInstaAll: boolean
    hasPerfectRun: boolean
    hasAllClear: boolean
  }>({
    isEligible: false,
    currentQualified: 0,
    total: 0,
    bonusPoints: 0,
    hasInstaAll: false,
    hasPerfectRun: false,
    hasAllClear: false,
  })

  // 12월 1일 00:00 KST 정각 자동 오픈 타이머
  useEffect(() => {
    if (isLaunched) return
    const remainingMs = CHALLENGE_LAUNCH_AT_MS - Date.now()
    if (remainingMs <= 0) {
      setIsLaunched(true)
      return
    }
    const timer = setTimeout(() => setIsLaunched(true), remainingMs + 100)
    return () => clearTimeout(timer)
  }, [isLaunched])

  useEffect(() => {
    if (!isLaunched) return
    let alive = true

    async function loadTeamData() {
      try {
        // 1. 내 소속 팀 조회
        const { data: myMapping } = await supabase
          .from('challenge_team_members')
          .select('team_id, is_captain')
          .eq('user_id', userId)
          .maybeSingle()

        if (!myMapping?.team_id) {
          if (alive) setLoading(false)
          return
        }

        // 2. 팀 정보, 팀원 목록, 전체 점수 로그(1,000건 초과 누락 방지 페이지네이션) 병렬 조회
        const fetchAllTeamScoreLogs = async (teamId: string) => {
          const pageSize = 1000
          let from = 0
          const all: any[] = []
          while (true) {
            const { data, error } = await supabase
              .from('challenge_score_logs')
              .select('id, points, rule_type, user_id, description, earned_date, created_at')
              .eq('team_id', teamId)
              .order('created_at', { ascending: false })
              .range(from, from + pageSize - 1)
            if (error || !data || data.length === 0) break
            all.push(...data)
            if (data.length < pageSize) break
            from += pageSize
          }
          return all
        }

        const [{ data: teamData }, { data: memberList }, scoreLogs] = await Promise.all([
          supabase.from('challenge_teams').select('*').eq('id', myMapping.team_id).single(),
          supabase
            .from('challenge_team_members')
            .select('user_id, port_group, is_captain, profiles(nickname)')
            .eq('team_id', myMapping.team_id),
          fetchAllTeamScoreLogs(myMapping.team_id),
        ])

        const total = (scoreLogs || []).reduce((acc: number, cur: any) => acc + (cur.points || 0), 0)

        // 3. 팀원별 '12월 한정(12/01~12/31)' + '정기런(벙) REGULAR' + '3km 이상' 출석 횟수만 엄격 집계 (페이지네이션)
        const runCounts: Record<string, number> = {}
        const memberIds = (memberList || []).map((m: any) => m.user_id)
        if (memberIds.length > 0) {
          const pageSize = 1000
          let from = 0
          while (true) {
            const { data: runs, error: runErr } = await supabase
              .from('running_records')
              .select('user_id')
              .in('user_id', memberIds)
              .eq('run_type', 'REGULAR')
              .gte('run_date', '2026-12-01')
              .lte('run_date', '2026-12-31')
              .gte('distance_km', 3.0)
              .range(from, from + pageSize - 1)
            if (runErr || !runs || runs.length === 0) break
            runs.forEach((r: any) => {
              runCounts[r.user_id] = (runCounts[r.user_id] || 0) + 1
            })
            if (runs.length < pageSize) break
            from += pageSize
          }
        }

        if (alive && teamData) {
          setTeam(teamData)
          setIsCaptain(Boolean(myMapping.is_captain))
          setTeamNameInput(teamData.name || '')
          setTeamIntroInput(teamData.intro || '')
          setTeamTotalPoints(total)
          setRecentLogs((scoreLogs || []).filter((l: any) => (l.points || 0) > 0).slice(0, 15))
          setChatInput(teamData.chat_url || '')

          // 인스타 팀 소개 미션 (1인당 +10점) 개인 및 팀 현황 집계
          const allLogs = scoreLogs || []
          const approvedInstaLogs = allLogs.filter((l: any) => l.rule_type === 'INSTA_MISSION')
          setTeamInstaApprovedCount(approvedInstaLogs.length)
          const myApproved = approvedInstaLogs.some((l: any) => l.user_id === userId)
          const myPending = allLogs.find(
            (l: any) => l.rule_type === 'INSTA_PENDING' && l.user_id === userId
          )
          if (myApproved) {
            setMyInstaStatus('APPROVED')
          } else if (myPending) {
            setMyInstaStatus('PENDING')
            setInstaInput(myPending.description || '')
          } else {
            setMyInstaStatus('NONE')
            setInstaInput('')
          }

          const formattedMembers: MemberStatus[] = (memberList || [])
            .map((m: any) => ({
              user_id: m.user_id,
              nickname: m.profiles?.nickname || '러너',
              port_group: m.port_group,
              is_captain: Boolean(m.is_captain),
              run_count: runCounts[m.user_id] || 0,
            }))
            .sort((a: MemberStatus, b: MemberStatus) => {
              if (a.is_captain !== b.is_captain) return a.is_captain ? -1 : 1
              if (a.user_id === userId) return -1
              if (b.user_id === userId) return 1
              return b.run_count - a.run_count
            })
          setMembers(formattedMembers)

          // 히든카드 자격 계산
          const totalMembers = formattedMembers.length
          const qualifiedCount = formattedMembers.filter((m) => m.run_count >= 3).length
          const hiddenRes = checkHiddenCardBonus(totalMembers, runCounts, scoreLogs || [])

          setHiddenCardStatus({
            isEligible: hiddenRes.isEligible,
            currentQualified: qualifiedCount,
            total: totalMembers,
            bonusPoints: hiddenRes.bonusPoints,
            hasInstaAll: hiddenRes.hasInstaAll,
            hasPerfectRun: hiddenRes.hasPerfectRun,
            hasAllClear: hiddenRes.hasAllClear,
          })

          // 📱 앱 단골 접속 4일 선착순 10명 깜짝 보너스 (+3점) 자동 체크 (마감 시각 이전만)
          const todayKst = formatKstYMD(getKstDate())
          if (Date.now() < CHALLENGE_CLOSED_AT_MS && todayKst >= '2026-12-10' && todayKst <= '2026-12-31') {
            const visitCacheKey = `src_visit_checked_${userId}_${todayKst}`
            if (!localStorage.getItem(visitCacheKey)) {
              ;(async () => {
                try {
                  const [{ data: myVisits }, { data: loyalWinners }] = await Promise.all([
                    supabase
                      .from('challenge_score_logs')
                      .select('earned_date')
                      .eq('user_id', userId)
                      .eq('rule_type', 'APP_VISIT')
                      .gte('earned_date', '2026-12-10'),
                    supabase
                      .from('challenge_score_logs')
                      .select('user_id')
                      .eq('rule_type', 'APP_LOYAL_4D'),
                  ])

                  const visitedDates = new Set<string>((myVisits || []).map((v: any) => v.earned_date))
                  if (!visitedDates.has(todayKst)) {
                    await supabase.from('challenge_score_logs').insert({
                      team_id: teamData.id,
                      user_id: userId,
                      rule_type: 'APP_VISIT',
                      points: 0,
                      description: '앱 접속 기록',
                      earned_date: todayKst,
                    })
                    visitedDates.add(todayKst)
                  }
                  localStorage.setItem(visitCacheKey, '1')

                  const winnerIds = new Set<string>((loyalWinners || []).map((w: any) => w.user_id))
                  if (visitedDates.size >= 4 && !winnerIds.has(userId) && winnerIds.size < 10) {
                    const { error: loyalErr } = await supabase.from('challenge_score_logs').insert({
                      team_id: teamData.id,
                      user_id: userId,
                      rule_type: 'APP_LOYAL_4D',
                      points: 3,
                      description: `📱 앱 단골 접속 4일 선착순 당첨 (${winnerIds.size + 1}/10등)! (+3점)`,
                      earned_date: todayKst,
                    })
                    if (!loyalErr && alive) {
                      setTeamTotalPoints((prev) => prev + 3)
                      setLoyalBonusBanner(true)
                    }
                  }
                } catch {
                  // 조용히 무시
                }
              })()
            }
          }
        }
      } catch (err) {
        console.error(err)
      } finally {
        if (alive) setLoading(false)
      }
    }

    loadTeamData()
    return () => {
      alive = false
    }
  }, [userId, isLaunched, refreshKey])

  if (!isLaunched || loading || !team) return null

  const progressPercent = Math.min(100, Math.round((teamTotalPoints / 150) * 100))
  const memberNameMap = new Map(members.map((m) => [m.user_id, getPureName(m.nickname)]))

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm space-y-4 animate-in fade-in">
      {/* 📱 앱 단골 접속 4일 선착순 깜짝 당첨 배너 */}
      {loyalBonusBanner && (
        <div className="rounded-xl bg-[#CCFF00]/30 border border-[#b8e600] p-3 flex items-center justify-between gap-2 animate-in zoom-in-95">
          <div className="text-xs font-extrabold text-gray-950">
            🎉 깜짝 당첨! 앱 4일 단골 접속 선착순 보너스 <span className="text-emerald-700">+3점</span>이 팀에 적립되었어요!
          </div>
          <button
            type="button"
            onClick={() => setLoyalBonusBanner(false)}
            className="text-[10px] font-bold text-gray-500 shrink-0"
          >
            닫기
          </button>
        </div>
      )}

      {/* 팀 헤더 (모바일 긴 팀명 대응) */}
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: team.color }}
            />
            <span className="text-[10px] font-black bg-gray-950 text-[#CCFF00] px-2 py-0.5 rounded-md">
              12월 원팀 챌린지
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <h3 className="text-[15px] font-black text-gray-950 leading-tight break-keep">
              {team.name}
            </h3>
            {isCaptain && (
              <button
                type="button"
                onClick={() => {
                  setTeamNameInput(team.name || '')
                  setTeamIntroInput(team.intro || '')
                  setIsEditingTeamInfo(!isEditingTeamInfo)
                }}
                className="text-[10px] font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 px-2 py-0.5 rounded-md active:scale-95 transition shrink-0"
              >
                👑 팀 정보 수정
              </button>
            )}
          </div>
          {team.intro && <p className="text-[11px] text-gray-500">{team.intro}</p>}
        </div>
        <div className="text-right shrink-0">
          <div className="text-[10px] text-gray-400 font-bold">우리 팀 점수</div>
          <div className="text-xl font-black text-gray-950 leading-tight">{teamTotalPoints}점</div>
        </div>
      </div>

      {/* 팀장 전용: 팀명 / 팀 구호 수정 폼 */}
      {isCaptain && isEditingTeamInfo && (
        <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-gray-800">👑 팀장 전용 · 팀명 & 구호 수정</span>
            <button
              type="button"
              onClick={() => setIsEditingTeamInfo(false)}
              className="text-[11px] font-bold text-gray-400 hover:text-gray-700"
            >
              닫기
            </button>
          </div>
          <input
            type="text"
            maxLength={40}
            placeholder="팀명 입력 (예: 1팀 - 광교 불꽃러너)"
            value={teamNameInput}
            onChange={(e) => setTeamNameInput(e.target.value)}
            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 outline-none focus:border-gray-400"
          />
          <input
            type="text"
            maxLength={60}
            placeholder="팀 구호 / 한줄 소개 (선택)"
            value={teamIntroInput}
            onChange={(e) => setTeamIntroInput(e.target.value)}
            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900 outline-none focus:border-gray-400"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setIsEditingTeamInfo(false)}
              className="px-3 py-1.5 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-500"
            >
              취소
            </button>
            <button
              type="button"
              disabled={savingTeamInfo}
              onClick={async () => {
                const nextName = teamNameInput.trim()
                const nextIntro = teamIntroInput.trim()
                if (!nextName) return alert('팀명을 입력해주세요.')
                setSavingTeamInfo(true)
                try {
                  const { error } = await supabase
                    .from('challenge_teams')
                    .update({ name: nextName, intro: nextIntro || null })
                    .eq('id', team.id)
                  if (error) throw error
                  setTeam({ ...team, name: nextName, intro: nextIntro || undefined })
                  setIsEditingTeamInfo(false)
                  alert('✅ 팀 정보가 수정되었습니다!')
                } catch (err: any) {
                  alert('팀 정보 수정 실패: ' + (err.message || '권한을 확인해주세요.'))
                } finally {
                  setSavingTeamInfo(false)
                }
              }}
              className="px-4 py-1.5 rounded-xl bg-[#CCFF00] border border-[#b8e600] text-gray-950 text-xs font-black active:scale-95 transition disabled:opacity-50"
            >
              {savingTeamInfo ? '저장 중...' : '저장'}
            </button>
          </div>
        </div>
      )}

      {/* 팀 단톡방 바로가기 배너 */}
      <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-base shrink-0">💬</span>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-gray-900">우리 팀 단톡방</div>
            <p className="text-[10px] text-gray-500 truncate">팀원들과 벙 일정 잡고 소통하기</p>
          </div>
        </div>
        {team.chat_url ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsEditingChat(!isEditingChat)}
              className="px-2 py-1.5 rounded-lg bg-white/80 border border-amber-200 text-gray-500 text-[10px] font-bold hover:text-gray-800"
            >
              수정
            </button>
            <a
              href={team.chat_url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-[#FEE500] text-gray-950 text-xs font-black hover:bg-[#ebd300] active:scale-95 transition shadow-sm"
            >
              입장하기 ↗
            </a>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setIsEditingChat(true)}
            className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-700 text-[11px] font-bold active:scale-95 transition shrink-0"
          >
            방 링크 등록 +
          </button>
        )}
      </div>

      {/* 단톡방 링크 입력창 토글 */}
      {isEditingChat && (
        <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
          <span className="text-[11px] font-bold text-gray-700">팀 카카오톡 오픈채팅방 링크 등록:</span>
          <div className="flex gap-2">
            <input
              type="url"
              placeholder="https://open.kakao.com/o/..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              className="flex-1 min-w-0 bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs text-gray-900 outline-none"
            />
            <button
              type="button"
              onClick={async () => {
                const url = chatInput.trim()
                if (!url) return alert('채팅방 링크를 입력해주세요.')
                if (!/^https?:\/\//i.test(url)) return alert('올바른 링크(https://...) 형식으로 입력해주세요.')
                const { error } = await supabase.from('challenge_teams').update({ chat_url: url }).eq('id', team.id)
                if (error) return alert('저장에 실패했습니다: ' + error.message)
                setTeam({ ...team, chat_url: url })
                setIsEditingChat(false)
                alert('팀 단톡방 링크가 등록되었습니다!')
              }}
              className="px-3 py-1.5 rounded-xl bg-gray-950 text-white text-xs font-bold shrink-0"
            >
              저장
            </button>
            <button
              type="button"
              onClick={() => setIsEditingChat(false)}
              className="px-2 py-1.5 text-xs text-gray-500 font-bold shrink-0"
            >
              취소
            </button>
          </div>
        </div>
      )}

      {/* 150점 컷오프 게이지 바 */}
      <div className="space-y-1">
        <div className="flex justify-between text-[11px] font-bold">
          <span className="text-gray-500">시상 자격 컷오프 (150점)</span>
          <span className="text-gray-900">{progressPercent}% 달성</span>
        </div>
        <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#CCFF00] rounded-full transition-all duration-500"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* 최근 점수 적립 내역 아코디언 */}
      <div className="rounded-xl border border-gray-150 bg-gray-50/70 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLogs(!showLogs)}
          className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-bold text-gray-700 hover:bg-gray-100/70 transition"
        >
          <span className="flex items-center gap-1.5">
            <span>📊</span> 최근 점수 적립 내역 ({recentLogs.length}건)
          </span>
          <span className="text-[10px] text-gray-400">{showLogs ? '접기 ▲' : '보기 ▼'}</span>
        </button>
        {showLogs && (
          <div className="px-3 pb-3 space-y-1.5 max-h-44 overflow-y-auto border-t border-gray-100 pt-2">
            {recentLogs.length === 0 ? (
              <p className="text-[11px] text-gray-400 text-center py-2">
                아직 적립된 점수가 없습니다. 첫 러닝을 인증해 보세요! 🏃‍♂️
              </p>
            ) : (
              recentLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-2 text-[11px] bg-white px-2.5 py-1.5 rounded-lg border border-gray-100"
                >
                  <div className="min-w-0 truncate">
                    <span className="text-gray-400 font-mono mr-1.5">
                      {log.earned_date?.slice(5).replace('-', '/')}
                    </span>
                    {log.user_id && memberNameMap.get(log.user_id) && (
                      <span className="font-bold text-gray-900 mr-1">
                        {memberNameMap.get(log.user_id)}
                      </span>
                    )}
                    <span className="text-gray-600">{log.description}</span>
                  </div>
                  <span className="font-black text-emerald-700 shrink-0">+{log.points}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* 🔓 3가지 해금 보너스 시스템 (③ 올클리어 > ① 전원 벙 3회 > ② 전원 인스타) */}
      <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-purple-950 flex items-center gap-1">
            <span>🔓</span> 해금 보너스 미션 (③ &gt; ① &gt; ②)
          </span>
          <span
            className={`text-[10px] font-black px-2 py-0.5 rounded-md shrink-0 ${
              hiddenCardStatus.isEligible
                ? 'bg-purple-600 text-white animate-pulse'
                : 'bg-purple-100 text-purple-800'
            }`}
          >
            {hiddenCardStatus.isEligible
              ? `① 해금 완료 (+${hiddenCardStatus.bonusPoints}점) ⚡`
              : `① ${hiddenCardStatus.currentQualified}/${hiddenCardStatus.total}명 완료`}
          </span>
        </div>
        <p className="text-[10px] text-purple-800 leading-relaxed break-keep">
          각 해금 조건은 <strong>독립적으로 점수가 지급</strong>되며, ①·②를 모두 달성하면 <strong>올클리어 초대형 보너스</strong>가 추가됩니다!
        </p>
        <div className="grid grid-cols-1 gap-1 pt-0.5">
          <div className="flex items-center justify-between text-[10px] bg-white/80 border border-purple-100 rounded-lg px-2.5 py-1.5">
            <span className="font-bold text-purple-950">① 전원 벙 3회↑ 완료</span>
            <span className={hiddenCardStatus.isEligible ? 'font-black text-emerald-700' : 'font-bold text-purple-700'}>
              {hiddenCardStatus.isEligible ? '해금 ✓ · ' : ''}+150점
            </span>
          </div>
          <div className="flex items-center justify-between text-[10px] bg-white/80 border border-purple-100 rounded-lg px-2.5 py-1.5">
            <span className="font-bold text-purple-950">② 전원 인스타 업로드</span>
            <span className={hiddenCardStatus.hasInstaAll ? 'font-black text-emerald-700' : 'font-bold text-purple-700'}>
              {hiddenCardStatus.hasInstaAll ? '해금 ✓ · ' : ''}+30점
            </span>
          </div>
          <div className="flex items-center justify-between text-[10px] bg-purple-100/80 border border-purple-200 rounded-lg px-2.5 py-1.5">
            <span className="font-extrabold text-purple-950">③ ① + ② 올클리어 보너스</span>
            <span className={hiddenCardStatus.hasAllClear ? 'font-black text-purple-900' : 'font-extrabold text-purple-700'}>
              {hiddenCardStatus.hasAllClear ? '달성 ✓ · ' : ''}+50점 추가 (총 230점!)
            </span>
          </div>
          <div className="flex items-center justify-between text-[10px] bg-amber-50/90 border border-amber-200 rounded-lg px-2.5 py-1.5">
            <span className="font-bold text-amber-950">👑 별도 · 팀 완전체 동반런</span>
            <span className={hiddenCardStatus.hasPerfectRun ? 'font-black text-emerald-700' : 'font-bold text-amber-800'}>
              {hiddenCardStatus.hasPerfectRun ? '달성 ✓ · ' : ''}100점 (①해금 시 ×3배 300점!)
            </span>
          </div>
        </div>
      </div>

      {/* 팀원 출석 현황 */}
      <div className="space-y-2">
        <div className="flex justify-between items-center text-xs font-bold text-gray-700">
          <span>팀원 정기런(벙) 출석 현황 ({members.length}명)</span>
          <span className="text-[10px] text-gray-400">12월 정기런(벙) 3km↑</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
          {members.map((m) => {
            const isMe = m.user_id === userId
            return (
              <div
                key={m.user_id}
                className={`flex items-center justify-between px-2.5 py-2 rounded-xl text-xs ${
                  isMe
                    ? 'bg-[#CCFF00]/25 border border-[#b8e600]'
                    : 'bg-gray-50 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-1 min-w-0">
                  {m.is_captain && <span className="text-[10px] shrink-0">👑</span>}
                  <span className="font-bold text-gray-900 truncate">{getPureName(m.nickname)}</span>
                  {isMe && (
                    <span className="text-[9px] font-black text-gray-900 bg-[#CCFF00] px-1 rounded shrink-0">
                      나
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] text-gray-500 shrink-0 ml-1">
                  {m.run_count >= 3 ? (
                    <span className="text-purple-600 font-bold">{m.run_count}회 ✓</span>
                  ) : (
                    <span>{m.run_count}/3</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 인스타 피드 미션 링크 등록 (1차 12/1~6: +10점, 2차 12/7~13: +5점, 전원 100% 완주 시 +30점) */}
      {(() => {
        const todayStr = formatKstYMD(getKstDate())
        const currentPts = getInstaMissionPoints(todayStr)
        const isClosed = currentPts === 0
        const isAllCompleted = members.length > 0 && teamInstaApprovedCount >= members.length

        return (
          <div className="rounded-xl border border-dashed border-gray-200 p-3 bg-gray-50/50 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-gray-900">
                  📸 팀 소개 인스타 피드{' '}
                  {isClosed ? '(마감)' : `(현재 1인당 +${currentPts}점)`}
                </span>
                <p className="text-[10px] text-gray-500 mt-0.5">
                  우리 팀 {teamInstaApprovedCount}/{members.length}명 완료 · 전원 업로드 시{' '}
                  <strong className="text-gray-800">+30점</strong> 보너스!
                  {isAllCompleted && (
                    <span className="ml-1 text-emerald-700 font-black">🌟 전원 달성!</span>
                  )}
                </p>
              </div>
              {myInstaStatus === 'APPROVED' ? (
                <span className="text-[10px] font-black text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md shrink-0">
                  내 인증완료 ✓
                </span>
              ) : myInstaStatus === 'PENDING' ? (
                <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-md shrink-0">
                  승인대기 ⏳
                </span>
              ) : isClosed ? (
                <span className="text-[10px] font-bold text-gray-400 bg-gray-100 px-2 py-0.5 rounded-md shrink-0">
                  기간마감
                </span>
              ) : (
                <span className="text-[10px] font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md shrink-0">
                  미제출
                </span>
              )}
            </div>
            {myInstaStatus !== 'APPROVED' && !isClosed && (
              <div className="flex gap-2">
                <input
                  type="url"
                  placeholder="내 인스타그램 게시물 URL 붙여넣기 (~12/13)"
                  value={instaInput}
                  onChange={(e) => setInstaInput(e.target.value)}
                  disabled={myInstaStatus === 'PENDING' || submittingInsta}
                  className="flex-1 min-w-0 bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs text-gray-900 placeholder-gray-400 outline-none disabled:bg-gray-100 disabled:text-gray-500"
                />
                {myInstaStatus === 'NONE' && (
                  <button
                    type="button"
                    disabled={submittingInsta}
                    onClick={async () => {
                      const url = instaInput.trim()
                      if (!url) return alert('인스타그램 게시물 URL을 입력해주세요.')
                      if (!/^https?:\/\//i.test(url)) return alert('올바른 링크(https://...) 형식으로 입력해주세요.')
                      setSubmittingInsta(true)
                      try {
                        const { error } = await supabase.from('challenge_score_logs').insert({
                          team_id: team.id,
                          user_id: userId,
                          rule_type: 'INSTA_PENDING',
                          points: 0,
                          description: url,
                          earned_date: todayStr,
                        })
                        if (error) throw error
                        setMyInstaStatus('PENDING')
                        alert(`✅ 인스타 피드 링크가 제출되었습니다! 운영진 확인 후 +${currentPts}점이 반영됩니다.`)
                      } catch (err: any) {
                        alert('제출에 실패했습니다: ' + err.message)
                      } finally {
                        setSubmittingInsta(false)
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-gray-950 text-white text-xs font-bold shrink-0 disabled:opacity-50"
                  >
                    {submittingInsta ? '제출 중' : '제출'}
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })()}
    </div>
  )
}
