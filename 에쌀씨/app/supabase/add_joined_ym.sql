-- =========================================================
-- 크루 가입년월(joined_ym) 컬럼 추가 (예: '2024-05')
-- Supabase SQL Editor 에 붙여넣고 Run 해주세요.
-- =========================================================
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS joined_ym TEXT;
