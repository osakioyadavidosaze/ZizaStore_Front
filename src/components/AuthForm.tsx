"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Store } from "lucide-react";
import { useRouter } from "next/navigation";
import Brand from "@/components/Brand";
import ThemeToggle from "@/components/ThemeToggle";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const isSignup = mode === "signup";
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!isSupabaseConfigured()) {
      setError("Supabase isn’t configured yet. Add your project URL and anon key to .env.local.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const normalizedHandle = handle.trim().toLowerCase().replace(/^@/, "");
      if (isSignup) {
        if (!/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(normalizedHandle)) {
          throw new Error("Choose a handle with 3–30 letters, numbers, or hyphens.");
        }
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim() || `${normalizedHandle}@login.ziza.invalid`,
          password,
          options: { data: { handle: normalizedHandle, store_name: `${normalizedHandle} store` } }
        });
        if (authError) throw authError;
        if (!data.session) {
          setNotice("Account created. If your Supabase project requires email confirmation, disable it for handle-based accounts in Auth settings, then sign in.");
          return;
        }
        router.push("/dashboard");
        router.refresh();
      } else {
        const loginIdentity = email.trim();
        const loginEmail = loginIdentity.includes("@") ? loginIdentity : `${loginIdentity.replace(/^@/, "").toLowerCase()}@login.ziza.invalid`;
        const { error: authError } = await supabase.auth.signInWithPassword({ email: loginEmail, password });
        if (authError) throw authError;
        router.push("/dashboard");
        router.refresh();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <header className="site-header auth-header"><Brand /><ThemeToggle /></header>
      <section className="auth-layout">
        <div className="auth-copy">
          <div className="auth-orbit"><Store size={23} /><span className="orbit-dot" /></div>
          <p className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</p>
          <h1>{isSignup ? <>Make your business<br /><span className="gradient-text">impossible to miss.</span></> : <>Good to see<br /><span className="gradient-text">you again.</span></>}</h1>
          <p className="muted auth-description">Everything you need to bring your business online, meet customers where they are, and grow on your terms.</p>
          <div className="ecosystem"><span>Part of the Ziza ecosystem</span><div><b>ZaziPay</b><b>Ziza Link</b><b>Ziza Vault</b><b>ZizaApp</b></div></div>
        </div>
        <div className="auth-card glass-card">
          <span className="auth-card-icon"><Store size={19} /></span>
          <h2>{isSignup ? "Create your storefront" : "Welcome back"}</h2>
          <p className="muted">{isSignup ? "Start selling in minutes. No tech skills needed." : "Sign in to pick up where you left off."}</p>
          <form onSubmit={submit} className="form-stack">
            {isSignup && <label>Store handle<div className="input-wrap handle-input"><span>zazi.store/</span><input required minLength={3} maxLength={30} value={handle} onChange={(event) => setHandle(event.target.value)} placeholder="yourbrand" autoComplete="username" /></div></label>}
            <label>{isSignup ? "Email address (optional)" : "Email or store handle"}<input type="text" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={isSignup ? "you@yourbrand.com" : "you@yourbrand.com or yourbrand"} autoComplete="username" required={!isSignup} /></label>
            <label>Password<div className="input-wrap"><input required type={showPassword ? "text" : "password"} minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" autoComplete={isSignup ? "new-password" : "current-password"} /><button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            {notice && <p className="form-notice" role="status">{notice}</p>}
            <button type="submit" className="button button-primary full-width" disabled={busy}>{busy ? "One moment…" : isSignup ? "Create my store" : "Sign in"} <ArrowRight size={17} /></button>
          </form>
          <p className="auth-switch">{isSignup ? "Already have an account?" : "New to Zazi Storefront?"} <Link href={isSignup ? "/login" : "/signup"}>{isSignup ? "Sign in" : "Create an account"}</Link></p>
          <p className="auth-terms">By continuing, you agree to our Terms of Service and Privacy Policy.</p>
        </div>
      </section>
    </main>
  );
}
