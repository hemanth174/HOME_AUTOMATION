"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { isAdminEmail } from "@/lib/adminEmails";
import ThemeToggle from "@/components/ThemeToggle";
import Toast from "@/components/Toast";
import { Eye, EyeOff, ArrowLeft, Zap, Timer, Activity } from "lucide-react";
import SignupForm from "@/components/SignupForm";
import ForgotQuestionsForm from "@/components/ForgotQuestionsForm";
import LoginForm from "./LoginForm";
import {
  isNativeOAuthCallbackUrl,
  isNativeShell,
  NATIVE_OAUTH_CALLBACK_EVENT,
  NATIVE_OAUTH_CALLBACK_STORAGE_KEY,
  NATIVE_OAUTH_REDIRECT_URL,
} from "@/lib/nativeOAuth";

const SECURITY_QUESTIONS = [
  "What is your pet's name?",
  "What city were you born in?",
  "What is your favorite book?",
  "What is your mother's maiden name?",
  "What was your first school?",
];

const getAuthRedirectUrl = () =>
  isNativeShell() ? NATIVE_OAUTH_REDIRECT_URL : window.location.origin;

const getWebRedirectUrl = () => window.location.origin;

const OAUTH_FLAG_KEY = "vt_oauth_started";

const markOAuthStarted = () => {
  try {
    sessionStorage.setItem(OAUTH_FLAG_KEY, "1");
  } catch {}
};

const clearOAuthStarted = () => {
  try {
    sessionStorage.removeItem(OAUTH_FLAG_KEY);
  } catch {}
};

const routeForApproval = (approval, email, staffAccess = false) => {
  if (isAdminEmail(email)) return "/";
  if (staffAccess) return "/admin";
  if (
    approval?.account_status === "rejected" ||
    approval?.account_status === "revoked"
  ) {
    return "/denied";
  }
  if (
    approval?.account_status === "approved" &&
    approval.admin_one_approved_at &&
    approval.admin_two_approved_at
  ) {
    return "/";
  }
  return "/pending";
};

const routeAuthenticatedSession = async (session) => {
  let destination = "/pending";
  if (session?.access_token) {
    try {
      const response = await fetch("/api/account/status", {
        cache: "no-store",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (response.ok) {
        const payload = await response.json();
        destination = routeForApproval(
          payload.approval,
          session.user?.email,
          payload.staff_access,
        );
      }
    } catch {
      destination = "/pending";
    }
  }
  clearOAuthStarted();
  window.location.replace(destination);
};

const nativeOAuthError = (url) => {
  try {
    const parsed = new URL(url);
    const params = new URLSearchParams(parsed.search);
    const hash = new URLSearchParams(parsed.hash.replace(/^#/, ""));
    return (
      params.get("error_description") ||
      params.get("error") ||
      hash.get("error_description") ||
      hash.get("error")
    );
  } catch {
    return null;
  }
};

export default function LoginPage() {
  const [view, setView] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [q1, setQ1] = useState(SECURITY_QUESTIONS[0]);
  const [a1, setA1] = useState("");
  const [q2, setQ2] = useState(SECURITY_QUESTIONS[1]);
  const [a2, setA2] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotQ1, setForgotQ1] = useState("");
  const [forgotQ2, setForgotQ2] = useState("");
  const [forgotA1, setForgotA1] = useState("");
  const [forgotA2, setForgotA2] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [oauthProvider, setOauthProvider] = useState(null);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const unsubscribe = window.vikatechDesktop?.onOAuthStatus?.(
      ({ status, message }) => {
        setOauthProvider(null);
        if (status === "failed") {
          setError(
            message || "Could not open the sign-in provider. Please try again.",
          );
        }
      },
    );
    return typeof unsubscribe === "function" ? unsubscribe : undefined;
  }, []);

  useEffect(() => {
    if (!isNativeShell()) return undefined;

    let active = true;
    const handleNativeCallback = async ({ url }) => {
      if (!active || !isNativeOAuthCallbackUrl(url)) return;
      try {
        sessionStorage.removeItem(NATIVE_OAUTH_CALLBACK_STORAGE_KEY);
      } catch {}
      setError("");
      setOauthProvider("native");
      try {
        const callbackError = nativeOAuthError(url);
        if (callbackError)
          throw new Error(
            decodeURIComponent(callbackError.replace(/\+/g, " ")),
          );

        const parsed = new URL(url);
        const params = new URLSearchParams(parsed.search);
        const hash = new URLSearchParams(parsed.hash.replace(/^#/, ""));
        const code = params.get("code");
        if (code) {
          const { error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
        } else {
          const accessToken =
            hash.get("access_token") || params.get("access_token");
          const refreshToken =
            hash.get("refresh_token") || params.get("refresh_token");
          if (!accessToken || !refreshToken) {
            throw new Error(
              "The sign-in provider did not return a complete session. Please try again.",
            );
          }
          const { error: sessionError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (sessionError) throw sessionError;
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session)
          throw new Error(
            "The sign-in session could not be restored in VikaTech.",
          );
        await routeAuthenticatedSession(session);
      } catch (err) {
        if (!active) return;
        clearOAuthStarted();
        setOauthProvider(null);
        setError(
          err?.message || "Could not finish sign-in in the VikaTech app.",
        );
      }
    };

    const handleCallbackEvent = (event) => {
      void handleNativeCallback(event.detail || {});
    };
    window.addEventListener(NATIVE_OAUTH_CALLBACK_EVENT, handleCallbackEvent);
    try {
      const pendingUrl = sessionStorage.getItem(
        NATIVE_OAUTH_CALLBACK_STORAGE_KEY,
      );
      if (pendingUrl) {
        sessionStorage.removeItem(NATIVE_OAUTH_CALLBACK_STORAGE_KEY);
        void handleNativeCallback({ url: pendingUrl });
      }
    } catch {}

    return () => {
      active = false;
      window.removeEventListener(
        NATIVE_OAUTH_CALLBACK_EVENT,
        handleCallbackEvent,
      );
    };
  }, []);

  // Security questions lock & recovery override states
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const handleLogin = async (e) => {
    e.preventDefault();
    if (!termsAccepted || loading || oauthProvider) return;
    setError("");
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw error;
      await routeAuthenticatedSession(data?.session);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }
    if (!a1.trim() || !a2.trim()) {
      setError("Please answer both security questions");
      return;
    }
    if (q1 === q2) {
      setError("Please select two different security questions");
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      const createdWithSession = Boolean(data.session);
      if (data.user) {
        await supabase.rpc("create_security_profile", {
          p_user_id: data.user.id,
          p_email: email,
          p_q1: q1,
          p_a1: a1,
          p_q2: q2,
          p_a2: a2,
        });
      }

      // Send welcome email via Nodemailer API
      try {
        await fetch("/api/send-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email,
            subject: "Welcome to Smart Home!",
            text: `Welcome to Smart Home Automation Panel! Your account has been registered successfully.\n\nSecure your home control panel from anywhere, set presets, schedule alarms, and track live physical status.`,
            html: `
              <div style="font-family: sans-serif; padding: 20px; color: #111;">
                <h2 style="color: #c9a84c;">Welcome to Smart Home!</h2>
                <p>Your account has been registered successfully.</p>
                <p>Control devices, configure automation schedules, track analytics, and secure your home dashboard seamlessly.</p>
                <hr style="border: 0; border-top: 1px solid #eee;" />
                <p style="font-size: 11px; color: #666;">This is an automated notification from your Smart Home panel.</p>
              </div>
            `,
          }),
        });
      } catch (e) {
        console.warn("Welcome email failed:", e);
      }

      // A fresh sign-up must never stay authenticated. Sign the session out
      // locally so the user has to pass through the login screen first.
      try {
        await supabase.auth.signOut({ scope: "local" });
      } catch {}
      clearOAuthStarted();
      setSuccess(
        createdWithSession
          ? "Account created successfully! Please sign in to continue."
          : "Account created! Confirm your email, then sign in to continue.",
      );
      setView("login");
      setPassword("");
      setConfirmPassword("");
      setA1("");
      setA2("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const startOAuth = async (provider, options = {}) => {
    if (!termsAccepted || loading || oauthProvider) return;
    setError("");
    setSuccess("");
    markOAuthStarted();
    setOauthProvider(provider);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options,
      });
      if (error) throw error;
    } catch (err) {
      clearOAuthStarted();
      setOauthProvider(null);
      setError(err.message);
    }
  };

  const handleGoogleSignIn = () =>
    startOAuth("google", { redirectTo: getAuthRedirectUrl() });

  const handleGithubSignIn = () =>
    startOAuth("github", { redirectTo: getAuthRedirectUrl() });

  const handleMicrosoftSignIn = () =>
    startOAuth("azure", {
      scopes: "email",
      redirectTo: getAuthRedirectUrl(),
    });

  const handleForgotSubmitEmail = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc("get_security_questions", {
        p_email: forgotEmail,
      });
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error("No account found with this email");
      }
      setForgotQ1(data[0].q1);
      setForgotQ2(data[0].q2);
      setView("forgot-questions");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotVerify = async (e) => {
    e.preventDefault();
    setError("");
    if (!forgotA1.trim() || !forgotA2.trim()) {
      setError("Please answer both questions");
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc("verify_security_answers", {
        p_email: forgotEmail,
        p_a1: forgotA1,
        p_a2: forgotA2,
      });
      if (error) throw error;

      if (!data) {
        const newAttempts = failedAttempts + 1;
        setFailedAttempts(newAttempts);

        if (newAttempts >= 3) {
          const code = Math.floor(100000 + Math.random() * 900000).toString();
          setRecoveryCode(code);

          try {
            await fetch("/api/send-email", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                email: forgotEmail,
                subject: "Smart Home Security - Account Recovery Code",
                text: `Your security recovery verification code is: ${code}\n\nUse this code to bypass security questions and reset your password.`,
                html: `
                  <div style="font-family: sans-serif; padding: 20px; color: #111; max-width: 500px; border: 1px solid #eee; border-radius: 12px;">
                    <h2 style="color: #c9a84c; margin-top: 0;">Account Recovery Verification</h2>
                    <p>Your security questions have been locked after 3 failed attempts.</p>
                    <p>Use the following 6-digit verification code to bypass security questions and reset your password:</p>
                    <div style="background: #f7f7f7; padding: 16px; text-align: center; font-size: 24px; font-weight: bold; letter-spacing: 4px; border-radius: 8px; color: #c9a84c; margin: 20px 0; border: 1px dashed #c9a84c;">
                      ${code}
                    </div>
                    <p style="font-size: 12px; color: #666;">This code is valid for this session only. If you did not initiate this request, please contact security.</p>
                    <hr style="border: 0; border-top: 1px solid #eee;" />
                    <p style="font-size: 11px; color: #666;">This is an automated notification from your Smart Home panel.</p>
                  </div>
                `,
              }),
            });
            throw new Error(
              "Security questions locked. A recovery code has been sent to your email.",
            );
          } catch (mailErr) {
            throw new Error(`Security questions locked. ${mailErr.message}`);
          }
        } else {
          throw new Error(
            `Security answers are incorrect. ${3 - newAttempts} attempt(s) remaining.`,
          );
        }
      }

      await supabase.auth.resetPasswordForEmail(forgotEmail, {
        redirectTo: getWebRedirectUrl(),
      });
      setSuccess(
        "Security questions verified! A password reset link has been sent to your email.",
      );
      setView("login");
      resetForgotState();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyRecoveryOTP = async (e) => {
    e.preventDefault();
    setError("");
    if (recoveryInput.length !== 6) {
      setError("Please enter a valid 6-digit recovery code");
      return;
    }
    if (recoveryInput !== recoveryCode) {
      setError("Incorrect recovery code. Please try again.");
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(forgotEmail, {
        redirectTo: getWebRedirectUrl(),
      });
      if (error) throw error;
      setSuccess(
        "Recovery code verified! A password reset link has been sent to your email.",
      );
      setView("login");
      resetForgotState();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const resetForgotState = () => {
    setForgotEmail("");
    setForgotA1("");
    setForgotA2("");
    setRecoveryInput("");
    setRecoveryCode("");
    setFailedAttempts(0);
  };

  const switchView = (newView) => {
    setOauthProvider(null);
    setTermsAccepted(false);
    setView(newView);
    setError("");
    setSuccess("");
    if (newView === "login" || newView === "forgot") {
      resetForgotState();
    }
  };

  return (
    <div
      className="login-page-shell relative isolate w-full grid lg:grid-cols-[1.05fr_1fr] min-h-screen overflow-x-clip"
      style={{ minHeight: "100svh" }}
    >
      <div className="login-page-backdrop absolute inset-0 z-0 pointer-events-none" aria-hidden="true" />
      {/* Photo-led split panel inspired by calm glass login designs found on Pinterest. */}
      <aside
        className="login-brand hidden lg:flex relative z-10 isolate flex-col justify-between overflow-hidden px-8 xl:px-12 py-8 xl:py-10"
      >
        <Link
          href="/"
          className="login-brand-back relative z-10 flex items-center gap-2 rounded-full border border-white/20 bg-slate-950/25 px-4 text-xs font-extrabold tracking-widest backdrop-blur-md transition-colors w-fit min-h-[44px] hover:bg-slate-950/40"
        >
          <ArrowLeft size={14} />
          <span>BACK TO HOME</span>
        </Link>
        <div className="relative z-10 max-w-lg py-8">
          <div className="mb-8 flex h-12 w-40 items-center justify-center overflow-hidden rounded-xl bg-white px-2 shadow-lg shadow-slate-950/20">
            <img
              src="/vikatech_logo.png"
              alt="VikaTech"
              className="h-full w-full object-contain"
            />
          </div>
          <p className="login-brand-kicker mb-3 text-[11px] font-extrabold tracking-[0.22em]">
            SMART HOME CONTROL
          </p>
          <h2 className="login-brand-title text-4xl xl:text-5xl font-extrabold leading-[1.05] tracking-tight">
            Your home,
            <br />
            in perfect sync.
          </h2>
          <p className="login-brand-sub mt-5 max-w-md text-sm leading-relaxed">
            Control lights, relays and routines from one calm dashboard,
            wherever you are.
          </p>
          <ul className="login-brand-list mt-8 space-y-3 text-[13px] font-semibold">
            <li className="login-brand-feature-item flex items-center gap-3 rounded-2xl border px-3 py-2.5">
              <span className="login-brand-icon login-brand-icon-1 w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                <Zap size={17} />
              </span>
              Live device control
            </li>
            <li className="login-brand-feature-item flex items-center gap-3 rounded-2xl border px-3 py-2.5">
              <span className="login-brand-icon login-brand-icon-2 w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                <Timer size={17} />
              </span>
              Schedules and automations
            </li>
            <li className="login-brand-feature-item flex items-center gap-3 rounded-2xl border px-3 py-2.5">
              <span className="login-brand-icon login-brand-icon-3 w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                <Activity size={17} />
              </span>
              Energy insights
            </li>
          </ul>
        </div>
        <p className="login-brand-foot relative z-10 text-[11px] font-semibold">
          © {new Date().getFullYear()} VikaTech
        </p>
      </aside>

      {/* Account access column */}
      <div className="login-auth-stage relative z-10 flex items-center justify-center px-4 sm:px-6 py-20 sm:py-10 min-w-0">
        <div
          className="absolute top-4 left-4 z-50 lg:hidden"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <Link
            href="/"
            className="flex items-center gap-2 px-3 min-h-[44px] rounded-xl border border-border bg-card text-xs font-extrabold text-text hover:bg-card-alt hover:border-accent/40 transition-all cursor-pointer select-none"
            aria-label="Back to home"
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </Link>
        </div>

        <div
          className="absolute top-4 right-4 z-50"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <ThemeToggle className="flex h-10 w-10 items-center justify-center rounded-full border border-white/80 bg-white/90 text-slate-800 shadow-lg backdrop-blur-md transition hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 dark:border-white/20 dark:bg-slate-950/85 dark:text-white dark:hover:bg-slate-900" />
        </div>

        <div className="relative z-10 w-full max-w-[460px] min-w-0">
          {/* Compact brand mark for the single-column mobile layout. */}
          <div className="lg:hidden text-center mb-6">
            <div className="mx-auto flex h-12 w-40 items-center justify-center overflow-hidden rounded-xl bg-white px-2 shadow-sm">
              <img
                src="/vikatech_logo.png"
                alt="VikaTech"
                className="h-full w-full object-contain"
              />
            </div>
            <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.18em] text-text-muted">
              Smart home control
            </p>
          </div>

          <div className="login-auth-content w-full px-5 sm:px-9 py-7 sm:py-9">
            <div className="mb-7 text-left">
              <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.22em] text-accent">
                VikaTech account
              </p>
              <h1 className="text-[30px] sm:text-[34px] leading-tight font-extrabold tracking-tight text-text">
                {view === "login" && "Welcome back"}
                {view === "signup" && "Create your account"}
                {view === "forgot" && "Reset password"}
                {view === "forgot-questions" && "Verify your account"}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-text-muted">
                {view === "login" && "Sign in to continue to your smart home."}
                {view === "signup" && "Set up your access to VikaTech."}
                {view === "forgot" &&
                  "We’ll send a password reset link to your email."}
                {view === "forgot-questions" &&
                  "Answer your security questions to continue."}
              </p>
            </div>

            {view === "login" && (
              <LoginForm
                email={email}
                setEmail={setEmail}
                password={password}
                setPassword={setPassword}
                showPass={showPass}
                setShowPass={setShowPass}
                termsAccepted={termsAccepted}
                setTermsAccepted={setTermsAccepted}
                loading={loading}
                oauthProvider={oauthProvider}
                handleLogin={handleLogin}
                handleGoogleSignIn={handleGoogleSignIn}
                handleGithubSignIn={handleGithubSignIn}
                handleMicrosoftSignIn={handleMicrosoftSignIn}
                switchView={switchView}
              />
            )}

            {view === "signup" && (
              <SignupForm
                email={email}
                setEmail={setEmail}
                password={password}
                setPassword={setPassword}
                confirmPassword={confirmPassword}
                setConfirmPassword={setConfirmPassword}
                q1={q1}
                setQ1={setQ1}
                a1={a1}
                setA1={setA1}
                q2={q2}
                setQ2={setQ2}
                a2={a2}
                setA2={setA2}
                loading={loading}
                handleSignup={handleSignup}
                switchView={switchView}
                securityQuestions={SECURITY_QUESTIONS}
              />
            )}

            {view === "forgot" && (
              <form
                className="flex flex-col gap-4"
                onSubmit={handleForgotSubmitEmail}
              >
                <div className="flex flex-col gap-1.5 min-w-0">
                  <label
                    htmlFor="forgot-email"
                    className="text-xs font-extrabold tracking-wide text-text-muted"
                  >
                    Email Address
                  </label>
                  <input
                    id="forgot-email"
                    className="w-full px-4 min-h-[48px] rounded-xl border-[1.5px] border-border bg-input text-text text-base outline-none transition-all focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/40"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                  />
                </div>
                <button
                  className="w-full min-h-[52px] py-3 rounded-xl text-[15px] font-bold bg-accent text-[var(--btn-text)] transition-all hover:bg-accent-hover active:translate-y-0 cursor-pointer shadow-gold-glow mt-1 disabled:opacity-60"
                  type="submit"
                  disabled={loading}
                >
                  {loading ? "Looking up..." : "Continue"}
                </button>
                <div className="text-center mt-1">
                  <button
                    className="bg-transparent min-h-[44px] px-4 text-[13px] font-bold text-accent hover:underline cursor-pointer"
                    type="button"
                    onClick={() => switchView("login")}
                  >
                    Back to login
                  </button>
                </div>
              </form>
            )}

            {view === "forgot-questions" && (
              <ForgotQuestionsForm
                failedAttempts={failedAttempts}
                forgotQ1={forgotQ1}
                forgotQ2={forgotQ2}
                forgotA1={forgotA1}
                setForgotA1={setForgotA1}
                forgotA2={forgotA2}
                setForgotA2={setForgotA2}
                recoveryInput={recoveryInput}
                setRecoveryInput={setRecoveryInput}
                loading={loading}
                handleVerifyRecoveryOTP={handleVerifyRecoveryOTP}
                handleForgotVerify={handleForgotVerify}
                switchView={switchView}
              />
            )}
          </div>
        </div>
      </div>
      {error && <Toast message={error} onClose={() => setError("")} />}
      {success && <Toast message={success} onClose={() => setSuccess("")} />}
    </div>
  );
}
