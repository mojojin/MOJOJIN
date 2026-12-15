'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

const mainTabs = [
  { href: '/dashboard', label: '홈', icon: (active: boolean) => (
    <svg className={`w-5 h-5 ${active ? 'text-gray-955' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.5 : 1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
    </svg>
  )},
  { href: '/my-records', label: '내 기록', icon: (active: boolean) => (
    <svg className={`w-5 h-5 ${active ? 'text-gray-955' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.5 : 1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
    </svg>
  )},
  { href: '/marathons', label: '마라톤', icon: (active: boolean) => (
    <svg className={`w-5 h-5 ${active ? 'text-gray-955' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.5 : 1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
    </svg>
  )},
  { href: '/expenses', label: '회비', icon: (active: boolean) => (
    <svg className={`w-5 h-5 ${active ? 'text-gray-955' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.5 : 1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  )},
  { href: '/benefits', label: '혜택', icon: (active: boolean) => (
    <svg className={`w-5 h-5 ${active ? 'text-gray-955' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.5 : 1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
    </svg>
  )},
]

function BottomTabBar() {
  const pathname = usePathname()

  // 로그인 페이지, 랜딩 페이지, 관리자 화면 등에는 탭바를 노출하지 않음
  if (!pathname || pathname === '/' || pathname.startsWith('/auth') || pathname.startsWith('/admin')) {
    return null
  }

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-gray-100 safe-area-bottom shadow-[0_-2px_10px_rgba(0,0,0,0.03)]">
      <div className="max-w-lg mx-auto flex items-stretch h-[60px]">
        {mainTabs.map(tab => {
          const isActive = pathname === tab.href || (tab.href !== '/' && pathname.startsWith(tab.href + '/'))
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 ${
                isActive ? 'text-gray-955 font-bold' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              {tab.icon(isActive)}
              <span className={`text-[9px] mt-0.5 ${isActive ? 'font-bold text-gray-955' : 'font-semibold text-gray-450'}`}>
                {tab.label}
              </span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

export default React.memo(BottomTabBar)
