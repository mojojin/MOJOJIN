import { createClient } from '@/lib/supabase/client'
import {
  evaluateRunningPoints,
  getLsdBonusForDistance,
  isChristmasBonusDate,
  PointRuleResult,
  SameLocationRunner,
} from './challengeRules'

interface ProcessRunParams {
  userId: string
  recordId?: string
  distance: number
  runDate: string // YYYY-MM-DD
  locationId?: string | null
  locationName?: string | null
  isScheduledRun?: boolean
  isHost?: boolean
}

const LSD_RULES = ['LSD_10K', 'LSD_15K', 'LSD_20K', 'LSD_25K']

/**
 * 장소명 정규화 (띄어쓰기/특수문자 제거 + 소문자)
 * 예: "수원 청소년센터" -> "수원청소년센터", "수원시 청소년문화센터" -> "수원시청소년문화센터"
 */
export function normalizeLocationName(name?: string | null): string {
  if (!name) return ''
  return name.replace(/[\s\-_()[\]·.,/]+/g, '').toLowerCase()
}

function bigramSimilarity(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0
  const bigramsA = new Map<string, number>()
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2)
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1)
  }
  let matches = 0
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2)
    const cnt = bigramsA.get(bg) || 0
    if (cnt > 0) {
      matches++
      bigramsA.set(bg, cnt - 1)
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1))
}

/**
 * 두 기록이 같은 장소인지 판별
 * - 공식 location_id 일치
 * - 띄어쓰기 무시 정규화 이름 일치
 * - 한쪽 이름이 다른 쪽을 포함 (최소 3글자 이상, 예: "수원청소년센터" vs "청소년센터")
 * - 2글자 바이그램 유사도 0.65 이상 (예: "수원청소년센터" vs "수원청소년문화센터" = 0.71)
 */
export function isSameLocation(
  a: { locationId?: string | null; locationName?: string | null },
  b: { locationId?: string | null; locationName?: string | null }
): boolean {
  if (a.locationId && b.locationId && a.locationId === b.locationId) {
    return true
  }
  const na = normalizeLocationName(a.locationName)
  const nb = normalizeLocationName(b.locationName)
  if (!na || !nb) return false
  if (na === nb) return true
  const shorter = na.length <= nb.length ? na : nb
  const longer = na.length <= nb.length ? nb : na
  if (shorter.length >= 3 && longer.includes(shorter)) {
    return true
  }
  if (shorter.length >= 4 && bigramSimilarity(na, nb) >= 0.65) {
    return true
  }
  return false
}

/**
 * 러닝 인증 완료 시 챌린지 점수 자동 적립 파이프라인
 * - 12월 이벤트 기간(2026-12-01 ~ 2026-12-31) 내 기록 & 챌린지 팀 멤버일 경우에만 작동
 * - 2인 이상 같은 팀원이 같은 장소에서 장거리(10/15/20/25km)를 뛴 경우,
 *   먼저 인증한 팀원에게도 LSD 보너스를 자동 소급 적립합니다.
 * - 5인 이상 벙 / 타팀 크로스런 조건이 뒤늦게 충족될 때도 먼저 인증한 러너들에게 소급 적립합니다.
 * - 실패하더라도 기본 인증 플로우를 방해하지 않도록 에러는 안전하게 catch 처리합니다.
 */
// 12월 원팀 챌린지 공식 점수 마감 시각 (2026-12-31 22:00:00 KST)
const CHALLENGE_SCORING_CLOSED_AT_MS = new Date('2026-12-31T22:00:00+09:00').getTime()

export async function processChallengePointsForRecord(
  params: ProcessRunParams
): Promise<PointRuleResult[]> {
  try {
    // 0-0. 공식 점수 집계 마감 시각 이후에는 챌린지 점수 적립 즉시 종료 (일반 러닝 기록 저장은 정상 유지)
    if (Date.now() >= CHALLENGE_SCORING_CLOSED_AT_MS) {
      return []
    }

    // 0. 기본 입력값 방어 (거리 3.0km 미만 또는 12월 외 기간 즉시 통과)
    if (!Number.isFinite(params.distance) || params.distance < 3.0) {
      return []
    }
    if (!params.runDate || params.runDate < '2026-12-01' || params.runDate > '2026-12-31') {
      return []
    }

    const supabase = createClient() as any

    // 1. 해당 유저의 챌린지 팀 소속 여부 확인
    const { data: memberData } = await supabase
      .from('challenge_team_members')
      .select('team_id')
      .eq('user_id', params.userId)
      .maybeSingle()

    if (!memberData?.team_id) {
      return []
    }

    const teamId: string = memberData.team_id

    // 2. 오늘 이 유저가 이미 적립받은 챌린지 룰 목록, 우리 팀 완전체(1회 한정), 시크릿 16km, 럭키 거리 현황 조회
    const [{ data: todayLogs }, { data: perfectLogs }, { data: secret16kLogs }, { data: luckyLogs }] =
      await Promise.all([
        supabase
          .from('challenge_score_logs')
          .select('id, rule_type')
          .eq('user_id', params.userId)
          .eq('earned_date', params.runDate),
        supabase
          .from('challenge_score_logs')
          .select('id')
          .eq('team_id', teamId)
          .eq('rule_type', 'PERFECT_RUN')
          .limit(1),
        supabase
          .from('challenge_score_logs')
          .select('user_id')
          .eq('team_id', teamId)
          .eq('rule_type', 'SECRET_16K'),
        supabase
          .from('challenge_score_logs')
          .select('user_id, rule_type')
          .like('rule_type', 'LUCKY_DIST_%'),
      ])

    const alreadyAwardedRulesToday: string[] = (todayLogs || []).map((l: any) => l.rule_type)
    const alreadyHasPerfectRun = Boolean(perfectLogs && perfectLogs.length > 0)
    const teamSecret16kCount = (secret16kLogs || []).length
    const alreadyHasSecret16k = Boolean(
      secret16kLogs && secret16kLogs.some((l: any) => l.user_id === params.userId)
    )
    const claimedLuckyDistances: string[] = (luckyLogs || []).map((l: any) =>
      String(l.rule_type).replace('LUCKY_DIST_', '')
    )
    const userAlreadyWonLucky = Boolean(
      luckyLogs && luckyLogs.some((l: any) => l.user_id === params.userId)
    )

    // 3. 같은 날, 같은 장소에서 3km 이상 달린 [정기런/벙(REGULAR)] 러너만 조회!
    // [중요] 개인런(PERSONAL)은 혼자 뛴 기록이므로 5인 벙/크로스런/팀LSD/완전체 대상에서 완전 제외
    // [개선] 기타(직접 입력) 시 띄어쓰기/약칭 차이("수원 청소년센터" vs "수원청소년센터")로 누락되지 않도록 정규화 매칭 적용
    let sameLocationRunnersToday: SameLocationRunner[] = []
    const cleanLocName = params.locationName?.trim() || ''

    if (params.isScheduledRun && (params.locationId || cleanLocName)) {
      const { data: dayRegularRuns } = await supabase
        .from('running_records')
        .select('user_id, distance_km, location_id, location_name_snapshot')
        .eq('run_date', params.runDate)
        .eq('run_type', 'REGULAR')
        .gte('distance_km', 3.0)

      const sameRuns = (dayRegularRuns || []).filter((r: any) =>
        isSameLocation(
          { locationId: params.locationId, locationName: cleanLocName },
          { locationId: r.location_id, locationName: r.location_name_snapshot }
        )
      )

      // 러너별 당일 해당 장소 최대 거리 집계 (본인 현재 인증 포함)
      const runnerMaxDist = new Map<string, number>()
      ;(sameRuns || []).forEach((r: any) => {
        const d = Number(r.distance_km || 0)
        if (d >= 3.0) {
          runnerMaxDist.set(r.user_id, Math.max(runnerMaxDist.get(r.user_id) || 0, d))
        }
      })
      // 현재 방금 등록한 본인 기록도 확실히 포함
      runnerMaxDist.set(
        params.userId,
        Math.max(runnerMaxDist.get(params.userId) || 0, params.distance)
      )

      const userIds = Array.from(runnerMaxDist.keys())
      if (userIds.length > 0) {
        const { data: teamMappings } = await supabase
          .from('challenge_team_members')
          .select('user_id, team_id')
          .in('user_id', userIds)

        const teamMap = new Map<string, string>(
          (teamMappings || []).map((m: any) => [m.user_id, m.team_id])
        )

        sameLocationRunnersToday = userIds.map((uid) => ({
          userId: uid,
          teamId: teamMap.get(uid),
          distance: runnerMaxDist.get(uid) || 0,
        }))
      }
    }

    // 4. 우리 팀 전체 팀원 ID 목록 조회 (완전체 100% 런 판별)
    const { data: teamMembers } = await supabase
      .from('challenge_team_members')
      .select('user_id')
      .eq('team_id', teamId)

    const myTeamMemberIds = (teamMembers || []).map((m: any) => m.user_id as string)

    // 5. 현재 인증한 본인 점수 평가 (KST 기준 현재 시각 — 새벽런은 당일 인증일 때만 인정)
    const kstNow = new Date(Date.now() + 9 * 60 * 60 * 1000)
    const todayKst = kstNow.toISOString().slice(0, 10)
    const kstTime = params.runDate === todayKst ? kstNow.toISOString().slice(11, 19) : undefined

    const points = evaluateRunningPoints({
      userId: params.userId,
      userTeamId: teamId,
      distance: params.distance,
      runDate: params.runDate,
      runTime: kstTime,
      locationId: params.locationId || undefined,
      isScheduledRun: params.isScheduledRun,
      isHost: params.isHost,
      sameLocationRunnersToday,
      alreadyAwardedRulesToday,
      alreadyHasPerfectRun,
      alreadyHasSecret16k,
      teamSecret16kCount,
      claimedLuckyDistances,
      userAlreadyWonLucky,
      myTeamMemberIds,
    })

    // 6. 본인 점수 로그 DB 적립
    const inserts: any[] = points.map((p) => ({
      team_id: teamId,
      user_id: params.userId,
      record_id: params.recordId || null,
      rule_type: p.rule_type,
      points: p.points,
      description: p.description,
      earned_date: params.runDate,
    }))

    // 벙주(isHost)가 정기런(벙)으로 5명 모이기 전에 먼저 인증한 경우, 0점 마커를 남겨 5번째 러너 인증 시 +2점 자동 소급
    if (
      params.isScheduledRun &&
      params.isHost &&
      sameLocationRunnersToday.length < 5 &&
      !alreadyAwardedRulesToday.includes('HOST_5PLUS') &&
      !alreadyAwardedRulesToday.includes('HOST_PENDING')
    ) {
      inserts.push({
        team_id: teamId,
        user_id: params.userId,
        record_id: params.recordId || null,
        rule_type: 'HOST_PENDING',
        points: 0,
        description: '벙주 사전 등록 (5인 달성 시 +2점 소급)',
        earned_date: params.runDate,
      })
    }

    if (inserts.length > 0) {
      await supabase.from('challenge_score_logs').insert(inserts)
    }

    // 7. [소급 적립] 같은 장소에 먼저 인증했던 다른 러너들의 조건 충족 시 자동 소급 지급
    // (예: 박병진이 11km 먼저 인증 -> 이후 김규오가 11km 인증 시 박병진에게도 LSD +3점 자동 소급!)
    const otherRunners = sameLocationRunnersToday.filter(
      (r) => r.userId !== params.userId && Boolean(r.teamId)
    )

    if (otherRunners.length > 0) {
      const otherIds = otherRunners.map((r) => r.userId)
      const { data: otherLogs } = await supabase
        .from('challenge_score_logs')
        .select('user_id, rule_type')
        .in('user_id', otherIds)
        .eq('earned_date', params.runDate)

      const otherRulesMap = new Map<string, Set<string>>()
      ;(otherLogs || []).forEach((l: any) => {
        if (!otherRulesMap.has(l.user_id)) otherRulesMap.set(l.user_id, new Set())
        otherRulesMap.get(l.user_id)!.add(l.rule_type)
      })

      const retroInserts: any[] = []
      const isXmas = isChristmasBonusDate(params.runDate)
      const xmasMult = isXmas ? 2 : 1
      const xmasTag = isXmas ? ' [🎄 크리스마스 ×2]' : ''
      const sameTeamCount = sameLocationRunnersToday.filter((r) => r.teamId === teamId).length
      const distinctTeamsCount = new Set(
        sameLocationRunnersToday.map((r) => r.teamId).filter(Boolean)
      ).size
      const totalGroupCount = sameLocationRunnersToday.length

      for (const other of otherRunners) {
        const existing = otherRulesMap.get(other.userId) || new Set<string>()
        const otherTeamId = other.teamId!

        // 7-1. 같은 팀 2인 이상 동반 LSD 소급 지급
        if (otherTeamId === teamId && sameTeamCount >= 2) {
          const alreadyHasLsd = LSD_RULES.some((r) => existing.has(r))
          if (!alreadyHasLsd && (other.distance || 0) >= 10.0) {
            const lsd = getLsdBonusForDistance(other.distance || 0)
            if (lsd) {
              retroInserts.push({
                team_id: otherTeamId,
                user_id: other.userId,
                record_id: null,
                rule_type: lsd.rule_type,
                points: lsd.points * xmasMult,
                description: `${lsd.description} (동반 인증 소급)${xmasTag}`,
                earned_date: params.runDate,
              })
            }
          }
        }

        // 7-2. 5인 이상 대규모 벙 소급 지급 (+ 벙주 선인증 소급 지급)
        if (totalGroupCount >= 5 && !existing.has('GATHERING_5PLUS')) {
          retroInserts.push({
            team_id: otherTeamId,
            user_id: other.userId,
            record_id: null,
            rule_type: 'GATHERING_5PLUS',
            points: 3 * xmasMult,
            description: `🔥 5인 이상 대규모 벙 완주 (${totalGroupCount}명 모임) (+3점) (소급)${xmasTag}`,
            earned_date: params.runDate,
          })
        }
        if (totalGroupCount >= 5 && existing.has('HOST_PENDING') && !existing.has('HOST_5PLUS')) {
          retroInserts.push({
            team_id: otherTeamId,
            user_id: other.userId,
            record_id: null,
            rule_type: 'HOST_5PLUS',
            points: 2 * xmasMult,
            description: `👑 5인 이상 벙 주최 벙주 보너스 (+2점) (소급)${xmasTag}`,
            earned_date: params.runDate,
          })
        }

        // 7-3. 타 팀원과의 크로스런 소급 지급
        if (distinctTeamsCount >= 2 && !existing.has('CROSS_RUN')) {
          retroInserts.push({
            team_id: otherTeamId,
            user_id: other.userId,
            record_id: null,
            rule_type: 'CROSS_RUN',
            points: 2 * xmasMult,
            description: `타 팀원과의 크로스런 화합 보너스 (+2점) (소급)${xmasTag}`,
            earned_date: params.runDate,
          })
        }
      }

      if (retroInserts.length > 0) {
        await supabase.from('challenge_score_logs').insert(retroInserts)
      }
    }

    return points
  } catch (err) {
    // 챌린지 점수 계산 중 문제가 생겨도 본래 러닝 인증에는 지장이 없도록 함
    console.error('Challenge points auto-calc error:', err)
    return []
  }
}
