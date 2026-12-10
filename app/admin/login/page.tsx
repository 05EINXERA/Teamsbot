"use client";

import { FormEvent, useEffect, useState } from "react";

export default function AdminLoginPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "session_failed") {
      setError("Login failed. Please try again.");
    }
    if (params.get("error") === "no_token") {
      setError("This link is invalid or expired. Please request a new one.");
    }
  }, []);

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!email.trim()) return;

    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      const contentType = response.headers.get("content-type") || "";
      let result: { error?: string } | null = null;

      if (contentType.includes("application/json")) {
        result = (await response.json()) as { error?: string };
      } else {
        const text = await response.text();
        if (text) {
          throw new Error("Unable to send the magic link right now. Please try again.");
        }
      }

      if (!response.ok) {
        throw new Error(result?.error || "Unable to send the magic link.");
      }

      setSent(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unable to send the magic link.";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-center gap-2.5">
          <div className="h-2.5 w-2.5 rounded-sm bg-blue-700" />
          <span className="text-lg font-semibold tracking-tight">Office Manager</span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          {sent ? (
            <div>
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-lg bg-blue-50 text-xl text-blue-700">
                ✉
              </div>
              <h1 className="mb-2 text-2xl font-semibold tracking-tight">Check your email</h1>
              <p className="mb-6 text-sm leading-relaxed text-slate-600">
                We sent a login link to <strong className="font-semibold text-slate-900">{email}</strong>.
                <br />
                Click the link to access the admin dashboard.
              </p>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="cursor-pointer text-sm font-medium text-blue-700 hover:underline"
              >
                ← Use a different email address
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <h1 className="mb-2 text-2xl font-semibold tracking-tight">Log in</h1>
              <p className="mb-6 text-sm leading-relaxed text-slate-600">
                Enter your admin email address and a magic link will be sent to you.
              </p>

              <label className="mb-1.5 block text-sm font-medium text-slate-700">E-mail address</label>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                aria-label="E-mail address"
                suppressHydrationWarning
                className="mb-4 w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-base outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
              />

              {error && (
                <p className="mb-4 flex items-center gap-1.5 text-sm text-red-600">
                  <span aria-hidden="true">⚠</span>
                  <span>{error}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={loading || !email.trim()}
                className="w-full cursor-pointer rounded-md bg-blue-700 py-2.5 text-base font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
              >
                {loading ? "Sending..." : "Send Magic Link"}
              </button>
            </form>
          )}
        </div>

        {!sent && (
          <p className="mt-5 text-center text-xs leading-relaxed text-slate-500">
            No password required. Only authorized administrators can log in.
            <br />
            The link expires in an hour.
          </p>
        )}
      </div>
    </div>
  );
}
