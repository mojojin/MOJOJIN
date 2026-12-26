'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { BenefitItem, BenefitType, BenefitStatus } from '@/app/benefits/BenefitsClient'

const TYPE_META: Record<BenefitType, { label: string; icon: string; badgeClass: string }> = {
  PARTNER: { label: '제휴업체', icon: '🤝', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  GROUP_BUY: { label: '공동구매', icon: '🛒', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  AFFILIATE: { label: '제휴링크', icon: '🔗', badgeClass: 'bg-purple-50 text-purple-700 border-purple-200' },
}

const CATEGORIES_BY_TYPE: Record<BenefitType, string[]> = {
  PARTNER: ['운동·피트니스', '식당·카페', '병원·재활', '뷰티·헤어', '기타'],
  GROUP_BUY: ['러닝화', '러닝의류', '보급·영양', '액세서리', '기타'],
  AFFILIATE: ['보급·영양', '러닝화', '러닝기어', '회복·케어', '기타'],
}

const BENEFITS_SQL = `CREATE TABLE IF NOT EXISTS public.crew_benefits (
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

DROP POLICY IF EXISTS "benefits_read_active" ON public.crew_benefits;
CREATE POLICY "benefits_read_active" ON public.crew_benefits
  FOR SELECT TO authenticated
  USING (is_active = true OR public.get_my_role()::text IN ('ADMIN', 'OWNER', 'STAFF'));

DROP POLICY IF EXISTS "benefits_admin_manage" ON public.crew_benefits;
CREATE POLICY "benefits_admin_manage" ON public.crew_benefits
  FOR ALL TO authenticated
  USING (public.get_my_role()::text IN ('ADMIN', 'OWNER', 'STAFF'))
  WITH CHECK (public.get_my_role()::text IN ('ADMIN', 'OWNER', 'STAFF'));

CREATE OR REPLACE FUNCTION public.increment_benefit_click(p_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.crew_benefits SET click_count = click_count + 1 WHERE id = p_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.increment_benefit_click(UUID) TO authenticated;`

interface FormState {
  type: BenefitType
  category: string
  title: string
  badge_text: string
  description: string
  image_url: string
  link_url: string
  map_url: string
  address: string
  promo_code: string
  original_price: string
  sale_price: string
  ends_at: string
  status: BenefitStatus
  is_active: boolean
  show_on_home: boolean
  sort_order: string
}

const DEFAULT_FORM: FormState = {
  type: 'PARTNER',
  category: '병원·재활',
  title: '',
  badge_text: '',
  description: '',
  image_url: '',
  link_url: '',
  map_url: '',
  address: '',
  promo_code: '',
  original_price: '',
  sale_price: '',
  ends_at: '',
  status: 'ACTIVE',
  is_active: true,
  show_on_home: false,
  sort_order: '0',
}

export default function BenefitsManager() {
  const supabase = createClient() as any
  const [items, setItems] = useState<BenefitItem[]>([])
  const [loading, setLoading] = useState(true)
  const [tableMissing, setTableMissing] = useState(false)
  const [filterType, setFilterType] = useState<'ALL' | BenefitType>('ALL')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(DEFAULT_FORM)
  const [saving, setSaving] = useState(false)

  const fetchItems = useCallback(async () => {
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('crew_benefits')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false })

      if (error) {
        if (error.code === '42P01' || String(error.message || '').includes('crew_benefits')) {
          setTableMissing(true)
          setItems([])
        } else {
          throw error
        }
      } else {
        setTableMissing(false)
        setItems((data || []) as BenefitItem[])
      }
    } catch {
      setTableMissing(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchItems()
  }, [fetchItems])

  const openCreate = (presetType?: BenefitType) => {
    const t = presetType || 'PARTNER'
    setEditingId(null)
    setForm({
      ...DEFAULT_FORM,
      type: t,
      category: CATEGORIES_BY_TYPE[t][0],
    })
    setIsFormOpen(true)
  }

  const openEdit = (item: BenefitItem) => {
    setEditingId(item.id)
    setForm({
      type: item.type,
      category: item.category || '기타',
      title: item.title || '',
      badge_text: item.badge_text || '',
      description: item.description || '',
      image_url: item.image_url || '',
      link_url: item.link_url || '',
      map_url: item.map_url || '',
      address: item.address || '',
      promo_code: item.promo_code || '',
      original_price: item.original_price ? String(item.original_price) : '',
      sale_price: item.sale_price ? String(item.sale_price) : '',
      ends_at: item.ends_at || '',
      status: item.status || 'ACTIVE',
      is_active: item.is_active,
      show_on_home: item.show_on_home,
      sort_order: String(item.sort_order ?? 0),
    })
    setIsFormOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.title.trim()) {
      alert('업체명 또는 상품명을 입력해 주세요.')
      return
    }
    setSaving(true)
    try {
      const payload = {
        type: form.type,
        category: form.category || '기타',
        title: form.title.trim(),
        badge_text: form.badge_text.trim() || null,
        description: form.description.trim() || null,
        image_url: form.image_url.trim() || null,
        link_url: form.link_url.trim() || null,
        map_url: form.map_url.trim() || null,
        address: form.address.trim() || null,
        promo_code: form.promo_code.trim() || null,
        original_price: form.original_price ? parseInt(form.original_price, 10) : null,
        sale_price: form.sale_price ? parseInt(form.sale_price, 10) : null,
        ends_at: form.ends_at || null,
        status: form.status,
        is_active: form.is_active,
        show_on_home: form.show_on_home,
        sort_order: parseInt(form.sort_order || '0', 10) || 0,
        updated_at: new Date().toISOString(),
      }

      if (editingId) {
        const { error } = await supabase.from('crew_benefits').update(payload).eq('id', editingId)
        if (error) throw error
      } else {
        const { error } = await supabase.from('crew_benefits').insert(payload)
        if (error) throw error
      }

      setIsFormOpen(false)
      await fetchItems()
    } catch (err: any) {
      alert('저장 실패: ' + (err?.message || 'Supabase에 benefits.sql이 실행되었는지 확인해 주세요.'))
    } finally {
      setSaving(false)
    }
  }

  const toggleField = async (item: BenefitItem, field: 'is_active' | 'show_on_home') => {
    try {
      const { error } = await supabase
        .from('crew_benefits')
        .update({ [field]: !item[field], updated_at: new Date().toISOString() })
        .eq('id', item.id)
      if (error) throw error
      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, [field]: !item[field] } : i))
      )
    } catch (err: any) {
      alert('변경 실패: ' + (err?.message || '오류가 발생했습니다.'))
    }
  }

  const handleDelete = async (item: BenefitItem) => {
    if (!confirm(`"${item.title}" 항목을 정말 삭제하시겠습니까?`)) return
    try {
      const { error } = await supabase.from('crew_benefits').delete().eq('id', item.id)
      if (error) throw error
      setItems((prev) => prev.filter((i) => i.id !== item.id))
    } catch (err: any) {
      alert('삭제 실패: ' + (err?.message || '오류가 발생했습니다.'))
    }
  }

  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(BENEFITS_SQL)
      alert('✅ benefits.sql이 복사되었습니다! Supabase SQL Editor에 붙여넣고 Run을 눌러주세요.')
    } catch {
      alert('복사 실패. supabase/benefits.sql 파일을 열어 복사해 주세요.')
    }
  }

  const visibleItems =
    filterType === 'ALL' ? items : items.filter((i) => i.type === filterType)
  const totalClicks = items.reduce((sum, i) => sum + (i.click_count || 0), 0)

  return (
    <div className="space-y-5">
      {/* 상단 요약 카드 */}
      <div className="rounded-2xl bg-gray-50 border border-gray-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-gray-950 flex items-center gap-1.5">
            <span>🎁</span> 제휴업체 · 공동구매 · 제휴링크 관리
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            하단 탭 <strong>[혜택]</strong>에 노출되는 제휴·공구·추천링크를 등록하고 클릭 통계를 확인합니다.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={copySql}
            className="px-3 py-2 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-100 active:scale-95 transition"
          >
            📋 DB SQL 복사
          </button>
          <button
            type="button"
            onClick={() => openCreate(filterType === 'ALL' ? 'PARTNER' : filterType)}
            className="px-4 py-2 rounded-xl bg-[#CCFF00] border border-[#b8e600] text-xs font-extrabold text-gray-950 hover:bg-[#b8e600] active:scale-95 transition shadow-xs"
          >
            + 새 혜택 등록
          </button>
        </div>
      </div>

      {/* 테이블 미생성 안내 */}
      {tableMissing && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-2">
          <div className="text-xs font-extrabold text-amber-950">
            ⚠️ 아직 Supabase에 `crew_benefits` 테이블이 생성되지 않았습니다.
          </div>
          <p className="text-xs text-amber-800 leading-relaxed">
            우측 상단 <strong>[📋 DB SQL 복사]</strong> 버튼을 누른 뒤 Supabase SQL Editor에서 1회만 실행하시면 바로 제휴업체·공동구매·제휴링크 등록이 가능합니다!
          </p>
        </div>
      )}

      {/* 통계 & 필터 바 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['ALL', 'PARTNER', 'GROUP_BUY', 'AFFILIATE'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                filterType === t
                  ? 'bg-gray-950 text-white border-gray-950'
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {t === 'ALL'
                ? `전체 (${items.length})`
                : `${TYPE_META[t].icon} ${TYPE_META[t].label} (${items.filter((i) => i.type === t).length})`}
            </button>
          ))}
        </div>
        <div className="text-xs font-bold text-gray-500">
          누적 클릭수: <span className="text-gray-950 font-black">{totalClicks.toLocaleString()}회</span>
        </div>
      </div>

      {/* 등록 / 수정 폼 */}
      {isFormOpen && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl bg-white border-2 border-gray-900 p-5 space-y-4 shadow-md"
        >
          <div className="flex items-center justify-between border-b border-gray-100 pb-3">
            <h3 className="text-sm font-extrabold text-gray-950">
              {editingId ? '혜택 항목 수정' : '새 혜택 항목 등록'}
            </h3>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="text-xs font-bold text-gray-400 hover:text-gray-800"
            >
              닫기 ✕
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-gray-600 mb-1">유형 *</label>
              <select
                value={form.type}
                onChange={(e) => {
                  const nextType = e.target.value as BenefitType
                  setForm({
                    ...form,
                    type: nextType,
                    category: CATEGORIES_BY_TYPE[nextType][0],
                  })
                }}
                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-bold text-gray-900"
              >
                <option value="PARTNER">🤝 제휴업체</option>
                <option value="GROUP_BUY">🛒 공동구매</option>
                <option value="AFFILIATE">🔗 제휴링크</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-600 mb-1">카테고리</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-bold text-gray-900"
              >
                {CATEGORIES_BY_TYPE[form.type].map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-gray-600 mb-1">
                업체명 / 상품명 *
              </label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="예: 광교 OO정형외과 / 에너지젤 SRC 특가 공구"
                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-bold text-gray-900"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-600 mb-1">
                강조 혜택 배지 (선택)
              </label>
              <input
                type="text"
                value={form.badge_text}
                onChange={(e) => setForm({ ...form, badge_text: e.target.value })}
                placeholder="예: 정회원 15% 할인 / 크루장 추천"
                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-900"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-600 mb-1">
                할인코드 (원클릭 복사, 선택)
              </label>
              <input
                type="text"
                value={form.promo_code}
                onChange={(e) => setForm({ ...form, promo_code: e.target.value })}
                placeholder="예: SRC2026"
                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-mono text-gray-900"
              />
            </div>

            {form.type === 'GROUP_BUY' && (
              <>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">정가 (원)</label>
                  <input
                    type="number"
                    value={form.original_price}
                    onChange={(e) => setForm({ ...form, original_price: e.target.value })}
                    placeholder="예: 35000"
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">
                    SRC 공구가 (원)
                  </label>
                  <input
                    type="number"
                    value={form.sale_price}
                    onChange={(e) => setForm({ ...form, sale_price: e.target.value })}
                    placeholder="예: 24000"
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">마감일</label>
                  <input
                    type="date"
                    value={form.ends_at}
                    onChange={(e) => setForm({ ...form, ends_at: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">진행 상태</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as BenefitStatus })}
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-bold text-gray-900"
                  >
                    <option value="ACTIVE">🔥 진행중</option>
                    <option value="UPCOMING">⏰ 오픈 예정</option>
                    <option value="CLOSED">마감</option>
                  </select>
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-gray-600 mb-1">
                외부 링크 URL (스토어 / 네이버폼 / 제휴링크)
              </label>
              <input
                type="url"
                value={form.link_url}
                onChange={(e) => setForm({ ...form, link_url: e.target.value })}
                placeholder="https://..."
                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-900"
              />
            </div>

            {form.type === 'PARTNER' && (
              <>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">매장 주소</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="예: 수원시 영통구 광교중앙로 ..."
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">
                    지도 링크 (네이버지도/카카오맵)
                  </label>
                  <input
                    type="url"
                    value={form.map_url}
                    onChange={(e) => setForm({ ...form, map_url: e.target.value })}
                    placeholder="https://naver.me/..."
                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-900"
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-gray-600 mb-1">
                썸네일 이미지 URL (선택)
              </label>
              <input
                type="url"
                value={form.image_url}
                onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                placeholder="https://..."
                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-gray-600 mb-1">
                상세 설명 / 이용 방법
              </label>
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="예: 방문 시 앱 정회원 패스를 제시하면 도수치료/음료 15% 할인 적용됩니다."
                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-900"
              />
            </div>

            <div className="flex items-center gap-4 sm:col-span-2 pt-1 flex-wrap">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="rounded"
                />
                회원 화면 노출 (ON)
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.show_on_home}
                  onChange={(e) => setForm({ ...form, show_on_home: e.target.checked })}
                  className="rounded"
                />
                홈 화면 상단 슬림 배너 노출
              </label>
              <div className="flex items-center gap-1.5 ml-auto">
                <span className="text-[11px] font-bold text-gray-500">정렬순서</span>
                <input
                  type="number"
                  value={form.sort_order}
                  onChange={(e) => setForm({ ...form, sort_order: e.target.value })}
                  className="w-16 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-xs font-bold text-center"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-4 py-2 rounded-xl bg-gray-100 text-xs font-bold text-gray-600"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-gray-950 text-[#CCFF00] text-xs font-extrabold disabled:opacity-50"
            >
              {saving ? '저장 중...' : editingId ? '수정 저장' : '등록하기'}
            </button>
          </div>
        </form>
      )}

      {/* 목록 */}
      {loading ? (
        <div className="py-12 text-center text-xs text-gray-400">불러오는 중...</div>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 py-12 text-center text-xs text-gray-400">
          등록된 항목이 없습니다. 우측 상단 <strong>[+ 새 혜택 등록]</strong> 버튼으로 추가해 보세요!
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleItems.map((item) => {
            const meta = TYPE_META[item.type]
            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  item.is_active ? 'border-gray-200' : 'border-gray-100 opacity-60'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${meta.badgeClass}`}>
                      {meta.icon} {meta.label}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-gray-100 text-[10px] font-bold text-gray-600">
                      {item.category}
                    </span>
                    {item.badge_text && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[10px] font-extrabold text-emerald-700">
                        {item.badge_text}
                      </span>
                    )}
                    {item.show_on_home && (
                      <span className="px-2 py-0.5 rounded-md bg-gray-900 text-[#CCFF00] text-[10px] font-black">
                        홈 배너 ON
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-extrabold text-gray-950 truncate">{item.title}</div>
                  <div className="text-[11px] text-gray-500 flex items-center gap-3 flex-wrap">
                    <span>👆 클릭 {item.click_count || 0}회</span>
                    {item.promo_code && <span>🏷️ 코드: {item.promo_code}</span>}
                    {item.ends_at && <span>📅 마감: {item.ends_at}</span>}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => toggleField(item, 'show_on_home')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
                      item.show_on_home
                        ? 'bg-gray-950 text-[#CCFF00] border-gray-950'
                        : 'bg-gray-50 text-gray-600 border-gray-200'
                    }`}
                  >
                    홈배너
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleField(item, 'is_active')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
                      item.is_active
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-gray-100 text-gray-500 border-gray-200'
                    }`}
                  >
                    {item.is_active ? '노출중' : '숨김'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-800 text-[11px] font-bold"
                  >
                    수정
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-[11px] font-bold"
                  >
                    삭제
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
