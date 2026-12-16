/**
 * 12월 원팀 챌린지 점수 계산 엔진 (최종 확정 룰 - 2026.12.01 개막)
 *
 * 1. 완주 및 벙 최소 기준: 무조건 3.0km 이상이어야 모든 인증 및 점수 인정
 * 2. 개인 기본 출석 (1인 1일 최대 3점 캡 / 에이스 독식 차단):
 *    - 3.0 ~ 4.9km: 출석점수 +1점 (총 1점)
 *    - 5.0km 이상: 출석점수 +1점 + 거리상한캡 +2점 (총 3점)
 * 3. ⚡ 팀 LSD 장거리 훈련 보너스 (2인 이상 같은 팀원과 같은 날짜+같은 장소 동반 인증 시에만 지급!):
 *    - 10km 이상: +3점
 *    - 15km 이상: +5점
 *    - 20km 이상 (하프): +8점
 *    - 25km 이상 (초장거리): +12점
 * 4. 🥇 공식 정기런 참석: +5점
 * 5. 🔥 5인 이상 대규모 벙 (3km 이상): +3점 & 벙주: +2점
 * 6. 🌅 새벽런 (05:00~08:30): +1점
 * 7. 🤝 타 팀원과의 크로스런: +2점
 * 8. 👑 팀 완전체(100%) 동반런: 대회 최고점 +100점 (대회 중 1회)
 * 9. 🥇 정기런 6회 이상 개근 보너스: 멤버당 +20점
 * 10. 🔥 하드캐리 (31일 매일 3km): 멤버당 +20점
 * 11. 🃏 히든 카드 (전원 3회 이상): 단일 최고점 × 3배
 */

export interface PointRuleResult {
  rule_type: string
  points: number
  description: string
}

export interface SameLocationRunner {
  userId: string
  teamId?: string
  distance?: number
}

export interface RunValidationContext {
  userId: string
  userTeamId?: string
  distance: number
  runDate: string // YYYY-MM-DD
  runTime?: string // HH:mm:ss
  locationId?: string
  isScheduledRun?: boolean // 정기런 여부
  isHost?: boolean // 벙 개설자(호스트) 여부
  sameLocationRunnersToday?: SameLocationRunner[]
  alreadyAwardedRulesToday?: string[] // 오늘 이미 적립된 rule_type 목록 (중복 방지)
  alreadyScoredToday?: boolean // 하위 호환용
  alreadyHasPerfectRun?: boolean // 대회 기간 중 이미 완전체(+60) 획득 여부
  alreadyHasSecret16k?: boolean // 창단일 16km 시크릿 미션 본인 기수령 여부
  teamSecret16kCount?: number // 우리 팀의 창단일 16km 시크릿 미션 누적 인원 (최대 7명)
  claimedLuckyDistances?: string[] // 전체 크루에서 이미 선착순 마감된 럭키 거리 키 목록 (예: ['3.7', '10'])
  userAlreadyWonLucky?: boolean // 본인이 이미 럭키 거리 보너스를 1회 이상 당첨받았는지 여부
  myTeamMemberIds?: string[]
}

/**
 * 🍀 럭키 거리 히든 보너스 숫자 목록 (각 거리당 전체 크루 선착순 1명, +5점)
 */
export const LUCKY_DISTANCES: number[] = [
  3.17, // SRC 창단일 3/17
  3.7,
  4.2,  // 마라톤 42.195
  5,
  6.6,
  7.7,
  7.77,
  8,
  9,
  10,
  11,
  12.12,
  12.25, // 크리스마스
  15,
  17,
  21,
]

export function matchLuckyDistance(distance: number): string | null {
  const rounded = Math.round(distance * 100) / 100
  for (const target of LUCKY_DISTANCES) {
    if (Math.abs(rounded - target) < 0.001) {
      return String(target)
    }
  }
  return null
}

/**
 * 📸 팀 소개 인스타 미션 기간별 차등 점수 계산
 * - 1차 (12/01 ~ 12/06): 1인당 +10점
 * - 2차 (12/07 ~ 12/13): 1인당 +5점
 * - 12/14 이후: 마감 (0점)
 */
export function getInstaMissionPoints(dateStr: string): number {
  if (!dateStr) return 0
  if (dateStr >= '2026-12-01' && dateStr <= '2026-12-06') return 10
  if (dateStr >= '2026-12-07' && dateStr <= '2026-12-13') return 5
  return 0
}

/**
 * 거리에 따른 LSD 보너스 룰 반환 (2인 이상 같은 팀원 동반 시에만 호출)
 */
export function getLsdBonusForDistance(distance: number): PointRuleResult | null {
  if (distance >= 25.0) {
    return {
      rule_type: 'LSD_25K',
      points: 12,
      description: '⚡ 팀 25km 초장거리 LSD 동반 완주 (+12점)',
    }
  }
  if (distance >= 20.0) {
    return {
      rule_type: 'LSD_20K',
      points: 8,
      description: '⚡ 팀 20km 하프 LSD 동반 완주 (+8점)',
    }
  }
  if (distance >= 15.0) {
    return {
      rule_type: 'LSD_15K',
      points: 5,
      description: '⚡ 팀 15km 중장거리 LSD 동반 완주 (+5점)',
    }
  }
  if (distance >= 10.0) {
    return {
      rule_type: 'LSD_10K',
      points: 3,
      description: '⚡ 팀 10km 장거리 LSD 동반 완주 (+3점)',
    }
  }
  return null
}

/**
 * 🎄 [크리스마스 특별 이벤트] 2026-12-25 당일 인증 시 획득 점수 ×2배 적용
 */
export function isChristmasBonusDate(runDate: string): boolean {
  return runDate === '2026-12-25'
}

function applyChristmasMultiplier(
  results: PointRuleResult[],
  runDate: string
): PointRuleResult[] {
  if (!isChristmasBonusDate(runDate)) return results
  return results.map((r) => ({
    ...r,
    points: r.points * 2,
    description: `${r.description} [🎄 크리스마스 ×2]`,
  }))
}

export function evaluateRunningPoints(ctx: RunValidationContext): PointRuleResult[] {
  const results: PointRuleResult[] = []

  // 1. [원칙] 모든 러닝 완주 및 벙 인정 기준은 3.0km 이상!
  if (!Number.isFinite(ctx.distance) || ctx.distance < 3.0) {
    return results
  }

  const awarded = new Set<string>(ctx.alreadyAwardedRulesToday || [])
  if (ctx.alreadyScoredToday) {
    awarded.add('BASE_RUN')
    awarded.add('DISTANCE_CAP')
  }

  // 2. 개인 기본 출석 & 거리 상한 캡 (1인 1일 최대 3점: 출석 1점 + 5km 이상 캡 2점)
  if (!awarded.has('BASE_RUN')) {
    results.push({
      rule_type: 'BASE_RUN',
      points: 1,
      description: '기본 출석런 3km 이상 (+1점)',
    })
  }
  if (ctx.distance >= 5.0 && !awarded.has('DISTANCE_CAP')) {
    results.push({
      rule_type: 'DISTANCE_CAP',
      points: 2,
      description: '개인 거리 상한 캡 5km 이상 (+2점)',
    })
  }

  // 2-1. 🎂 [깜짝 시크릿 퀴즈 미션] SRC 창단일(20210317 -> 합 16) 16km 이상 완주 (+5점)
  // 기간: 2026-12-10 ~ 2026-12-17 (1주일) / 개인런·정기런 모두 인정 / 1인 1회 / 팀 최대 7명(+35점 캡)
  if (
    ctx.runDate >= '2026-12-10' &&
    ctx.runDate <= '2026-12-17' &&
    ctx.distance >= 16.0 &&
    !ctx.alreadyHasSecret16k &&
    !awarded.has('SECRET_16K') &&
    (ctx.teamSecret16kCount ?? 0) < 7
  ) {
    results.push({
      rule_type: 'SECRET_16K',
      points: 5,
      description: '🎂 창단일 시크릿 미션 16km 완주 (+5점)',
    })
  }

  // 2-2. 🍀 [깜짝 럭키 거리 히든 보너스] 특정 거리 정확 입력 시 선착순 1명 (+5점)
  // 기간: 2026-12-10 ~ 2026-12-31 / 각 거리당 전체 크루 선착순 1명 마감 / 1인 1회 한정
  if (
    ctx.runDate >= '2026-12-10' &&
    ctx.runDate <= '2026-12-31' &&
    !ctx.userAlreadyWonLucky
  ) {
    const matchedKey = matchLuckyDistance(ctx.distance)
    if (matchedKey) {
      const ruleKey = `LUCKY_DIST_${matchedKey}`
      const claimedSet = new Set(ctx.claimedLuckyDistances || [])
      if (!claimedSet.has(matchedKey) && !awarded.has(ruleKey)) {
        results.push({
          rule_type: ruleKey,
          points: 5,
          description: `🍀 럭키 거리(${matchedKey}km) 선착순 1등 깜짝 당첨! (+5점)`,
        })
      }
    }
  }

  // [핵심 방어] 개인런(PERSONAL)은 혼자 뛴 기록이므로 단체/벙/화합/팀LSD/완전체 보너스를 절대 부여하지 않음!
  if (!ctx.isScheduledRun) {
    return applyChristmasMultiplier(results, ctx.runDate)
  }

  // 4. 🥇 정기런(벙) 참석 보너스 (+5점, 당일 1회)
  if (!awarded.has('REGULAR_RUN')) {
    results.push({
      rule_type: 'REGULAR_RUN',
      points: 5,
      description: '🥇 SRC 공식 정기런/벙 참여 보너스 (+5점)',
    })
  }

  // 유효한 동일 장소 모임(REGULAR) 러너 목록 (3km 이상만 인정)
  const validSameLocRunners = (ctx.sameLocationRunnersToday || []).filter(
    (r) => r.distance === undefined || r.distance >= 3.0
  )

  // 5. 🔥 5인 이상 대규모 벙 동반런 (+3점) - 기준 3.0km 이상, 당일 1회
  const groupCount = validSameLocRunners.length
  if (groupCount >= 5 && !awarded.has('GATHERING_5PLUS')) {
    results.push({
      rule_type: 'GATHERING_5PLUS',
      points: 3,
      description: `🔥 5인 이상 대규모 벙 완주 (${groupCount}명 모임) (+3점)`,
    })
  }

  // 6. 5인 이상 벙 주최자(벙주) 리더 보너스 (+2점, 당일 1회)
  if (ctx.isHost && groupCount >= 5 && !awarded.has('HOST_5PLUS')) {
    results.push({
      rule_type: 'HOST_5PLUS',
      points: 2,
      description: '👑 5인 이상 벙 주최 벙주 보너스 (+2점)',
    })
  }

  // 7. ⚡ 팀 LSD 장거리 훈련 보너스 (2인 이상 같은 팀원이 같은 날짜+같은 장소 동반 인증 시에만 지급!)
  const sameTeamAtLocation = ctx.userTeamId
    ? validSameLocRunners.filter((r) => r.teamId === ctx.userTeamId)
    : []
  const hasTeammateAtSameLocation = sameTeamAtLocation.length >= 2

  const hasAnyLsdToday =
    awarded.has('LSD_10K') ||
    awarded.has('LSD_15K') ||
    awarded.has('LSD_20K') ||
    awarded.has('LSD_25K')

  if (hasTeammateAtSameLocation && !hasAnyLsdToday) {
    const lsdBonus = getLsdBonusForDistance(ctx.distance)
    if (lsdBonus) {
      results.push(lsdBonus)
    }
  }

  // 8. 크로스 런 (타 팀원과의 동반런) (+2점, 당일 1회)
  if (validSameLocRunners.length >= 2 && !awarded.has('CROSS_RUN')) {
    const distinctTeams = new Set(
      validSameLocRunners
        .map((r) => r.teamId)
        .filter((t): t is string => Boolean(t))
    )
    if (distinctTeams.size >= 2) {
      results.push({
        rule_type: 'CROSS_RUN',
        points: 2,
        description: '타 팀원과의 크로스런 화합 보너스 (+2점)',
      })
    }
  }

  // 9. 👑 팀 완전체(100%) 동반런 (대회 최고점 +100점, 대회 중 팀당 1회, 2인 이상 팀 기준)
  if (
    !ctx.alreadyHasPerfectRun &&
    ctx.myTeamMemberIds &&
    ctx.myTeamMemberIds.length >= 2 &&
    validSameLocRunners.length > 0
  ) {
    const presentUserIds = new Set(validSameLocRunners.map((r) => r.userId))
    const isAllPresent = ctx.myTeamMemberIds.every((id) => presentUserIds.has(id))
    if (isAllPresent) {
      results.push({
        rule_type: 'PERFECT_RUN',
        points: 100,
        description: '👑 팀 완전체(100%) 동반런 대회 최고점 치트키 (+100점)',
      })
    }
  }

  return applyChristmasMultiplier(results, ctx.runDate)
}

/**
 * 🥇 [정기런 6회 이상 참여 기준 필터링 보너스]
 * 12월 중 공식 정기런을 6회 이상 참여한 멤버가 있을 경우,
 * 그 멤버가 속한 팀에 대형 개근 보너스 (+20점/인당)를 부여합니다.
 */
export function calculateRegularRunAttendanceBonus(
  memberScheduledRunCounts: Record<string, number>
): { qualifiedCount: number; bonusPoints: number } {
  let count = 0
  Object.values(memberScheduledRunCounts).forEach((attended) => {
    if (attended >= 6) {
      count++
    }
  })

  return {
    qualifiedCount: count,
    bonusPoints: count * 20,
  }
}

/**
 * 🔥 [하드캐리 보너스]
 * 한 달(31일) 동안 '하루도 빠짐없이 매일매일 3km 이상' 달린 철인 멤버 배출 시,
 * 팀 완전체런(60점)의 1/3인 대형 보너스 (+20점/인당)를 팀에 추가 부여합니다.
 */
export function calculateHardCarryBonus(
  memberDailyActiveDays: Record<string, number>
): { hardCarryCount: number; bonusPoints: number } {
  let count = 0
  Object.values(memberDailyActiveDays).forEach((days) => {
    if (days >= 31) {
      count++
    }
  })

  return {
    hardCarryCount: count,
    bonusPoints: count * 20,
  }
}

/**
 * 🔓 [해금 보너스 시스템] 공지 기준 (③ 올클리어 > ① 전원 벙 3회 > ② 전원 인스타)
 * - 벙 참여 중심 밸런스 (SNS 미사용 팀원 불이익 최소화)
 * - ② 전원 인스타 팀 소개 완료: +30점 (INSTA_ALL_BONUS, 달성 시 즉시 적립)
 * - ① 전원 정기런(벙) 3회 이상 완료: +150점 (핵심 메인 해금 보너스!)
 * - ③ ① + ② 올클리어 (모두 달성): +50점 추가 (30 + 150 + 50 = 총 230점)
 * - 👑 별도 빅보너스: 팀 완전체(100%) 동반런(+100점) 달성 + ① 해금 시 ×3배(+200점 추가 → 총 300점)
 */
export const UNLOCK_ALL_3RUNS_BONUS = 150
export const UNLOCK_ALL_CLEAR_BONUS = 50

export function checkHiddenCardBonus(
  teamMemberCount: number,
  memberRunCounts: Record<string, number>,
  currentScoreLogs: { points: number; rule_type: string }[]
): {
  isEligible: boolean
  bonusPoints: number
  hasInstaAll: boolean
  hasPerfectRun: boolean
  hasAllClear: boolean
  all3RunsBonusPoints: number
  allClearBonusPoints: number
  perfectRunBonusPoints: number
} {
  const instaLog = currentScoreLogs.find(
    (l) => l.rule_type === 'INSTA_ALL_BONUS' && (l.points || 0) > 0
  )
  const perfectLog = currentScoreLogs.find(
    (l) => l.rule_type === 'PERFECT_RUN' && (l.points || 0) > 0
  )
  const hasInstaAll = Boolean(instaLog)
  const hasPerfectRun = Boolean(perfectLog)

  const baseEmpty = {
    isEligible: false,
    bonusPoints: 0,
    hasInstaAll,
    hasPerfectRun,
    hasAllClear: false,
    all3RunsBonusPoints: 0,
    allClearBonusPoints: 0,
    perfectRunBonusPoints: 0,
  }

  if (teamMemberCount <= 0) {
    return baseEmpty
  }
  const activeRunnerIds = Object.keys(memberRunCounts)
  if (activeRunnerIds.length < teamMemberCount) {
    return baseEmpty
  }

  const allAtLeastThree = activeRunnerIds.every((uid) => (memberRunCounts[uid] || 0) >= 3)
  if (!allAtLeastThree) {
    return baseEmpty
  }

  const all3RunsBonusPoints = UNLOCK_ALL_3RUNS_BONUS
  const hasAllClear = hasInstaAll
  const allClearBonusPoints = hasAllClear ? UNLOCK_ALL_CLEAR_BONUS : 0
  const perfectRunBonusPoints = hasPerfectRun ? (perfectLog?.points || 100) * 2 : 0
  const bonusPoints = all3RunsBonusPoints + allClearBonusPoints + perfectRunBonusPoints

  return {
    isEligible: true,
    bonusPoints,
    hasInstaAll,
    hasPerfectRun,
    hasAllClear,
    all3RunsBonusPoints,
    allClearBonusPoints,
    perfectRunBonusPoints,
  }
}
