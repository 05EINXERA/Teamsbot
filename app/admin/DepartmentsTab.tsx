"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { type Department, type OrgUser } from "./types";
import { SlackConnectPanel } from "./SlackConnectPanel";

export function DepartmentsTab({ workspaceSlug }: { workspaceSlug: string }) {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [orgUsers, setOrgUsers] = useState<OrgUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"list" | "users">("list");
  const [activeDept, setActiveDept] = useState<Department | null>(null);
  const [deptUsers, setDeptUsers] = useState<OrgUser[]>([]);

  const [bulkDeptNames, setBulkDeptNames] = useState("");
  const [addingDept, setAddingDept] = useState(false);
  const [deptError, setDeptError] = useState("");

  const [bulkUserNames, setBulkUserNames] = useState("");
  const [addingUser, setAddingUser] = useState(false);
  const [userError, setUserError] = useState("");

  const [skippedUser, setSkippedUser] = useState<string[]>([]);
  const [skippedDept, setSkippedDept] = useState<string[]>([]);

  const [editingDeptId, setEditingDeptId] = useState<number | null>(null);
  const [editDeptName, setEditDeptName] = useState("");
  const [savingDept, setSavingDept] = useState(false);

  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [editUserName, setEditUserName] = useState("");
  const [savingUser, setSavingUser] = useState(false);

  // Slack modal
  const [slackConfigDeptId, setSlackConfigDeptId] = useState<number | null>(null);
  const [showSlackConnected, setShowSlackConnected] = useState<string | null>(null);
  const [slackErrorMsg, setSlackErrorMsg] = useState<string | null>(null);
  const [pendingOpenDeptId, setPendingOpenDeptId] = useState<number | null>(null);

  const router = useRouter();
  const searchParams = useSearchParams();
  const justConnected = searchParams.get("slack_connected");
  const justConnectedDeptId = Number(searchParams.get("department_id")) || null;
  const slackError = searchParams.get("slack_error");

  useEffect(() => {
    if (!justConnected && !slackError) return;
    if (justConnected) setShowSlackConnected(justConnected);
    if (justConnectedDeptId) setPendingOpenDeptId(justConnectedDeptId);
    if (slackError) setSlackErrorMsg(slackError);
    setTimeout(() => { setShowSlackConnected(null); setSlackErrorMsg(null); }, 5000);
    router.replace("/admin?tab=departments", { scroll: false });
  }, [justConnected, slackError]);

  useEffect(() => {
    if (departments.length > 0 && pendingOpenDeptId) {
      setSlackConfigDeptId(pendingOpenDeptId);
      setPendingOpenDeptId(null);
    }
  }, [departments.length, pendingOpenDeptId]);

  useEffect(() => { fetchAll(); }, []);

  const fetchAll = async () => {
    setLoading(true);
    const [deptsRes, usersRes] = await Promise.all([
      fetch("/api/departments"),
      fetch("/api/org-users"),
    ]);
    const [depts, users] = await Promise.all([deptsRes.json(), usersRes.json()]);
    setDepartments(Array.isArray(depts) ? depts : []);
    setOrgUsers(Array.isArray(users) ? users : []);
    setLoading(false);
  };

  const fetchUsersForDept = async (deptId: number) => {
    const res = await fetch(`/api/org-users?department_id=${deptId}`);
    const data = await res.json();
    setDeptUsers(Array.isArray(data) ? data : []);
  };

  const handleAddDept = async () => {
    const bulkDept = bulkDeptNames.split("\n").map(name => name.trim()).filter(name => name !== "");
    if (bulkDept.length == 0) { setDeptError("名前は必須です。"); return; }
    setAddingDept(true); setDeptError("");
    try {
      const res = await fetch("/api/departments", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: bulkDept }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      if (result.skipped?.length > 0) setSkippedDept(result.skipped);
      setTimeout(() => setSkippedDept([]), 5000);
      setBulkDeptNames("");
      await fetchAll();
    } catch (err: any) { setDeptError(err.message); }
    finally { setAddingDept(false); }
  };

  const handleDeleteDept = async (id: number) => {
    if (!confirm("この部署を削除しますか？所属するユーザーもすべて削除されます。")) return;
    await fetch("/api/departments", {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await fetchAll();
  };

  const handleAddUser = async () => {
    const deptId = activeDept?.id;
    const bulkUsers = bulkUserNames.split("\n").map(name => name.trim()).filter(name => name !== "");
    if (bulkUsers.length == 0) { setUserError("名前は必須です。"); return; }
    if (!deptId) { setUserError("部署を選択してください。"); return; }
    setAddingUser(true); setUserError("");
    try {
      const res = await fetch("/api/org-users", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: bulkUsers, department_id: deptId }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      if (result.skipped?.length > 0) setSkippedUser(result.skipped);
      setTimeout(() => setSkippedUser([]), 5000);
      setBulkUserNames("");
      if (activeDept) await fetchUsersForDept(activeDept.id);
      else await fetchAll();
    } catch (err: any) { setUserError(err.message); }
    finally { setAddingUser(false); }
  };

  const handleDeleteUser = async (id: number) => {
    if (!confirm("このユーザーを削除しますか？")) return;
    await fetch("/api/org-users", {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (activeDept) await fetchUsersForDept(activeDept.id);
    else await fetchAll();
  };

  const handleEditDept = async (id: number) => {
    if (!editDeptName.trim()) return;
    setSavingDept(true);
    try {
      const res = await fetch("/api/departments", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, name: editDeptName.trim() }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setEditingDeptId(null);
      await fetchAll();
    } catch { /* silent */ }
    finally { setSavingDept(false); }
  };

  const handleEditUser = async (id: number) => {
    if (!editUserName.trim()) return;
    setSavingUser(true);
    try {
      const res = await fetch("/api/org-users", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, name: editUserName.trim() }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setEditingUserId(null);
      if (activeDept) await fetchUsersForDept(activeDept.id);
    } catch { /* silent */ }
    finally { setSavingUser(false); }
  };

  const openDept = (dept: Department) => {
    setActiveDept(dept);
    fetchUsersForDept(dept.id);
    setView("users");
  };

  const modalDept = departments.find(d => d.id === slackConfigDeptId) ?? null;

  if (loading) return (
    <div className="max-w-215 -my-5 mx-auto py-8 sm:py-14 px-4 sm:px-8">
      <div className="py-20 text-center text-sm text-slate-400">読み込み中…</div>
    </div>
  );

  if (view === "users" && activeDept) {
    return (
      <div className="max-w-215 -my-5 mx-auto py-8 sm:py-14 px-4 sm:px-8">
        <button
          className="inline-flex items-center gap-1.5 text-sm text-slate-600 cursor-pointer mb-7.5 bg-transparent border-none p-0"
          onClick={() => { setView("list"); setActiveDept(null); setDeptUsers([]); fetchAll(); }}
        >
          ← 部署一覧に戻る
        </button>
        <div className="text-2xl sm:text-3xl font-bold tracking-[-0.04em] text-slate-900 mb-2">{activeDept.name}</div>
        <div className="text-sm text-slate-600 mb-9">この部署のユーザーを管理します。</div>
        <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-sm">
          <div className="py-3.5 px-5.5 border-b border-b-slate-200 bg-slate-50 text-xs font-bold text-slate-600 uppercase tracking-widest">
            ユーザー ({deptUsers.length})
          </div>
          <div className="py-3 sm:py-4.5 px-4 sm:px-5.5">
            {deptUsers.length === 0 ? (
              <div className="text-sm text-slate-400 py-5.5 text-center">ユーザーがいません。下記から追加してください。</div>
            ) : deptUsers.map((u, i) => (
              <div key={u.id} className={`flex items-center justify-between py-2.75 ${i === deptUsers.length - 1 ? "" : "border-b border-b-slate-100"}`}>
                {editingUserId === u.id ? (
                  <div className="flex items-center gap-2 flex-1 mr-2">
                    <input
                      className="flex-1 border border-blue-600 rounded-lg py-1.5 px-2.75 text-sm text-slate-900 outline-none bg-slate-50 font-[inherit]"
                      value={editUserName}
                      onChange={e => setEditUserName(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") handleEditUser(u.id); if (e.key === "Escape") setEditingUserId(null); }}
                      autoFocus
                    />
                    <button
                      className="text-[10px] sm:text-xs text-white bg-blue-700 hover:bg-blue-800 border-none rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer font-semibold"
                      onClick={() => handleEditUser(u.id)}
                      disabled={savingUser}
                    >
                      {savingUser ? "…" : "保存"}
                    </button>
                    <button
                      className="text-[10px] sm:text-xs text-slate-600 bg-slate-100 border border-slate-300 rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer"
                      onClick={() => setEditingUserId(null)}
                    >
                      キャンセル
                    </button>
                  </div>
                ) : (
                  <div className="text-sm text-slate-900 font-semibold">{u.name}</div>
                )}
                {editingUserId !== u.id && (
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      className="text-[10px] sm:text-xs text-blue-700 bg-slate-100 border border-slate-300 rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer"
                      onClick={() => { setEditingUserId(u.id); setEditUserName(u.name); }}
                    >
                      編集
                    </button>
                    <button
                      className="text-[10px] sm:text-xs text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer"
                      onClick={() => handleDeleteUser(u.id)}
                    >
                      削除
                    </button>
                  </div>
                )}
              </div>
            ))}
            <div className="mt-4 border-t border-t-slate-200 pt-4">
              <div className="text-xs font-semibold text-slate-700 mb-2">ユーザーを追加</div>
              <div className="flex gap-2 mt-4">
                <textarea
                  className="flex-1 border border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 rounded-md py-2.5 px-3.25 text-sm text-slate-900 outline-none bg-slate-50 font-[inherit] transition-colors duration-150"
                  placeholder="ユーザー名…"
                  value={bulkUserNames}
                  rows={3}
                  onChange={e => setBulkUserNames(e.target.value)}
                />
                <button
                  className="text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 border-none rounded-md py-2.5 px-4.5 cursor-pointer font-[inherit] shrink-0 shadow-sm"
                  onClick={handleAddUser}
                  disabled={addingUser}
                >
                  {addingUser ? "追加中…" : "追加"}
                </button>
              </div>
              {userError && <div className="text-sm text-[#dc2626] mt-1.75 font-medium">⚠ {userError}</div>}
              {skippedUser.length > 0 && <div className="px-5.5 text-sm text-[#d97706] mt-1.75 font-medium">⚠ ユーザー名の重複は許可されていません。そのためスキップしました。: {skippedUser.join(", ")}</div>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const userCountByDept = (deptId: number) => orgUsers.filter(u => u.department_id === deptId).length;

  return (
    <>
      <div className="max-w-215 -my-5 mx-auto py-8 sm:py-14 px-4 sm:px-8">
        <div className="text-2xl sm:text-3xl font-bold tracking-[-0.04em] text-slate-900 mb-2">部署＆ユーザー</div>
        <div className="text-sm text-slate-600 mb-9">部署と所属ユーザーを管理します。</div>

        {slackErrorMsg && (
          <div className="text-xs text-[#dc2626] font-semibold mb-5 bg-[#fff5f5] border border-[#fecaca] rounded-lg px-4 py-2.5">
            ✗ Slack接続に失敗しました: {slackErrorMsg}。もう一度お試しください。
          </div>
        )}

        <div className="text-xs font-bold text-slate-500 uppercase tracking-[0.12em] mb-4">部署 ({departments.length})</div>
        {skippedDept.length > 0 && <div className="text-sm text-[#d97706] mt-1.75 font-medium mb-2">⚠ 部署名の重複は認められていません。そのため、この項目はスキップされました。: {skippedDept.join(", ")}</div>}
        {departments.length === 0 ? (
          <div className="text-sm text-blue-600 mb-4">部署がまだありません。</div>
        ) : departments.map(dept => (
          <div
            key={dept.id}
            className="border border-slate-200 hover:border-blue-300 rounded-lg py-4 sm:py-5 px-4 sm:px-5.5 mb-2.5 bg-white shadow-sm hover:shadow-sm transition-all duration-180 ease-in-out"
          >
            <div className="flex items-start justify-between gap-3">
              {editingDeptId === dept.id ? (
                <div className="flex items-center gap-2 flex-1 mr-2">
                  <input
                    className="flex-1 border border-blue-600 rounded-lg py-1.5 px-2.75 text-sm text-slate-900 outline-none bg-slate-50 font-[inherit]"
                    value={editDeptName}
                    onChange={e => setEditDeptName(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") handleEditDept(dept.id); if (e.key === "Escape") setEditingDeptId(null); }}
                    autoFocus
                  />
                  <button
                    className="text-[10px] sm:text-xs text-white bg-blue-700 hover:bg-blue-800 border-none rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer font-semibold"
                    onClick={() => handleEditDept(dept.id)}
                    disabled={savingDept}
                  >
                    {savingDept ? "…" : "保存"}
                  </button>
                  <button
                    className="text-[10px] sm:text-xs text-slate-600 bg-slate-100 border border-slate-300 rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer"
                    onClick={() => setEditingDeptId(null)}
                  >
                    キャンセル
                  </button>
                </div>
              ) : (
                <div className="flex-1 min-w-0">
                  <div className="text-base sm:text-lg font-semibold text-slate-900 mb-1.25">{dept.name}</div>
                  <div className="text-xs text-slate-500 font-medium">{userCountByDept(dept.id)}名</div>
                </div>
              )}
              {editingDeptId !== dept.id && (
                <div className="flex gap-1.5 shrink-0">
                  <button
                    className="text-[10px] sm:text-xs text-blue-700 bg-slate-100 border border-slate-300 rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer"
                    onClick={() => { setEditingDeptId(dept.id); setEditDeptName(dept.name); }}
                  >
                    編集
                  </button>
                  <button
                    className={`text-[10px] sm:text-xs rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer border ${dept.department_slack_configs ? "text-[#059669] bg-[#ecfdf5] border-[#6ee7b7]" : "text-slate-600 bg-[#f8fafc] border-[#cbd5e1]"}`}
                    onClick={() => setSlackConfigDeptId(dept.id)}
                  >
                    Slack
                  </button>
                  <button
                    className="text-[10px] sm:text-xs text-[#1d4ed8] bg-[#eff6ff] border border-[#bfdbfe] rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer"
                    onClick={() => openDept(dept)}
                  >
                    ユーザーを管理
                  </button>
                  <button
                    className="text-[10px] sm:text-xs text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] rounded-lg py-1 px-2 sm:py-1.25 sm:px-3 cursor-pointer"
                    onClick={() => handleDeleteDept(dept.id)}
                  >
                    削除
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
        <div className="mt-2">
          <div className="flex gap-2 mt-4">
            <textarea
              className="flex-1 border border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 rounded-md py-2.5 px-3.25 text-sm text-slate-900 outline-none bg-slate-50 font-[inherit] transition-colors duration-150"
              placeholder="新しい部署名…"
              value={bulkDeptNames}
              onChange={e => setBulkDeptNames(e.target.value)}
              rows={2}
            />
            <button
              className="text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 border-none rounded-md py-2.5 px-4.5 cursor-pointer font-[inherit] shrink-0 shadow-sm"
              onClick={handleAddDept}
              disabled={addingDept}
            >
              {addingDept ? "追加中…" : "追加"}
            </button>
          </div>
          {deptError && <div className="text-sm text-[#dc2626] mt-1.75 font-medium">⚠ {deptError}</div>}
        </div>
      </div>

      {/* Slack OAuth modal */}
      {modalDept && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={e => { if (e.target === e.currentTarget) setSlackConfigDeptId(null); }}
        >
          <div className="bg-white rounded-lg border border-slate-200 shadow-lg w-full max-w-lg p-6 sm:p-8 relative">
            <button
              className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-lg bg-transparent border-none cursor-pointer text-base transition-colors duration-120"
              onClick={() => setSlackConfigDeptId(null)}
            >
              ✕
            </button>

            <div className="text-lg font-bold text-slate-900 pr-8 mb-4">{modalDept.name}</div>

            <SlackConnectPanel
              connectedMap={modalDept.department_slack_configs ?? {}}
              installUrl={ch => `/api/slack/install?workspace=${workspaceSlug}&channel=${ch}&department_id=${modalDept.id}`}
              botConnected={!!modalDept.department_slack_configs?.bot_token}
              showConnected={showSlackConnected}
              note="「接続」をクリックしてSlackでアクセスを許可すると、この部署のWebhook URLがデータベースに自動的に保存されます。ワークスペース全体のデフォルト設定は「設定」タブで変更できます。"
            />
          </div>
        </div>
      )}
    </>
  );
}
