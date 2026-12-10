"use client";

import { useEffect, useState, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { type Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { ChecklistsTab } from "./ChecklistsTab";
import { ResponsesTab } from "./ResponsesTab";
import { ApprovalsTab } from "./ApprovalsTab";
import { DepartmentsTab } from "./DepartmentsTab";
import { SettingsTab } from "./SettingsTab";

type Tab = "checklists" | "responses" | "approvals" | "departments" | "settings";

type UserContext = {
  email: string;
  isMainAdmin: boolean;
  workspaceId: string;
  workspaceSlug: string;
  workspaceName: string;
  assignedChecklists: number[];
};

// ─── Auth wrapper ────────────────────────────────────────────────────────────
export default function AdminDashboardWrapper() {
  const [session, setSession] = useState<Session | null>(null);
  const [userCtx, setUserCtx] = useState<UserContext | null>(null); // null = not yet loaded or auth failed
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) { window.location.href = "/admin/login"; return; }
      setSession(data.session);
      const ctx = await fetchUserContext();
      if (!ctx) { window.location.href = "/admin/login"; return; }
      setUserCtx(ctx);
      setBooting(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) { window.location.href = "/admin/login"; return; }
      setSession(session);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  if (booting) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 text-base text-slate-500">
      読み込み中…
    </div>
  );
  if (!session?.user?.email || !userCtx) return null;
  return <AdminDashboard userCtx={userCtx} />;
}

async function fetchUserContext(): Promise<UserContext | null> {
  try {
    const res = await fetch("/api/auth/me");
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ─── Shell ───────────────────────────────────────────────────────────────────
function AdminDashboard({ userCtx }: { userCtx: UserContext }) {
  const { isMainAdmin } = userCtx;
  const searchParams = useSearchParams();

  const allTabs: { key: Tab; label: string; mainAdminOnly: boolean }[] = [
    { key: "checklists",  label: "チェックリスト", mainAdminOnly: false },
    { key: "responses",   label: "回答一覧",        mainAdminOnly: false },
    { key: "approvals",   label: "承認",            mainAdminOnly: false },
    { key: "departments", label: "部署",            mainAdminOnly: true  },
    { key: "settings",    label: "設定",            mainAdminOnly: true  },
  ];

  const visibleTabs = allTabs.filter(t => isMainAdmin || !t.mainAdminOnly);

  const tabFromUrl = searchParams.get("tab") as Tab | null;
  const initialTab = (tabFromUrl && visibleTabs.some(t => t.key === tabFromUrl))
    ? tabFromUrl
    : (visibleTabs[0]?.key ?? "responses");

  const [tab, setTab] = useState<Tab>(initialTab);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Track breakpoint
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const handler = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches);
      if (!e.matches) setMenuOpen(false);
    };
    setIsMobile(mq.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Close on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  const handleTabSelect = (t: Tab) => {
    setTab(t);
    setMenuOpen(false);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    window.location.href = "/admin/login";
  };

  const activeLabel = visibleTabs.find(t => t.key === tab)?.label ?? "";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <nav
        className={`h-17.5 border-b border-b-slate-200 flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-md z-50 shadow-sm ${isMobile ? "px-3" : "px-10"}`}
        ref={menuRef}
      >

        {/* ── Left ── */}
        <div className="flex items-center gap-2 sm:gap-5">
          <div className="font-extrabold text-base sm:text-xl text-blue-700 tracking-[-0.03em] flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-blue-700" />
            {userCtx.workspaceName || "管理画面"}
          </div>

          {/* Desktop: inline tabs */}
          {!isMobile && (
            <TabNav tab={tab} setTab={handleTabSelect} tabs={visibleTabs} />
          )}

          {/* Mobile: active tab pill + hamburger */}
          {isMobile && (
            <div className="flex items-center gap-2 relative">
              {/* Current tab name */}
              <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-300 py-1 px-3 rounded-lg whitespace-nowrap">
                {activeLabel}
              </span>

              {/* Hamburger button */}
              <button
                onClick={() => setMenuOpen(o => !o)}
                aria-label={menuOpen ? "メニューを閉じる" : "メニューを開く"}
                className={`w-9.5 h-9.5 flex flex-col items-center justify-center gap-1.25 ${menuOpen ? "bg-blue-50" : "bg-slate-50"} border border-slate-300 rounded-lg cursor-pointer p-0 transition-[background] duration-150 shrink-0`}
              >
                <span className={`block w-4 h-0.5 bg-blue-700 rounded-sm origin-center transition-transform duration-200 ease-in-out${menuOpen ? " translate-y-1.75 rotate-45" : ""}`} />
                <span className={`block w-4 h-0.5 bg-blue-700 rounded-sm transition-opacity duration-150 ease-in-out${menuOpen ? " opacity-0" : " opacity-100"}`} />
                <span className={`block w-4 h-0.5 bg-blue-700 rounded-sm origin-center transition-transform duration-200 ease-in-out${menuOpen ? " -translate-y-1.75 -rotate-45" : ""}`} />
              </button>

              {/* Dropdown */}
              {menuOpen && (
                <div className="absolute top-[calc(100%+12px)] left-0 min-w-55 bg-white/95 backdrop-blur-lg border border-slate-200 rounded-lg shadow-lg overflow-hidden z-100 animate-[fadeSlideDown_0.15s_ease]">
                  <style>{`
                    @keyframes fadeSlideDown {
                      from { opacity: 0; transform: translateY(-6px); }
                      to   { opacity: 1; transform: translateY(0); }
                    }
                  `}</style>

                  {visibleTabs.map((t, i) => (
                    <button
                      key={t.key}
                      onClick={() => handleTabSelect(t.key)}
                      className={`w-full flex items-center gap-2.5 py-3.25 px-4.5 ${tab === t.key ? "bg-blue-50" : "bg-transparent hover:bg-slate-50"} border-none ${i > 0 ? "border-t border-t-slate-100" : ""} cursor-pointer text-left font-[inherit] transition-[background] duration-120`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-120 ${tab === t.key ? "bg-blue-600" : "bg-slate-300"}`} />
                      <span className={`text-sm flex-1 ${tab === t.key ? "font-bold text-blue-700" : "font-normal text-slate-500"}`}>
                        {t.label}
                      </span>
                      {tab === t.key && (
                        <span className="text-xs text-blue-600">✓</span>
                      )}
                    </button>
                  ))}

                  {/* Sign out + email footer inside dropdown */}
                  <div className="border-t border-t-slate-200 py-3 px-4.5 bg-slate-50">
                    <div className="text-xs text-slate-500 mb-2.5 break-all">
                      {userCtx.email}
                    </div>
                    <button
                      onClick={handleSignOut}
                      className="w-full text-xs font-semibold text-slate-600 bg-slate-100 border border-slate-300 rounded-lg py-2 cursor-pointer font-[inherit]"
                    >
                      ログアウト
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Right ── */}
        {!isMobile ? (
          // Desktop: email + badge + sign out
          <div className="flex items-center gap-4">
            <span className="text-xs text-slate-500 font-medium">{userCtx.email}</span>
            <span className={`text-xs font-bold py-1 px-3 rounded-full whitespace-nowrap ${isMainAdmin ? "bg-blue-50 text-blue-700 border border-blue-300" : "bg-amber-50 text-[#92400e] border border-[#fbbf24]"}`}>
              {isMainAdmin ? "メイン管理者" : "サブ管理者"}
            </span>
            <button
              className="text-xs text-slate-600 bg-slate-100 border border-slate-300 rounded-lg py-1.5 px-4 cursor-pointer whitespace-nowrap font-[inherit]"
              onClick={handleSignOut}
            >
              ログアウト
            </button>
          </div>
        ) : (
          // Mobile: role badge only (email + logout moved to dropdown)
          <span className={`text-xs font-bold py-1 px-3 rounded-full whitespace-nowrap ${isMainAdmin ? "bg-blue-50 text-blue-700 border border-blue-300" : "bg-amber-50 text-[#92400e] border border-[#fbbf24]"}`}>
            {isMainAdmin ? "メイン管理者" : "サブ管理者"}
          </span>
        )}
      </nav>

      {/* ── Page content ── */}
      {tab === "checklists"  && (
        <ChecklistsTab
          userEmail={userCtx.email}
          isMainAdmin={isMainAdmin}
        />
      )}
      {tab === "responses"   && (
        <ResponsesTab isMainAdmin={isMainAdmin} />
      )}
      {tab === "approvals"   && <ApprovalsTab />}
      {tab === "departments" && isMainAdmin && <DepartmentsTab workspaceSlug={userCtx.workspaceSlug} />}
      {tab === "settings"    && isMainAdmin && <SettingsTab workspaceSlug={userCtx.workspaceSlug} />}
    </div>
  );
}

// ─── Tab nav (desktop only) ───────────────────────────────────────────────────
function TabNav({
  tab,
  setTab,
  tabs,
}: {
  tab: Tab;
  setTab: (t: Tab) => void;
  tabs: { key: Tab; label: string }[];
}) {
  return (
    <div className="flex gap-2.5">
      {tabs.map(t => (
        <button
          key={t.key}
          onClick={() => setTab(t.key)}
          className={`text-sm border-none cursor-pointer py-1.75 px-3.75 rounded-lg transition-all duration-150 ease-in-out font-[inherit] ${tab === t.key ? "font-bold text-blue-700 bg-blue-50" : "font-normal text-slate-500 bg-transparent"}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
