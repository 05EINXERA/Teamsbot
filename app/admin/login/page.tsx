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
    <div
      style={{
        minHeight: "100vh",
        background: "#f4f0fa",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "Inter, system-ui, sans-serif",
        padding: 24,
      }}
    >
      <div style={{ width: "100%", maxWidth: 420 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 9,
            marginBottom: 42,
          }}
        >
          <div
            style={{
              width: 11,
              height: 11,
              borderRadius: "50%",
              background: "linear-gradient(135deg, #5d39d7 0%, #9f8af9 100%)",
              boxShadow: "0 0 0 2px rgba(93, 57, 215, 0.12)",
            }}
          />
          <span
            style={{
              fontSize: 19,
              fontWeight: 800,
              color: "#4f35be",
              letterSpacing: "-0.03em",
            }}
          >
            Office Manager
          </span>
        </div>

        {sent ? (
          <div style={{ textAlign: "left" }}>
            <div
              style={{
                width: 52,
                height: 52,
                border: "1.5px solid #ddd5f4",
                borderRadius: 12,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 22,
                marginBottom: 24,
                background: "#f7f3ff",
                color: "#4f35be",
              }}
            >
              ✉
            </div>
            <div
              style={{
                fontSize: 28,
                fontWeight: 700,
                color: "#1a1035",
                letterSpacing: "-0.03em",
                marginBottom: 10,
              }}
            >
              Check your email
            </div>
            <p style={{ fontSize: 15, color: "#6d5d97", lineHeight: 1.7, marginBottom: 28 }}>
              We sent a login link to <strong style={{ color: "#4f35be", fontWeight: 700 }}>{email}</strong>.
              <br />
              Click the link to access the admin dashboard.
            </p>
            <button
              type="button"
              onClick={() => setSent(false)}
              style={{
                fontSize: 15,
                color: "#6d5d97",
                background: "none",
                border: "none",
                padding: 0,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              ← Use a different email address
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div
              style={{
                fontSize: 52,
                fontWeight: 700,
                color: "#1f1c2d",
                letterSpacing: "-0.06em",
                lineHeight: 1.08,
                marginBottom: 10,
              }}
            >
              Log in
            </div>

            <p style={{ fontSize: 15, color: "#6d5d97", marginBottom: 30, lineHeight: 1.6, textAlign: "center" }}>
              Enter your admin email address and a magic link will be sent to you.
            </p>

            <div style={{ marginBottom: 14 }}>
              <label
                style={{
                  display: "block",
                  fontSize: 14,
                  fontWeight: 600,
                  color: "#5b4d7b",
                  marginBottom: 8,
                }}
              >
                E-mail address
              </label>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                aria-label="E-mail address"
                suppressHydrationWarning
                style={{
                  width: "100%",
                  border: "1.5px solid #ddd5f4",
                  borderRadius: 10,
                  padding: "14px 16px",
                  fontSize: 16,
                  color: "#1a1035",
                  background: "#fdfcff",
                  outline: "none",
                  boxSizing: "border-box",
                  fontFamily: "inherit",
                }}
                onFocus={(event) => {
                  event.target.style.borderColor = "#6d28d9";
                  event.target.style.boxShadow = "0 0 0 3px rgba(109, 40, 217, 0.08)";
                }}
                onBlur={(event) => {
                  event.target.style.borderColor = "#ddd5f4";
                  event.target.style.boxShadow = "none";
                }}
              />
            </div>

            {error && (
              <p style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: "#dc2626", marginBottom: 16 }}>
                <span aria-hidden="true">⚠</span>
                <span>{error}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={loading || !email.trim()}
              style={{
                width: "100%",
                background: loading || !email.trim() ? "#d8d0f6" : "linear-gradient(135deg, #4f35be 0%, #5d39d7 100%)",
                color: loading || !email.trim() ? "#9384d8" : "#fff",
                border: "none",
                borderRadius: 11,
                padding: "15px 0",
                fontSize: 18,
                fontWeight: 700,
                cursor: loading || !email.trim() ? "not-allowed" : "pointer",
                fontFamily: "inherit",
                letterSpacing: "-0.02em",
                boxShadow: loading || !email.trim() ? "none" : "0 10px 20px rgba(79, 53, 190, 0.25)",
              }}
            >
              {loading ? "Sending..." : "Send Magic Link"}
            </button>

            <p style={{ fontSize: 13, color: "#8d7ec1", marginTop: 22, lineHeight: 1.7, textAlign: "center" }}>
              No password required. Only authorized administrators can log in.
              <br />
              The link expires in an hour.
            </p>
          </form>
        )}
      </div>

      <div
        style={{
          position: "fixed",
          left: 18,
          bottom: 18,
          width: 32,
          height: 32,
          borderRadius: "50%",
          background: "#1f1b2d",
          color: "#fff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 18,
          fontWeight: 700,
          fontFamily: "Inter, system-ui, sans-serif",
        }}
      >
        N
      </div>
    </div>
  );
}
