'use client'

import { useState, useMemo, useEffect } from 'react'
import { generateSnakeDraftTeams, DraftTeam } from '@/utils/challengeDraft'
import { evaluateRunningPoints, getInstaMissionPoints } from '@/utils/challengeRules'
import { CONFIRMED_CHALLENGE_TEAMS } from '@/utils/confirmedChallengeTeams'
import { createClient } from '@/lib/supabase/client'
import { getKstDate, formatKstYMD } from '@/utils/date'
import type { Database } from '@/lib/types/database.types'

type Profile = Database['public']['Tables']['profiles']['Row']
type RunningRecord = Database['public']['Tables']['running_records']['Row']

interface Props {
  profiles: Profile[]
  records: RunningRecord[]
}

interface ScoreLogRow {
  id: string
  team_id: string
  user_id: string | null
  record_id: string | null
  rule_type: string
  points: number
  description: string | null
  earned_date: string
  created_at: string
}

interface LiveTeamMember {
  id: string // challenge_team_members.id
  user_id: string
  nickname: string
  port_group: number
  is_captain: boolean
  earned_points: number
}

interface LiveTeam {
  id: string
  name: string
  color: string
  insta_url: string | null
  insta_verified: boolean
  chat_url: string | null
  total_points: number
  members: LiveTeamMember[]
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default function ChallengeSimulatorTab({ profiles, records }: Props) {
  const supabase = createClient() as any
  const [subTab, setSubTab] = useState<'manage' | 'scores' | 'draft'>('manage')
  const [teamSize, setTeamSize] = useState<number>(15)
  const [teams, setTeams] = useState<DraftTeam[]>([])
  const [backtestLogs, setBacktestLogs] = useState<string[]>([])
  const [isSimulating, setIsSimulating] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  // 실시간 DB 확정 팀 & 전체 점수 로그 상태
  const [liveTeams, setLiveTeams] = useState<LiveTeam[]>([])
  const [allScoreLogs, setAllScoreLogs] = useState<ScoreLogRow[]>([])
  const [isLoadingLive, setIsLoadingLive] = useState<boolean>(true)
  const [addMemberMap, setAddMemberMap] = useState<Record<string, string>>({})
  const [memberSearchMap, setMemberSearchMap] = useState<Record<string, string>>({})
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null)
  const [editingTeamName, setEditingTeamName] = useState<string>('')
  const [pendingLegacyInstaTeams, setPendingLegacyInstaTeams] = useState<any[]>([])

  // 개인별 점수/로그 관리 탭 필터 상태
  const [scoreFilterTeamId, setScoreFilterTeamId] = useState<string>('ALL')
  const [scoreSearchQuery, setScoreSearchQuery] = useState<string>('')
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null)

  // Supabase 1,000건 기본 제한 회피용 전체 점수 로그 페이지네이션 조회
  const fetchAllScoreLogs = async (): Promise<ScoreLogRow[]> => {
    const pageSize = 1000
    let from = 0
    const all: ScoreLogRow[] = []
    while (true) {
      const { data, error } = await supabase
        .from('challenge_score_logs')
        .select('id, team_id, user_id, record_id, rule_type, points, description, earned_date, created_at')
        .order('created_at', { ascending: false })
        .range(from, from + pageSize - 1)
      if (error || !data || data.length === 0) break
      all.push(...data)
      if (data.length < pageSize) break
      from += pageSize
    }
    return all
  }

  // DB에 저장된 확정 팀, 팀원, 전체 점수 로그 불러오기
  const fetchDbChallengeStatus = async () => {
    setIsLoadingLive(true)
    try {
      const [{ data: dbTeams }, { data: dbMembers }, dbScores] = await Promise.all([
        supabase.from('challenge_teams').select('*').order('name', { ascending: true }),
        supabase.from('challenge_team_members').select('id, team_id, user_id, port_group, is_captain'),
        fetchAllScoreLogs(),
      ])

      setAllScoreLogs(dbScores)

      if (dbTeams) {
        const profileMap = new Map<string, Profile>(profiles.map((p) => [p.id, p]))
        const teamScoreMap: Record<string, number> = {}
        const userScoreMap: Record<string, number> = {}

        dbScores.forEach((s) => {
          teamScoreMap[s.team_id] = (teamScoreMap[s.team_id] || 0) + (s.points || 0)
          if (s.user_id) {
            userScoreMap[s.user_id] = (userScoreMap[s.user_id] || 0) + (s.points || 0)
          }
        })

        const formatted: LiveTeam[] = dbTeams.map((t: any) => {
          const teamMembers: LiveTeamMember[] = (dbMembers || [])
            .filter((m: any) => m.team_id === t.id)
            .map((m: any) => ({
              id: m.id,
              user_id: m.user_id,
              nickname: profileMap.get(m.user_id)?.nickname || '알 수 없음',
              port_group: m.port_group || 3,
              is_captain: Boolean(m.is_captain),
              earned_points: userScoreMap[m.user_id] || 0,
            }))
            .sort((a: LiveTeamMember, b: LiveTeamMember) => {
              if (a.is_captain !== b.is_captain) return a.is_captain ? -1 : 1
              return b.earned_points - a.earned_points || a.nickname.localeCompare(b.nickname, 'ko')
            })

          return {
            id: t.id,
            name: t.name,
            color: t.color || '#CCFF00',
            insta_url: t.insta_url || null,
            insta_verified: Boolean(t.insta_verified),
            chat_url: t.chat_url || null,
            total_points: teamScoreMap[t.id] || 0,
            members: teamMembers,
          }
        })

        setLiveTeams(formatted)
        setPendingLegacyInstaTeams(dbTeams.filter((t: any) => t.insta_url && !t.insta_verified))

        if (formatted.length === 0) {
          setSubTab('draft')
        }
      }
    } catch (e) {
      // 테이블 미생성 시 조용히 무시
    } finally {
      setIsLoadingLive(false)
    }
  }

  useEffect(() => {
    fetchDbChallengeStatus()
  }, [profiles])

  const profileNicknameMap = useMemo(
    () => new Map<string, string>(profiles.map((p) => [p.id, p.nickname])),
    [profiles]
  )
  const liveTeamMap = useMemo(
    () => new Map<string, LiveTeam>(liveTeams.map((t) => [t.id, t])),
    [liveTeams]
  )

  // 인스타 팀 소개 미션 승인 대기 목록 (개인별 INSTA_PENDING 로그)
  const pendingInstaLogs = useMemo(
    () => allScoreLogs.filter((l) => l.rule_type === 'INSTA_PENDING'),
    [allScoreLogs]
  )

  // 팀별 인스타 소개 미션 현황 (완료 / 승인대기 / 미제출 한눈에 확인)
  const teamInstaSummary = useMemo(() => {
    const rows = liveTeams.map((t) => {
      const approvedCount = allScoreLogs.filter(
        (l) => l.team_id === t.id && l.rule_type === 'INSTA_MISSION'
      ).length
      const pendingCount =
        allScoreLogs.filter((l) => l.team_id === t.id && l.rule_type === 'INSTA_PENDING').length +
        (t.insta_url && !t.insta_verified ? 1 : 0)
      const status: 'DONE' | 'PENDING' | 'NONE' =
        approvedCount > 0 ? 'DONE' : pendingCount > 0 ? 'PENDING' : 'NONE'
      return {
        id: t.id,
        name: t.name,
        color: t.color,
        approvedCount,
        pendingCount,
        status,
      }
    })
    return {
      rows,
      doneTeams: rows.filter((r) => r.status === 'DONE').length,
      pendingTeams: rows.filter((r) => r.status === 'PENDING').length,
      noneTeams: rows.filter((r) => r.status === 'NONE').length,
    }
  }, [liveTeams, allScoreLogs])

  // 개인별 점수 집계 (팀 소속 전체 멤버 + 점수 로그 매칭)
  const memberScoreLeaderboard = useMemo(() => {
    const list: {
      user_id: string
      nickname: string
      team_id: string
      team_name: string
      team_color: string
      is_captain: boolean
      total_points: number
      logs: ScoreLogRow[]
    }[] = []

    const logsByUser = new Map<string, ScoreLogRow[]>()
    allScoreLogs
      .filter((l) => (l.points || 0) !== 0)
      .forEach((l) => {
        if (!l.user_id) return
        if (!logsByUser.has(l.user_id)) logsByUser.set(l.user_id, [])
        logsByUser.get(l.user_id)!.push(l)
      })

    liveTeams.forEach((t) => {
      t.members.forEach((m) => {
        const userLogs = logsByUser.get(m.user_id) || []
        list.push({
          user_id: m.user_id,
          nickname: m.nickname,
          team_id: t.id,
          team_name: t.name,
          team_color: t.color,
          is_captain: m.is_captain,
          total_points: m.earned_points,
          logs: userLogs,
        })
      })
    })

    return list
      .filter((item) => {
        if (scoreFilterTeamId !== 'ALL' && item.team_id !== scoreFilterTeamId) return false
        if (scoreSearchQuery.trim() && !item.nickname.toLowerCase().includes(scoreSearchQuery.trim().toLowerCase())) {
          return false
        }
        return true
      })
      .sort((a, b) => b.total_points - a.total_points || a.nickname.localeCompare(b.nickname, 'ko'))
  }, [liveTeams, allScoreLogs, scoreFilterTeamId, scoreSearchQuery])

  // 미배정 회원 목록
  const unassignedProfiles = useMemo(() => {
    const assignedIds = new Set<string>()
    liveTeams.forEach((t) => t.members.forEach((m) => assignedIds.add(m.user_id)))
    return profiles
      .filter((p) => !assignedIds.has(p.id) && p.role !== 'WAITING')
      .sort((a, b) => a.nickname.localeCompare(b.nickname, 'ko'))
  }, [profiles, liveTeams])

  // 통계
  const stats = useMemo(() => {
    const total = profiles.length
    const exempted = profiles.filter((p) => p.is_exempted).length
    const eligible = profiles.filter(
      (p) => !p.is_exempted && p.is_active && p.role !== 'WAITING' && p.role !== 'OWNER'
    ).length
    const calculatedTeams = Math.max(1, Math.floor(eligible / teamSize))
    const remainder = eligible % teamSize
    return { total, exempted, eligible, calculatedTeams, remainder }
  }, [profiles, teamSize])

  // [실시간 DB] 팀원 삭제
  const handleRemoveLiveMember = async (team: LiveTeam, member: LiveTeamMember) => {
    if (!confirm(`[${team.name}]에서 '${member.nickname}'님을 삭제하시겠습니까?\n(기존 러닝 기록은 유지되며 챌린지 팀 소속만 해제됩니다)`)) {
      return
    }
    try {
      const { error } = await supabase.from('challenge_team_members').delete().eq('id', member.id)
      if (error) throw error
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('팀원 삭제 실패: ' + err.message)
    }
  }

  // [실시간 DB] 팀원 추가
  const handleAddLiveMember = async (team: LiveTeam) => {
    const selectedUserId = addMemberMap[team.id]
    if (!selectedUserId) return alert('추가할 회원을 선택해주세요.')
    const targetProfile = profiles.find((p) => p.id === selectedUserId)
    if (!targetProfile) return

    try {
      const { error } = await supabase.from('challenge_team_members').insert({
        team_id: team.id,
        user_id: selectedUserId,
        port_group: 3,
        is_captain: false,
      })
      if (error) throw error
      setAddMemberMap((prev) => ({ ...prev, [team.id]: '' }))
      setMemberSearchMap((prev) => ({ ...prev, [team.id]: '' }))
      alert(`✅ '${targetProfile.nickname}'님이 [${team.name}]에 추가되었습니다!`)
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('팀원 추가 실패: ' + err.message)
    }
  }

  // [실시간 DB] 팀장 변경
  const handleSetCaptain = async (team: LiveTeam, member: LiveTeamMember) => {
    if (member.is_captain) return
    if (!confirm(`[${team.name}]의 팀장을 '${member.nickname}'님으로 변경하시겠습니까?`)) return
    try {
      await supabase.from('challenge_team_members').update({ is_captain: false }).eq('team_id', team.id)
      const { error } = await supabase
        .from('challenge_team_members')
        .update({ is_captain: true })
        .eq('id', member.id)
      if (error) throw error
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('팀장 변경 실패: ' + err.message)
    }
  }

  // [실시간 DB] 팀명 수정
  const handleSaveTeamName = async (teamId: string) => {
    const trimmed = editingTeamName.trim()
    if (!trimmed) return alert('팀명을 입력해주세요.')
    try {
      const { error } = await supabase.from('challenge_teams').update({ name: trimmed }).eq('id', teamId)
      if (error) throw error
      setEditingTeamId(null)
      setEditingTeamName('')
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('팀명 수정 실패: ' + err.message)
    }
  }

  // [실시간 DB] 누락 점수 수동 보정 (예: 5인 벙 누락 +3점 등)
  const handleManualAddPoints = async (teamId: string, userId: string, nickname: string) => {
    const ptsInput = prompt(`'${nickname}'님에게 수동으로 추가할 점수를 입력하세요 (예: 3)`, '3')
    if (ptsInput === null) return
    const pts = parseInt(ptsInput.trim(), 10)
    if (Number.isNaN(pts) || pts === 0) return alert('0이 아닌 올바른 숫자를 입력해주세요.')
    const reason = prompt('사유를 입력하세요', '5인 이상 대규모 벙 누락 보정')
    if (reason === null) return
    try {
      const { error } = await supabase.from('challenge_score_logs').insert({
        team_id: teamId,
        user_id: userId,
        rule_type: 'MANUAL_ADJUST',
        points: pts,
        description: `🛠️ ${reason.trim() || '운영진 수동 보정'} (${pts > 0 ? '+' : ''}${pts}점)`,
        earned_date: formatKstYMD(getKstDate()),
      })
      if (error) throw error
      alert(`✅ '${nickname}'님에게 ${pts > 0 ? '+' : ''}${pts}점이 반영되었습니다!`)
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('보정 실패: ' + err.message)
    }
  }

  // [실시간 DB] 개별 점수 로그 삭제
  const handleDeleteScoreLog = async (log: ScoreLogRow) => {
    if (!confirm(`이 점수 내역을 삭제하시겠습니까?\n(${log.earned_date} · ${log.description} · +${log.points}점)`)) {
      return
    }
    try {
      const { error } = await supabase.from('challenge_score_logs').delete().eq('id', log.id)
      if (error) throw error
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('로그 삭제 실패: ' + err.message)
    }
  }

  // 팀 전원(100%) 인스타 업로드 달성 시 +30점 자동 지급 체크
  const maybeAwardTeamAllInstaBonus = async (teamId: string, newlyApprovedUserId?: string | null) => {
    const team = liveTeamMap.get(teamId)
    if (!team || team.members.length === 0) return false
    const alreadyHasBonus = allScoreLogs.some(
      (l) => l.team_id === teamId && l.rule_type === 'INSTA_ALL_BONUS'
    )
    if (alreadyHasBonus) return false

    const completedUserIds = new Set<string>(
      allScoreLogs
        .filter((l) => l.team_id === teamId && l.rule_type === 'INSTA_MISSION' && l.user_id)
        .map((l) => l.user_id!)
    )
    if (newlyApprovedUserId) completedUserIds.add(newlyApprovedUserId)

    const allDone = team.members.every((m) => completedUserIds.has(m.user_id))
    if (!allDone) return false

    const { error } = await supabase.from('challenge_score_logs').insert({
      team_id: teamId,
      user_id: null,
      rule_type: 'INSTA_ALL_BONUS',
      points: 30,
      description: '🌟 팀 전원(100%) 인스타 소개 완주 보너스 (+30점)',
      earned_date: formatKstYMD(getKstDate()),
    })
    return !error
  }

  // [실시간 DB] 12/7 이후 승인되어 10점 받은 인스타 로그를 5점으로 일괄 조정
  const handleAdjustSecondWeekInstaPoints = async () => {
    const targets = allScoreLogs.filter(
      (l) => l.rule_type === 'INSTA_MISSION' && l.earned_date >= '2026-12-07' && l.points === 10
    )
    if (targets.length === 0) {
      return alert('✅ 12/7 이후 10점으로 지급된 인스타 내역이 없습니다. 모두 정상입니다!')
    }
    if (!confirm(`12월 7일 이후 10점으로 승인된 인스타 미션 ${targets.length}건을 모두 5점으로 일괄 조정하시겠습니까?`)) {
      return
    }
    try {
      const targetIds = targets.map((t) => t.id)
      const { error } = await supabase
        .from('challenge_score_logs')
        .update({
          points: 5,
          description: '📸 팀 소개 인스타 피드 미션 완료 (2차 +5점)',
        })
        .in('id', targetIds)
      if (error) throw error
      alert(`✅ 12/7 이후 인스타 미션 ${targets.length}건을 10점 → 5점으로 일괄 조정했습니다!`)
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('일괄 조정 실패: ' + err.message)
    }
  }

  // [실시간 DB] 개인별 인스타 팀 소개 미션 직접 지급 (기간별 자동 차등: 1~6일 +10점 / 7~13일 +5점)
  const handleGrantInstaMissionDirect = async (teamId: string, userId: string, nickname: string) => {
    const todayStr = formatKstYMD(getKstDate())
    const pts = getInstaMissionPoints(todayStr) || 5
    const tierLabel = pts === 10 ? '1차' : '2차'
    const already = allScoreLogs.some(
      (l) => l.user_id === userId && l.rule_type === 'INSTA_MISSION'
    )
    if (already) {
      if (!confirm(`'${nickname}'님은 이미 인스타 팀 소개 미션을 받았습니다. 추가로 +${pts}점을 한 번 더 지급할까요?`)) {
        return
      }
    } else if (!confirm(`'${nickname}'님에게 팀 소개 인스타 미션 (${tierLabel} +${pts}점)을 부여하시겠습니까?`)) {
      return
    }
    try {
      const { error } = await supabase.from('challenge_score_logs').insert({
        team_id: teamId,
        user_id: userId,
        rule_type: 'INSTA_MISSION',
        points: pts,
        description: `📸 팀 소개 인스타 피드 미션 완료 (${tierLabel} +${pts}점)`,
        earned_date: todayStr,
      })
      if (error) throw error
      const gotAllBonus = await maybeAwardTeamAllInstaBonus(teamId, userId)
      alert(
        gotAllBonus
          ? `🎉 '${nickname}'님 +${pts}점 반영 완료!\n🌟 팀원 전원(100%) 업로드 달성으로 팀 보너스 +30점이 함께 지급되었습니다!`
          : `✅ '${nickname}'님 팀 소개 인스타 미션 +${pts}점이 반영되었습니다!`
      )
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('지급 실패: ' + err.message)
    }
  }

  // [실시간 DB] 개인별 인스타 제출 승인 (제출일 기준 자동 차등: 1~6일 +10점 / 7~13일 +5점)
  const handleApproveMemberInsta = async (log: ScoreLogRow) => {
    const nick = log.user_id ? profileNicknameMap.get(log.user_id) || '회원' : '회원'
    const pts = getInstaMissionPoints(log.earned_date) || 5
    const tierLabel = pts === 10 ? '1차' : '2차'
    if (!confirm(`'${nick}'님의 인스타 팀 소개 미션을 승인하고 ${tierLabel} +${pts}점을 부여하시겠습니까? (제출일: ${log.earned_date})`)) return
    try {
      const { error } = await supabase
        .from('challenge_score_logs')
        .update({
          rule_type: 'INSTA_MISSION',
          points: pts,
          description: `📸 팀 소개 인스타 피드 미션 완료 (${tierLabel} +${pts}점)`,
        })
        .eq('id', log.id)
      if (error) throw error
      const gotAllBonus = await maybeAwardTeamAllInstaBonus(log.team_id, log.user_id)
      alert(
        gotAllBonus
          ? `🎉 '${nick}'님 +${pts}점 반영 완료!\n🌟 팀원 전원(100%) 업로드 달성으로 팀 보너스 +30점이 함께 지급되었습니다!`
          : `🎉 '${nick}'님의 인스타 미션 +${pts}점이 반영되었습니다!`
      )
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('승인 실패: ' + err.message)
    }
  }

  // [실시간 DB] 개인별 인스타 제출 반려
  const handleRejectMemberInsta = async (log: ScoreLogRow) => {
    if (!confirm('이 인스타 링크 제출을 반려(삭제)하시겠습니까? 회원이 다시 제출할 수 있게 됩니다.')) return
    try {
      const { error } = await supabase.from('challenge_score_logs').delete().eq('id', log.id)
      if (error) throw error
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('반려 실패: ' + err.message)
    }
  }

  // [실시간 DB] 레거시 팀 단위 인스타 승인
  const handleApproveLegacyInsta = async (team: any) => {
    if (!confirm(`[${team.name}]의 인스타그램 소개 피드 미션을 승인하고 +10점을 부여하시겠습니까?`)) return
    try {
      await supabase.from('challenge_teams').update({ insta_verified: true }).eq('id', team.id)
      await supabase.from('challenge_score_logs').insert({
        team_id: team.id,
        rule_type: 'INSTA_MISSION',
        points: 10,
        description: '📸 팀 소개 인스타그램 피드 업로드 미션 완료 (+10점)',
        earned_date: formatKstYMD(getKstDate()),
      })
      alert(`🎉 [${team.name}] 인스타 미션 +10점이 반영되었습니다!`)
      fetchDbChallengeStatus()
    } catch (e: any) {
      alert('승인 처리 실패: ' + e.message)
    }
  }

  // [실시간 DB] 테스트 점수 로그 전체 초기화
  const handleResetScoreLogs = async () => {
    if (!confirm('⚠️ 모든 팀의 챌린지 점수 로그를 0점으로 초기화하시겠습니까?\n(회원의 러닝 기록은 삭제되지 않으며, 챌린지 점수만 초기화됩니다)')) {
      return
    }
    try {
      const { error } = await supabase
        .from('challenge_score_logs')
        .delete()
        .neq('rule_type', '___NEVER___')
      if (error) throw error
      alert('✅ 모든 챌린지 점수 로그가 0점으로 깨끗하게 초기화되었습니다!')
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('점수 초기화 실패: ' + err.message)
    }
  }

  // [실시간 DB] 개인런에 잘못 적립된 5인벙/화합/LSD 점수만 일괄 정리
  const handleCleanPersonalGroupMistakes = async () => {
    if (!confirm('개인런(PERSONAL) 기록에 잘못 들어간 5인 벙·크로스런·팀 LSD 점수를 자동 검사하여 정리하시겠습니까?\n(정상적인 개인 기본/거리캡 점수 및 실제 정기런/벙 점수는 그대로 유지됩니다)')) {
      return
    }
    try {
      const groupRules = [
        'GATHERING_5PLUS',
        'HOST_5PLUS',
        'HOST_PENDING',
        'CROSS_RUN',
        'LSD_10K',
        'LSD_15K',
        'LSD_20K',
        'LSD_25K',
        'PERFECT_RUN',
      ]
      const { data: regularRuns } = await supabase
        .from('running_records')
        .select('user_id, run_date')
        .eq('run_type', 'REGULAR')
        .gte('run_date', '2026-12-01')
        .lte('run_date', '2026-12-31')

      const regularKeySet = new Set(
        (regularRuns || []).map((r: any) => `${r.user_id}_${r.run_date}`)
      )

      const badIds = allScoreLogs
        .filter(
          (l) =>
            l.rule_type === 'MORNING' ||
            (groupRules.includes(l.rule_type) &&
              l.user_id &&
              !regularKeySet.has(`${l.user_id}_${l.earned_date}`))
        )
        .map((l) => l.id)

      if (badIds.length === 0) {
        return alert('✅ 정리할 개인런 오적립 내역이 없습니다. 모든 점수가 정상입니다!')
      }

      const { error } = await supabase.from('challenge_score_logs').delete().in('id', badIds)
      if (error) throw error

      alert(`✅ 개인런에 잘못 들어간 단체 보너스 ${badIds.length}건을 깨끗하게 정리했습니다!`)
      fetchDbChallengeStatus()
    } catch (err: any) {
      alert('오적립 정리 실패: ' + err.message)
    }
  }

  // 4포트 스네이크 드래프트 실행
  const handleDraft = () => {
    const drafted = generateSnakeDraftTeams(profiles, records, teamSize)
    setTeams(drafted)
  }

  // 공지된 확정 팀 명단(8개 팀) 불러오기
  const handleLoadConfirmedTeams = () => {
    const profileMap = new Map<string, Profile>()
    const prefixMap = new Map<string, Profile[]>()
    profiles.forEach((p) => {
      const full = p.nickname.trim()
      profileMap.set(full, p)
      const namePart = full.split('/')[0].trim()
      if (!prefixMap.has(namePart)) prefixMap.set(namePart, [])
      prefixMap.get(namePart)!.push(p)
    })

    const unmatchedNames: string[] = []
    const loadedTeams: DraftTeam[] = CONFIRMED_CHALLENGE_TEAMS.map((t, idx) => {
      const members = t.memberNicknames.map((rawNick, mIdx) => {
        const isBonus = rawNick.includes('(깍두기)')
        const cleanNick = rawNick.replace('(깍두기)', '').trim()
        const nameOnly = cleanNick.split('/')[0].trim()
        const candidates = prefixMap.get(nameOnly) || []
        const matchedProfile =
          profileMap.get(cleanNick) || (candidates.length === 1 ? candidates[0] : undefined)

        if (!matchedProfile) unmatchedNames.push(`${t.teamName}: ${cleanNick}`)

        return {
          user_id: matchedProfile?.id || `unmatched_${idx}_${mIdx}`,
          nickname: matchedProfile?.nickname || cleanNick,
          role: matchedProfile?.role || 'REGULAR',
          total_distance: 0,
          run_count: 0,
          score: 100,
          port_group: (mIdx === 0 ? 1 : mIdx < 4 ? 1 : mIdx < 8 ? 2 : mIdx < 12 ? 3 : 4) as (1 | 2 | 3 | 4),
          is_bonus_pick: isBonus,
          can_be_captain: true,
        }
      })

      return { id: `team_${idx + 1}`, name: t.teamName, color: t.color, members }
    })

    setTeams(loadedTeams)
    const totalCount = loadedTeams.reduce((a, b) => a + b.members.length, 0)
    if (unmatchedNames.length > 0) {
      alert(
        `🎉 8개 팀(총 ${totalCount}명)을 불러왔습니다.\n\n⚠️ 미매칭 ${unmatchedNames.length}명:\n- ${unmatchedNames.slice(0, 10).join('\n- ')}`
      )
    } else {
      alert(`🎉 공지된 8개 팀 (총 ${totalCount}명 전원 매칭 완료!) 명단을 불러왔습니다.`)
    }
  }

  // 카카오톡 공지용 전체 복사
  const handleCopyKakaoText = async () => {
    const source =
      subTab !== 'draft' && liveTeams.length > 0
        ? liveTeams.map((t) => ({
            name: t.name,
            members: t.members.map((m) => ({ nickname: m.nickname, is_captain: m.is_captain })),
          }))
        : teams.map((t) => ({
            name: t.name,
            members: t.members.map((m, i) => ({ nickname: m.nickname, is_captain: i === 0 })),
          }))

    if (source.length === 0) return alert('복사할 팀 명단이 없습니다.')

    const totalCnt = source.reduce((acc, t) => acc + t.members.length, 0)
    let text = `🔥 [SRC 12월 원팀 챌린지 최종 팀 편성표]\n총 ${source.length}개 팀 / ${totalCnt}명\n\n`
    source.forEach((t) => {
      const cap = t.members.find((m) => m.is_captain)?.nickname || t.members[0]?.nickname || '미정'
      const others = t.members
        .filter((m) => m.nickname !== cap)
        .map((m) => m.nickname)
        .join(', ')
      text += `📍 ${t.name} (${t.members.length}명)\n👑 팀장: ${cap}\n🏃 팀원: ${others}\n\n`
    })
    text += `❄️ 12월 1일부터 공식 시작됩니다! 팀원들과 함께 달려보세요! 🙌`

    try {
      await navigator.clipboard.writeText(text)
      alert('📋 단톡방 공지용 팀 편성 텍스트가 클립보드에 복사되었습니다!')
    } catch (e) {
      alert('복사에 실패했습니다.')
    }
  }

  const handleCopySingleTeam = async (teamName: string, memberNames: string[]) => {
    const text = `[${teamName}] 팀원 명단 (${memberNames.length}명):\n${memberNames.join(', ')}`
    try {
      await navigator.clipboard.writeText(text)
      alert(`📋 [${teamName}] 팀원 명단이 복사되었습니다!`)
    } catch (e) {
      alert('복사에 실패했습니다.')
    }
  }

  // 백테스트
  const handleBacktest = () => {
    if (teams.length === 0) return alert('먼저 팀 드래프트 또는 확정 명단을 불러와주세요.')
    setIsSimulating(true)
    const logs: string[] = [`🏁 총 ${records.length}건의 기록으로 백테스트 시작...`]
    const userTeamMap: Record<string, string> = {}
    teams.forEach((t) => t.members.forEach((m) => (userTeamMap[m.user_id] = t.id)))
    const teamScores: Record<string, { totalPoints: number; runCount: number }> = {}
    teams.forEach((t) => (teamScores[t.id] = { totalPoints: 0, runCount: 0 }))

    let simulatedCount = 0
    records.slice(0, 150).forEach((rec) => {
      const teamId = userTeamMap[rec.user_id]
      if (!teamId) return
      simulatedCount++
      const dist = Number((rec as any).distance_km ?? (rec as any).distance ?? 0)
      const isReg = rec.run_type === 'REGULAR'
      const points = evaluateRunningPoints({
        userId: rec.user_id,
        userTeamId: teamId,
        distance: dist,
        runDate: (rec as any).run_date || '2026-12-01',
        runTime: rec.created_at ? new Date(rec.created_at).toTimeString().slice(0, 5) : '07:30',
        isScheduledRun: isReg,
        sameLocationRunnersToday: isReg ? [{ userId: rec.user_id, teamId, distance: dist }] : [],
      })
      points.forEach((p) => (teamScores[teamId].totalPoints += p.points))
      teamScores[teamId].runCount++
    })

    logs.push(`✅ 150건 샘플 검증 완료 (유효 인증: ${simulatedCount}건)`)
    teams.forEach((t) => {
      const res = teamScores[t.id]
      logs.push(`📊 [${t.name}] 누적 가상 점수: ${res.totalPoints}점 (인증 ${res.runCount}건)`)
    })
    setBacktestLogs(logs)
    setIsSimulating(false)
  }

  // DB 확정 저장
  const handleSaveTeamsToDb = async () => {
    if (teams.length === 0) return alert('저장할 팀 편성 결과가 없습니다.')
    if (!confirm(`총 ${teams.length}개 팀의 편성을 공식 DB에 저장하시겠습니까?\n(기존 챌린지 팀 및 소속 데이터는 새로 갱신됩니다)`)) return

    setIsSaving(true)
    const skippedNames: string[] = []
    try {
      await supabase.from('challenge_teams').delete().neq('name', '___NEVER___')
      const usedUserIds = new Set<string>()

      for (const t of teams) {
        const { data: createdTeam, error: teamErr } = await supabase
          .from('challenge_teams')
          .insert({ name: t.name, color: t.color })
          .select('id')
          .single()
        if (teamErr) throw teamErr

        const validMembers = t.members.filter((m) => {
          if (!UUID_REGEX.test(m.user_id) || usedUserIds.has(m.user_id)) {
            skippedNames.push(`${t.name}: ${m.nickname}`)
            return false
          }
          usedUserIds.add(m.user_id)
          return true
        })

        if (validMembers.length > 0) {
          const memberInserts = validMembers.map((m, idx) => ({
            team_id: createdTeam.id,
            user_id: m.user_id,
            port_group: m.port_group,
            is_captain: idx === 0,
          }))
          const { error: memErr } = await supabase.from('challenge_team_members').insert(memberInserts)
          if (memErr) throw memErr
        }
      }

      if (skippedNames.length > 0) {
        alert(`🎉 DB 저장 완료!\n⚠️ 미매칭 보류 (${skippedNames.length}명):\n- ${skippedNames.join('\n- ')}`)
      } else {
        alert('🎉 12월 원팀 챌린지 팀 편성이 전원 DB에 확정 저장되었습니다!')
      }
      await fetchDbChallengeStatus()
      setSubTab('manage')
    } catch (err: any) {
      alert('저장 실패: ' + err.message)
    } finally {
      setIsSaving(false)
    }
  }

  const challengeSqlCode = `-- 12월 원팀 챌린지 DB 패치 (중복 실행 안전)
ALTER TABLE public.challenge_teams ADD COLUMN IF NOT EXISTS chat_url TEXT;

DROP POLICY IF EXISTS "challenge_member_insert_scores" ON public.challenge_score_logs;
CREATE POLICY "challenge_member_insert_scores" ON public.challenge_score_logs FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.challenge_team_members
      WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "challenge_captain_update_team" ON public.challenge_teams;
DROP POLICY IF EXISTS "challenge_member_update_own_team" ON public.challenge_teams;
CREATE POLICY "challenge_member_update_own_team" ON public.challenge_teams FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.challenge_team_members
      WHERE team_id = public.challenge_teams.id
        AND user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.challenge_team_members
      WHERE team_id = public.challenge_teams.id
        AND user_id = auth.uid()
    )
  );`

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(challengeSqlCode)
      alert('📋 Supabase 패치 SQL이 복사되었습니다!')
    } catch (e) {
      alert('복사에 실패했습니다.')
    }
  }

  return (
    <div className="space-y-6">
      {/* 상단 상태 헤더 */}
      <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xl">🏆</span>
            <h3 className="text-sm font-extrabold text-blue-950">12월 원팀 챌린지 관리 센터</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleCopySql}
              className="text-[11px] font-extrabold text-blue-700 bg-white border border-blue-200 px-3 py-1.5 rounded-xl hover:bg-blue-100 active:scale-95 transition flex items-center gap-1 shadow-sm"
            >
              <span>📋</span> Supabase 패치 SQL 복사
            </button>
            {liveTeams.length > 0 ? (
              <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-100 px-2.5 py-1.5 rounded-xl">
                DB 확정: {liveTeams.length}개 팀 ({liveTeams.reduce((a, b) => a + b.members.length, 0)}명)
              </span>
            ) : (
              <span className="text-[11px] font-bold text-gray-500 bg-white/80 px-2.5 py-1.5 rounded-xl">
                DB 미확정 (편성 대기)
              </span>
            )}
          </div>
        </div>

        {/* 서브 탭 전환 (3개 탭) */}
        <div className="mt-4 grid grid-cols-3 gap-1.5 bg-white/80 p-1 rounded-xl border border-blue-100">
          <button
            onClick={() => setSubTab('manage')}
            className={`py-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition ${
              subTab === 'manage' ? 'bg-gray-950 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100'
            }`}
          >
            📋 확정 팀 관리
          </button>
          <button
            onClick={() => setSubTab('scores')}
            className={`py-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition ${
              subTab === 'scores' ? 'bg-gray-950 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100'
            }`}
          >
            📊 개인별 점수 · 로그
          </button>
          <button
            onClick={() => setSubTab('draft')}
            className={`py-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition ${
              subTab === 'draft' ? 'bg-gray-950 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100'
            }`}
          >
            🎲 편성 / 백테스트
          </button>
        </div>
      </div>

      {/* 팀별 인스타 소개 미션 제출 현황 요약 카드 */}
      {liveTeams.length > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold text-gray-900 flex items-center gap-1.5">
              <span>📸</span> 팀별 인스타 소개 미션 현황
              <span className="text-[10px] font-medium text-gray-400">(1~6일 +10 / 7~13일 +5 / 전원 +30)</span>
            </h4>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold">
              <button
                type="button"
                onClick={handleAdjustSecondWeekInstaPoints}
                className="bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100 px-2 py-0.5 rounded-lg active:scale-95 transition"
              >
                🔄 12/7 이후 10점→5점 조정
              </button>
              <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-lg">
                완료 {teamInstaSummary.doneTeams}팀
              </span>
              {teamInstaSummary.pendingTeams > 0 && (
                <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-lg">
                  승인대기 {teamInstaSummary.pendingTeams}팀
                </span>
              )}
              <span className="bg-red-50 text-red-600 border border-red-200 px-2 py-0.5 rounded-lg">
                미제출 {teamInstaSummary.noneTeams}팀
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {teamInstaSummary.rows.map((r) => (
              <div
                key={r.id}
                className={`rounded-xl border px-2.5 py-2 flex items-center justify-between gap-1.5 text-[11px] ${
                  r.status === 'DONE'
                    ? 'bg-emerald-50/60 border-emerald-200'
                    : r.status === 'PENDING'
                    ? 'bg-amber-50/70 border-amber-200'
                    : 'bg-red-50/50 border-red-200'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: r.color }} />
                  <span className="font-bold text-gray-900 truncate">{r.name}</span>
                </div>
                <span
                  className={`text-[10px] font-black shrink-0 ${
                    r.status === 'DONE'
                      ? 'text-emerald-700'
                      : r.status === 'PENDING'
                      ? 'text-amber-700'
                      : 'text-red-500'
                  }`}
                >
                  {r.status === 'DONE'
                    ? `${r.approvedCount}명 ✓`
                    : r.status === 'PENDING'
                    ? `대기 ${r.pendingCount}`
                    : '미제출'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 인스타 팀 소개 미션 (개인별 각 +10점) 승인 대기 큐 */}
      {(pendingInstaLogs.length > 0 || pendingLegacyInstaTeams.length > 0) && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
              <span>📸</span> 인스타그램 팀 소개 미션 승인 대기 ({pendingInstaLogs.length + pendingLegacyInstaTeams.length}건)
            </h4>
            <span className="text-[10px] text-amber-700 font-bold">승인 시 1인당 +10점 자동 지급</span>
          </div>
          <div className="space-y-2">
            {pendingInstaLogs.map((log) => {
              const teamName = liveTeamMap.get(log.team_id)?.name || '팀'
              const userName = log.user_id ? profileNicknameMap.get(log.user_id) || '회원' : '회원'
              return (
                <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-white border border-amber-200 text-xs">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-gray-500 mr-1.5">[{teamName}]</span>
                    <span className="font-extrabold text-gray-900">{userName}</span>
                    {log.description && (
                      <a
                        href={log.description}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ml-2 text-[11px] text-blue-600 underline font-mono"
                      >
                        피드 열기 ↗
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => handleApproveMemberInsta(log)}
                      className="px-3 py-1.5 rounded-lg bg-[#CCFF00] border border-[#b8e600] text-gray-950 font-extrabold text-[11px] active:scale-95 transition"
                    >
                      승인 (+{getInstaMissionPoints(log.earned_date) || 5}점)
                    </button>
                    <button
                      onClick={() => handleRejectMemberInsta(log)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-red-200 text-red-500 font-bold text-[11px] active:scale-95 transition"
                    >
                      반려
                    </button>
                  </div>
                </div>
              )
            })}
            {pendingLegacyInstaTeams.map((t) => (
              <div key={t.id} className="flex items-center justify-between p-3 rounded-xl bg-white border border-amber-200 text-xs">
                <div>
                  <span className="font-extrabold text-gray-900">{t.name}</span>
                  <a href={t.insta_url} target="_blank" rel="noopener noreferrer" className="ml-2 text-[11px] text-blue-600 underline font-mono">
                    피드 열기 ↗
                  </a>
                </div>
                <button
                  onClick={() => handleApproveLegacyInsta(t)}
                  className="px-3 py-1.5 rounded-lg bg-[#CCFF00] border border-[#b8e600] text-gray-950 font-extrabold text-[11px] active:scale-95 transition"
                >
                  승인 (+10점)
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== 탭 1: 실시간 DB 확정 팀 관리 ==================== */}
      {subTab === 'manage' && (
        <div className="space-y-4">
          {isLoadingLive ? (
            <div className="py-12 text-center text-xs text-gray-400">확정 팀 데이터를 불러오는 중...</div>
          ) : liveTeams.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 p-8 text-center space-y-3">
              <p className="text-sm font-bold text-gray-700">아직 DB에 저장된 확정 팀이 없습니다.</p>
              <button
                onClick={() => {
                  setSubTab('draft')
                  handleLoadConfirmedTeams()
                }}
                className="px-4 py-2 rounded-xl bg-purple-600 text-white text-xs font-extrabold active:scale-95 transition"
              >
                📌 확정 8개 팀 명단 바로 불러오기
              </button>
            </div>
          ) : (
            <>
              {/* 상단 액션 바 */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-bold text-gray-600">
                  미배정 회원: <span className="text-gray-950 font-black">{unassignedProfiles.length}명</span>
                  <span className="ml-2 text-[11px] text-gray-400">· 전체 로그 {allScoreLogs.length}건</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={handleCopyKakaoText}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-400 text-gray-950 text-xs font-extrabold hover:bg-amber-500 active:scale-95 transition"
                  >
                    📋 전체 명단 카톡 복사
                  </button>
                  <button
                    onClick={handleCleanPersonalGroupMistakes}
                    className="px-3.5 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 text-xs font-extrabold hover:bg-blue-100 active:scale-95 transition"
                  >
                    🧹 개인런 오적립 자동 정리
                  </button>
                  <button
                    onClick={handleResetScoreLogs}
                    className="px-3.5 py-1.5 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs font-extrabold hover:bg-red-100 active:scale-95 transition"
                  >
                    🗑️ 점수 로그 0점 초기화
                  </button>
                </div>
              </div>

              {/* 실시간 팀 카드 그리드 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {liveTeams.map((team) => {
                  const searchQuery = (memberSearchMap[team.id] || '').trim().toLowerCase()
                  const filteredUnassigned = searchQuery
                    ? unassignedProfiles.filter((p) => p.nickname.toLowerCase().includes(searchQuery))
                    : unassignedProfiles

                  return (
                    <div key={team.id} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
                      <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-2.5">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <div className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: team.color }} />
                          {editingTeamId === team.id ? (
                            <div className="flex items-center gap-1 flex-1">
                              <input
                                type="text"
                                value={editingTeamName}
                                onChange={(e) => setEditingTeamName(e.target.value)}
                                className="flex-1 text-xs font-bold border border-gray-300 rounded-lg px-2 py-1 text-gray-900"
                              />
                              <button onClick={() => handleSaveTeamName(team.id)} className="px-2 py-1 rounded-lg bg-gray-950 text-white text-[10px] font-bold">저장</button>
                              <button onClick={() => setEditingTeamId(null)} className="px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[10px] font-bold">취소</button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 min-w-0">
                              <h4 className="text-sm font-extrabold text-gray-950 truncate">{team.name}</h4>
                              <button
                                onClick={() => {
                                  setEditingTeamId(team.id)
                                  setEditingTeamName(team.name)
                                }}
                                className="text-[10px] text-gray-400 hover:text-gray-700 shrink-0"
                                title="팀명 수정"
                              >
                                ✏️
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg">
                            {team.total_points}점
                          </span>
                          <span className="text-[11px] font-bold text-gray-500">{team.members.length}명</span>
                        </div>
                      </div>

                      {/* 팀원 리스트 (개인 획득 점수 + 팀장 지정 + 삭제) */}
                      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                        {team.members.map((m) => (
                          <div key={m.id} className="flex items-center justify-between text-xs p-2 rounded-xl bg-gray-50 hover:bg-gray-100 transition gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {m.is_captain && <span className="text-xs shrink-0">👑</span>}
                              <span className={`font-bold truncate ${m.is_captain ? 'text-gray-950' : 'text-gray-800'}`}>
                                {m.nickname}
                              </span>
                              {m.is_captain && (
                                <span className="text-[9px] font-black bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded shrink-0">
                                  팀장
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setScoreFilterTeamId(team.id)
                                  setScoreSearchQuery(m.nickname.split('/')[0])
                                  setExpandedUserId(m.user_id)
                                  setSubTab('scores')
                                }}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                                  m.earned_points > 0
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-gray-100 text-gray-400'
                                }`}
                                title="클릭하여 개인 점수 상세 보기"
                              >
                                {m.earned_points}점
                              </button>
                              {!m.is_captain && (
                                <button
                                  type="button"
                                  onClick={() => handleSetCaptain(team, m)}
                                  className="px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-amber-700 hover:bg-amber-50 text-[10px] font-bold active:scale-95 transition"
                                >
                                  팀장지정
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemoveLiveMember(team, m)}
                                className="px-2 py-0.5 rounded-lg bg-white border border-red-200 text-red-500 hover:bg-red-50 text-[10px] font-bold active:scale-95 transition"
                              >
                                삭제
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* 팀원 추가 컨트롤 */}
                      <div className="pt-2 border-t border-gray-100">
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            placeholder="추가할 회원 이름 검색..."
                            value={memberSearchMap[team.id] || ''}
                            onChange={(e) => setMemberSearchMap((prev) => ({ ...prev, [team.id]: e.target.value }))}
                            className="w-28 sm:w-36 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-[11px] text-gray-900 outline-none"
                          />
                          <select
                            value={addMemberMap[team.id] || ''}
                            onChange={(e) => setAddMemberMap((prev) => ({ ...prev, [team.id]: e.target.value }))}
                            className="flex-1 min-w-0 bg-white border border-gray-200 rounded-xl px-2 py-1.5 text-[11px] font-bold text-gray-800 outline-none"
                          >
                            <option value="">미배정 회원 선택 ({filteredUnassigned.length}명)</option>
                            {filteredUnassigned.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.nickname} {p.is_exempted ? '(면제)' : ''}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleAddLiveMember(team)}
                            className="px-3 py-1.5 rounded-xl bg-gray-950 text-white text-[11px] font-extrabold hover:bg-gray-800 active:scale-95 transition shrink-0"
                          >
                            + 추가
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== 탭 2: 개인별 획득 점수 & 상세 로그 관리 ==================== */}
      {subTab === 'scores' && (
        <div className="space-y-4">
          {/* 필터 바 */}
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm flex flex-wrap items-center gap-2">
            <select
              value={scoreFilterTeamId}
              onChange={(e) => setScoreFilterTeamId(e.target.value)}
              className="text-xs font-bold border border-gray-200 rounded-xl px-3 py-2 bg-gray-50 text-gray-900"
            >
              <option value="ALL">전체 팀 ({liveTeams.length}개)</option>
              {liveTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.total_points}점)
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="회원 이름 검색..."
              value={scoreSearchQuery}
              onChange={(e) => setScoreSearchQuery(e.target.value)}
              className="flex-1 min-w-[140px] text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white text-gray-900 outline-none"
            />
            {(scoreFilterTeamId !== 'ALL' || scoreSearchQuery) && (
              <button
                onClick={() => {
                  setScoreFilterTeamId('ALL')
                  setScoreSearchQuery('')
                }}
                className="px-3 py-2 rounded-xl bg-gray-100 text-xs font-bold text-gray-600"
              >
                필터 초기화
              </button>
            )}
          </div>

          {/* 개인별 획득 점수 리스트 */}
          <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="px-4 py-3 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
              <h4 className="text-xs font-extrabold text-gray-900">
                🏃 개인별 획득 점수 현황 ({memberScoreLeaderboard.length}명)
              </h4>
              <span className="text-[10px] text-gray-400">행 클릭 시 상세 내역 펼치기 / 개별 삭제 가능</span>
            </div>
            <div className="divide-y divide-gray-100 max-h-[600px] overflow-y-auto">
              {memberScoreLeaderboard.map((item, idx) => {
                const isExpanded = expandedUserId === item.user_id
                return (
                  <div key={item.user_id} className="bg-white">
                    <div
                      onClick={() => setExpandedUserId(isExpanded ? null : item.user_id)}
                      className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-gray-50 cursor-pointer transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 text-center text-[11px] font-mono font-bold text-gray-400 shrink-0">
                          {idx + 1}
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.team_color }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {item.is_captain && <span className="text-[10px]">👑</span>}
                            <span className="text-xs font-extrabold text-gray-950 truncate">
                              {item.nickname}
                            </span>
                          </div>
                          <div className="text-[10px] text-gray-400 truncate">{item.team_name}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleManualAddPoints(item.team_id, item.user_id, item.nickname)
                          }}
                          className="px-2 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 text-[10px] font-bold active:scale-95 transition"
                          title="누락 점수 수동 보정"
                        >
                          + 보정
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleGrantInstaMissionDirect(item.team_id, item.user_id, item.nickname)
                          }}
                          className="px-2 py-1 rounded-lg bg-purple-50 border border-purple-200 text-purple-700 hover:bg-purple-100 text-[10px] font-bold active:scale-95 transition"
                          title="인스타 팀 소개 미션 직접 지급"
                        >
                          📸 +{getInstaMissionPoints(formatKstYMD(getKstDate())) || 5}점
                        </button>
                        <span
                          className={`min-w-[52px] text-right text-xs font-black px-2 py-1 rounded-lg ${
                            item.total_points > 0
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-gray-100 text-gray-400'
                          }`}
                        >
                          {item.total_points}점
                        </span>
                        <span className="text-[10px] text-gray-400">{isExpanded ? '▲' : '▼'}</span>
                      </div>
                    </div>

                    {/* 해당 회원의 상세 점수 로그 */}
                    {isExpanded && (
                      <div className="px-4 pb-3 pt-1 bg-gray-50/70 border-t border-gray-100 space-y-1.5">
                        {item.logs.length === 0 ? (
                          <p className="text-[11px] text-gray-400 py-2 text-center">
                            아직 획득한 점수가 없습니다.
                          </p>
                        ) : (
                          item.logs.map((log) => (
                            <div
                              key={log.id}
                              className="flex items-center justify-between gap-2 text-[11px] bg-white px-3 py-2 rounded-xl border border-gray-150"
                            >
                              <div className="min-w-0 truncate">
                                <span className="font-mono text-gray-400 mr-2">{log.earned_date}</span>
                                <span className="text-gray-800 font-medium">{log.description}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-black text-emerald-700">+{log.points}점</span>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteScoreLog(log)}
                                  className="px-1.5 py-0.5 rounded bg-red-50 text-red-500 hover:bg-red-100 text-[10px] font-bold"
                                >
                                  삭제
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 탭 3: 팀 편성 / 확정 명단 불러오기 / 백테스트 ==================== */}
      {subTab === 'draft' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-gray-700">팀당 기본 정원:</span>
                <select
                  value={teamSize}
                  onChange={(e) => setTeamSize(Number(e.target.value))}
                  className="text-xs font-extrabold border border-gray-200 rounded-xl px-3 py-1.5 bg-gray-50 text-gray-900"
                >
                  <option value={10}>10명씩</option>
                  <option value={12}>12명씩</option>
                  <option value={15}>15명씩 (권장)</option>
                  <option value={16}>16명씩</option>
                  <option value={18}>18명씩</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleLoadConfirmedTeams}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black shadow-sm active:scale-95 transition flex items-center gap-1.5"
                >
                  <span>📌</span> 공지된 확정 8개 팀 명단 불러오기
                </button>
                <button
                  onClick={handleDraft}
                  className="px-3.5 py-2 rounded-xl bg-gray-950 text-white text-xs font-bold hover:bg-gray-800 active:scale-95 transition"
                >
                  🎲 자동 재추첨
                </button>
                {teams.length > 0 && (
                  <>
                    <button
                      onClick={handleCopyKakaoText}
                      className="px-4 py-2 rounded-xl bg-amber-400 text-gray-950 text-xs font-extrabold hover:bg-amber-500 active:scale-95 transition flex items-center gap-1 shadow-sm"
                    >
                      <span>📋</span> 단톡방 공지 양식 전체 복사
                    </button>
                    <button
                      onClick={handleBacktest}
                      disabled={isSimulating}
                      className="px-4 py-2 rounded-xl bg-gray-100 border border-gray-200 text-gray-800 text-xs font-bold hover:bg-gray-200 active:scale-95 transition"
                    >
                      {isSimulating ? '검증 중...' : '⚡ 과거 데이터 점수 백테스트'}
                    </button>
                    <button
                      onClick={handleSaveTeamsToDb}
                      disabled={isSaving}
                      className="px-4 py-2 rounded-xl bg-[#CCFF00] border border-[#b8e600] text-gray-950 text-xs font-black shadow-sm active:scale-95 transition"
                    >
                      {isSaving ? 'DB 저장 중...' : '💾 이 편성 결과 DB에 공식 확정 저장'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {backtestLogs.length > 0 && (
              <div className="rounded-xl bg-gray-950 p-3.5 font-mono text-[11px] text-green-400 space-y-1 max-h-48 overflow-y-auto">
                {backtestLogs.map((log, i) => (
                  <div key={i}>{log}</div>
                ))}
              </div>
            )}
          </div>

          {teams.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {teams.map((team) => (
                <div key={team.id} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
                  <div className="flex items-center justify-between border-b border-gray-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: team.color }} />
                      <h4 className="text-sm font-extrabold text-gray-950">{team.name}</h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleCopySingleTeam(team.name, team.members.map((m) => m.nickname))}
                        className="text-[10px] font-bold text-gray-500 hover:text-gray-900 border border-gray-200 rounded-lg px-2 py-0.5 bg-gray-50 hover:bg-gray-100 active:scale-95 transition"
                      >
                        명단 복사 📋
                      </button>
                      <span className="text-[11px] font-bold text-gray-700">인원 {team.members.length}명</span>
                    </div>
                  </div>
                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                    {team.members.map((m, idx) => {
                      const isMatched = UUID_REGEX.test(m.user_id)
                      return (
                        <div key={m.user_id} className="flex items-center justify-between text-xs p-1.5 rounded-lg bg-gray-50">
                          <div className="flex items-center gap-1.5">
                            {idx === 0 && (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                👑팀장
                              </span>
                            )}
                            <span className="font-bold text-gray-900">{m.nickname}</span>
                            {!isMatched && (
                              <span className="text-[9px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">
                                미매칭
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
