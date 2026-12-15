-- ================================================================
-- 수원러닝크루(SRC) 제휴업체 · 공동구매 · 제휴링크 통합 테이블
-- 실행 위치: Supabase SQL Editor
-- ================================================================

CREATE TABLE IF NOT EXISTS public.crew_benefits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('PARTNER', 'GROUP_BUY', 'AFFILIATE')),
  category TEXT NOT NULL DEFAULT '기타',
  title TEXT NOT NULL,
  badge_text TEXT,
  description TEXT,
  image_url TEXT,
  link_url TEXT,
  map_url TEXT,
  address TEXT,
  promo_code TEXT,
  original_price INTEGER,
  sale_price INTEGER,
  starts_at DATE,
  ends_at DATE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'UPCOMING', 'CLOSED')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  show_on_home BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  click_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crew_benefits_type_active
  ON public.crew_benefits (type, is_active, sort_order, created_at DESC);

ALTER TABLE public.crew_benefits ENABLE ROW LEVEL SECURITY;

-- 인증된 회원은 활성화된 혜택 조회 가능
DROP POLICY IF EXISTS "benefits_read_active" ON public.crew_benefits;
CREATE POLICY "benefits_read_active" ON public.crew_benefits
  FOR SELECT TO authenticated
  USING (
    is_active = true
    OR public.get_my_role()::text IN ('ADMIN', 'OWNER', 'STAFF')
  );

-- 관리자(ADMIN, OWNER, STAFF)는 전체 등록/수정/삭제 가능
DROP POLICY IF EXISTS "benefits_admin_manage" ON public.crew_benefits;
CREATE POLICY "benefits_admin_manage" ON public.crew_benefits
  FOR ALL TO authenticated
  USING (public.get_my_role()::text IN ('ADMIN', 'OWNER', 'STAFF'))
  WITH CHECK (public.get_my_role()::text IN ('ADMIN', 'OWNER', 'STAFF'));

-- 회원 클릭 수 안전 증가 RPC (일반 회원 UPDATE 권한 없이 안전하게 카운팅)
CREATE OR REPLACE FUNCTION public.increment_benefit_click(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.crew_benefits
  SET click_count = click_count + 1
  WHERE id = p_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_benefit_click(UUID) TO authenticated;
