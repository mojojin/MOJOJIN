import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import BenefitsClient, { type BenefitItem } from './BenefitsClient'

export const dynamic = 'force-dynamic'

export default async function BenefitsPage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/')

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, nickname, role, joined_ym, is_active')
    .eq('id', user.id)
    .single()

  if (!profile) redirect('/')
  const prof = profile as {
    id: string
    nickname: string
    role: string
    joined_ym?: string | null
    is_active?: boolean
  }
  if (prof.role === 'WAITING' || prof.is_active === false) {
    redirect('/auth/waiting')
  }

  // 아직 crew_benefits 테이블이 생성되지 않은 상태에서도 오류 없이 안전하게 빈 목록으로 렌더링
  let items: BenefitItem[] = []
  try {
    const { data, error } = await (supabase as any)
      .from('crew_benefits')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })

    if (!error && Array.isArray(data)) {
      items = data as BenefitItem[]
    }
  } catch {
    items = []
  }

  return (
    <BenefitsClient
      initialItems={items}
      userProfile={{
        nickname: prof.nickname,
        role: prof.role,
        joinedYm: prof.joined_ym || null,
      }}
    />
  )
}
