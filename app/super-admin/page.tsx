"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isValidEmail } from "@/lib/utils";

type Workspace = {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  admin_users: { email: string; is_main_admin: boolean }[];
  teams_tenant_id: string | null;
  teams_channel_count: number;
};

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function SuperAdminPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading]       = useState(true);
  const [forbidden, setForbidden]   = useState(false);
  const [booting, setBooting]       = useState(true);

  // Form state
  const [name, setName]           = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [creating, setCreating]     = useState(false);
  const [createError, setCreateError] = useState("");

  // Delete state
  const [deleting, setDeleting] = useState<string | null>(null);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editTenant, setEditTenant] = useState("");
  const [saving, setSaving] = useState(false);


  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) { window.location.href = "/admin/login"; return; }
      setBooting(false);
      fetchWorkspaces();
    });
  }, []);

  const fetchWorkspaces = async () => {
    setLoading(true);
    const res = await fetch("/api/super-admin/workspaces");
    if (res.status === 403) { setForbidden(true); setLoading(false); return; }
    const data = await res.json();
    setWorkspaces(Array.isArray(data) ? data : []);
    setLoading(false);
  };

  const handleCreate = async () => {
    if (!name.trim() || !adminEmail.trim()) return;
    if (!isValidEmail(adminEmail)) { setCreateError("メールアドレスの形式が正しくありません"); return; }
    setCreating(true); setCreateError("");
    try {
      const res = await fetch("/api/super-admin/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), adminEmail: adminEmail.trim() }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "ワークスペースの作成に失敗しました");
      setName(""); setAdminEmail("");
      await fetchWorkspaces();
    } catch (err: any) {
      setCreateError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (ws: Workspace) => {
    if (!confirm(`ワークスペース「${ws.name}」を削除しますか？\n部署・チェックリスト・回答など、すべてのデータが削除されます。この操作は元に戻せません。`)) return;
    setDeleting(ws.id);
    try {
      const res = await fetch("/api/super-admin/workspaces", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ws.id }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error); }
      await fetchWorkspaces();
    } catch (err: any) {
      alert("削除に失敗しました: " + err.message);
    } finally {
      setDeleting(null);
    }
  };

  const startEdit = (ws: Workspace) => {
    setEditingId(ws.id);
    setEditName(ws.name);
    setEditEmail(ws.admin_users?.find(u => u.is_main_admin)?.email ?? "");
    setEditTenant(ws.teams_tenant_id ?? "");
  };

  const cancelEdit = () => setEditingId(null);

  const handleSaveEdit = async (id: string) => {
    if (!editName.trim() || !editEmail.trim()) return;
    if (!isValidEmail(editEmail)) { alert("メールアドレスの形式が正しくありません"); return; }
    if (editTenant.trim() && !GUID_RE.test(editTenant.trim())) {
      alert("テナントIDの形式が正しくありません（GUID形式で入力してください）");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/super-admin/workspaces", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          name: editName.trim(),
          adminEmail: editEmail.trim(),
          teams_tenant_id: editTenant.trim(),
        }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error); }
      setEditingId(null);
      await fetchWorkspaces();
    } catch (err: any) {
      alert("更新に失敗しました: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    window.location.href = "/admin/login";
  };

  if (booting) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500">
      読み込み中…
    </div>
  );

  if (forbidden) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="text-center">
        <div className="text-4xl mb-4">⛔</div>
        <div className="text-xl font-bold text-slate-900 mb-2">アクセス拒否</div>
        <div className="text-sm text-slate-500">スーパー管理者ではありません。</div>
        <button onClick={() => window.location.href = "/admin"} className="mt-6 text-sm text-blue-700 underline">
          管理者ポータルへ
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Nav */}
      <nav className="h-17.5 border-b-[1.5px] border-slate-200 flex items-center justify-between px-10 sticky top-0 bg-white/95 backdrop-blur-md z-50 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full bg-blue-700" />
          <span className="font-extrabold text-xl text-blue-700 tracking-[-0.03em]">スーパー管理者</span>
          <span className="text-xs font-semibold bg-amber-50 text-[#78350f] px-2.5 py-1 rounded-full border border-[#fbbf24]">プラットフォーム</span>
        </div>
        <button
          onClick={handleSignOut}
          className="text-xs text-slate-600 bg-slate-100 border border-slate-300 rounded-lg py-1.5 px-4 cursor-pointer font-[inherit]"
        >
          ログアウト
        </button>
      </nav>

      <div className="max-w-3xl mx-auto py-14 px-6">
        <div className="text-2xl sm:text-3xl font-bold tracking-[-0.04em] text-slate-900 mb-1">ワークスペース</div>
        <div className="text-sm text-slate-600 mb-10">クライアントのワークスペースを作成・管理します。各ワークスペースは完全に独立しています。</div>

        {/* Create workspace card */}
        <div className="border border-slate-200 rounded-lg p-8 mb-8 bg-white shadow-sm">
          <div className="text-xs font-bold text-blue-900 uppercase tracking-[0.12em] mb-6">新規ワークスペース</div>

          <div className="mb-4">
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2">ワークスペース名</label>
            <input
              className="w-full border border-slate-300 rounded-md py-2.5 px-3.5 text-sm text-slate-900 outline-none bg-slate-50 font-[inherit] focus:border-blue-700 focus:shadow-sm transition-all"
              placeholder="例）株式会社サンプル"
              value={name}
              onChange={e => setName(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleCreate()}
            />
          </div>

          <div className="mb-5">
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2">管理者メールアドレス</label>
            <input
              className="w-full border border-slate-300 rounded-md py-2.5 px-3.5 text-sm text-slate-900 outline-none bg-slate-50 font-[inherit] focus:border-blue-700 focus:shadow-sm transition-all"
              type="email"
              placeholder="admin@example.com"
              value={adminEmail}
              onChange={e => setAdminEmail(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleCreate()}
            />
            <div className="text-xs text-slate-500 mt-1.5">このメールアドレスにマジックリンクが送信され、ワークスペースのメイン管理者になります。</div>
          </div>

          {name.trim() && (
            <div className="text-xs text-slate-500 mb-4">
              スラッグ: <span className="font-mono text-blue-700">/{name.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-")}</span>
            </div>
          )}

          {createError && <div className="text-xs text-[#dc2626] mb-4 font-medium">⚠ {createError}</div>}

          <button
            onClick={handleCreate}
            disabled={creating || !name.trim() || !adminEmail.trim()}
            className="text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 border-none rounded-md py-2.5 px-6 cursor-pointer font-[inherit] shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {creating ? "作成中…" : "ワークスペースを作成"}
          </button>
        </div>

        {/* Workspace list */}
        <div className="border border-slate-200 rounded-lg bg-white shadow-sm overflow-hidden">
          <div className="px-8 py-5 border-b border-slate-100">
            <div className="text-xs font-bold text-blue-900 uppercase tracking-[0.12em]">
              すべてのワークスペース（{workspaces.length}件）
            </div>
          </div>

          {loading ? (
            <div className="py-14 text-center text-sm text-slate-400">読み込み中…</div>
          ) : workspaces.length === 0 ? (
            <div className="py-14 text-center text-sm text-slate-400">ワークスペースがまだありません。上から作成してください。</div>
          ) : (
            workspaces.map((ws, i) => {
              const mainAdmin = ws.admin_users?.find(u => u.is_main_admin);
              const isEditing = editingId === ws.id;
              return (
                <div key={ws.id} className={`px-8 py-5 gap-4 ${i > 0 ? "border-t border-slate-100" : ""}`}>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      {isEditing ? (
                        <div className="flex flex-col gap-2 mb-2 max-w-sm">
                          <input
                            className="w-full border border-slate-300 rounded-lg py-1.5 px-3 text-sm outline-none bg-slate-50 font-[inherit] text-slate-900 focus:border-blue-700"
                            value={editName}
                            onChange={e => setEditName(e.target.value)}
                            placeholder="ワークスペース名"
                          />
                          <input
                            className="w-full border border-slate-300 rounded-lg py-1.5 px-3 text-sm outline-none bg-slate-50 font-[inherit] text-slate-900 focus:border-blue-700"
                            type="email"
                            value={editEmail}
                            onChange={e => setEditEmail(e.target.value)}
                            placeholder="管理者メールアドレス"
                          />
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                              Microsoft Teams テナントID
                            </label>
                            <input
                              className="w-full border border-slate-300 rounded-lg py-1.5 px-3 text-xs font-mono outline-none bg-slate-50 text-slate-900 focus:border-blue-700"
                              value={editTenant}
                              onChange={e => setEditTenant(e.target.value)}
                              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                              spellCheck={false}
                            />
                            <div className="text-[11px] text-slate-500 mt-1">
                              Azure / Entra の「ディレクトリ（テナント）ID」。設定すると、このテナントからのTeams連携のみ許可されます。空欄で解除。
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2.5 mb-1">
                            <span className="font-semibold text-slate-900 text-sm">{ws.name}</span>
                            <span className="text-xs font-mono text-slate-500 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-100">
                              /{ws.slug}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500">
                            管理者: {mainAdmin?.email ?? "—"}
                          </div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            作成日: {new Date(ws.created_at).toLocaleDateString("ja-JP")}
                          </div>
                          <div className="flex items-center gap-2 mt-2 text-xs">
                            <span className="font-semibold text-slate-600">Teams</span>
                            {!ws.teams_tenant_id ? (
                              <span className="px-2 py-0.5 rounded-full bg-[#f3f4f6] text-slate-500 border border-[#e5e7eb]">
                                テナント未設定
                              </span>
                            ) : ws.teams_channel_count > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-[#ecfdf5] text-[#047857] border border-[#a7f3d0]">
                                連携済み（{ws.teams_channel_count}チャンネル）
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-[#fffbeb] text-[#b45309] border border-[#fde68a]">
                                テナント設定済み・チャンネル未連携
                              </span>
                            )}
                            {ws.teams_tenant_id && (
                              <span className="font-mono text-slate-500 truncate" title={ws.teams_tenant_id}>
                                {ws.teams_tenant_id}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex gap-2 shrink-0">
                      {isEditing ? (
                        <>
                          <button
                            onClick={() => handleSaveEdit(ws.id)}
                            disabled={saving || !editName.trim() || !editEmail.trim()}
                            className="text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 border-none rounded-lg py-1.5 px-3.5 cursor-pointer font-[inherit] disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {saving ? "保存中…" : "保存"}
                          </button>
                          <button
                            onClick={cancelEdit}
                            disabled={saving}
                            className="text-xs text-slate-600 bg-slate-100 border border-slate-300 rounded-lg py-1.5 px-3.5 cursor-pointer font-[inherit] disabled:opacity-50"
                          >
                            キャンセル
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => startEdit(ws)}
                            className="text-xs text-blue-700 bg-slate-100 border border-slate-300 rounded-lg py-1.5 px-3.5 cursor-pointer font-[inherit]"
                          >
                            編集
                          </button>
                          <button
                            onClick={() => handleDelete(ws)}
                            disabled={deleting === ws.id}
                            className="text-xs text-[#dc2626] bg-[#fff5f5] border border-[#fecaca] rounded-lg py-1.5 px-3.5 cursor-pointer font-[inherit] disabled:opacity-50"
                          >
                            {deleting === ws.id ? "削除中…" : "削除"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
