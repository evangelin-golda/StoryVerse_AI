import { Link, createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, MailCheck, User } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import quillImage from "@/assets/auth-quill.jpg";
import { Logo } from "@/components/Logo";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

type Mode = "signin" | "signup" | "forgot";

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { mode?: "signup" } =>
    s["mode"] === "signup" ? { mode: "signup" } : {},
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: "Sign In or Create Account — StoryVerse AI" },
      {
        name: "description",
        content: "Sign in to StoryVerse AI or create a free account to start writing stories with AI.",
      },
      { property: "og:title", content: "Sign In — StoryVerse AI" },
      { property: "og:description", content: "Your story universe is waiting." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

const email = z.string().trim().email("Please enter a valid email address.").max(255);
const password = z.string().min(8, "Password must be at least 8 characters.").max(72);
const signUpSchema = z
  .object({
    fullName: z.string().trim().min(2, "Please enter your full name.").max(80),
    email,
    password,
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: "Passwords do not match.", path: ["confirm"] });

function friendlyError(message: string) {
  if (/invalid login credentials/i.test(message)) return "Incorrect email or password.";
  if (/email not confirmed/i.test(message))
    return "Please confirm your email first. Check your inbox for the link.";
  if (/already registered|already exists/i.test(message))
    return "An account with this email already exists. Try signing in.";
  if (/pwned|weak|leaked/i.test(message))
    return "This password is too common or has been leaked. Please choose a stronger one.";
  return message;
}

function Field({
  id,
  label,
  icon,
  trailing,
  ...props
}: {
  id: string;
  label: string;
  icon: ReactNode;
  trailing?: ReactNode;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="flex items-center gap-3 rounded-lg border border-input bg-background/60 px-3.5 focus-within:border-electric focus-within:ring-2 focus-within:ring-ring/40">
        <span className="text-muted-foreground">{icon}</span>
        <input
          id={id}
          placeholder={label}
          className="h-12 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
          {...props}
        />
        {trailing}
      </div>
    </div>
  );
}

function AuthPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(search.mode === "signup" ? "signup" : "signin");
  const [form, setForm] = useState({ fullName: "", email: "", password: "", confirm: "" });
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  function switchMode(next: Mode) {
    setMode(next);
    setError("");
    setNotice("");
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");

    if (mode === "signin") {
      const parsed = z.object({ email, password: z.string().min(1, "Please enter your password.") }).safeParse(form);
      if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check your details.");
      setLoading(true);
      const { error: err } = await supabase.auth.signInWithPassword(parsed.data);
      setLoading(false);
      if (err) return setError(friendlyError(err.message));
      toast.success("Welcome back!");
      navigate({ to: "/dashboard" });
      return;
    }

    if (mode === "signup") {
      const parsed = signUpSchema.safeParse(form);
      if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check your details.");
      setLoading(true);
      const { data, error: err } = await supabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          emailRedirectTo: window.location.origin,
          data: { full_name: parsed.data.fullName },
        },
      });
      setLoading(false);
      if (err) return setError(friendlyError(err.message));
      if (data.session) {
        toast.success("Account created. Welcome to StoryVerse AI!");
        navigate({ to: "/dashboard" });
      } else {
        setNotice(
          `We sent a confirmation link to ${parsed.data.email}. Open it to activate your account, then sign in.`,
        );
        setMode("signin");
      }
      return;
    }

    const parsed = email.safeParse(form.email);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check your email.");
    setLoading(true);
    const { error: err } = await supabase.auth.resetPasswordForEmail(parsed.data, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setLoading(false);
    if (err) return setError(friendlyError(err.message));
    setNotice("If an account exists for that email, a password reset link is on its way.");
  }

  const eye = (
    <button
      type="button"
      onClick={() => setShow((s) => !s)}
      aria-label={show ? "Hide password" : "Show password"}
      className="text-muted-foreground hover:text-foreground"
    >
      {show ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
    </button>
  );

  return (
    <div className="dark relative isolate min-h-screen overflow-hidden bg-background text-foreground">
      <img
        src={quillImage}
        alt=""
        fetchPriority="high"
        width={1104}
        height={1472}
        className="absolute inset-y-0 left-0 -z-20 h-full w-full object-cover lg:w-[58%]"
      />
      <div className="absolute inset-0 -z-10 max-lg:bg-background/70 lg:bg-linear-to-r lg:from-transparent lg:from-35% lg:via-background/85 lg:via-60% lg:to-background" />

      <div className="mx-auto flex min-h-screen max-w-6xl flex-col justify-center px-5 py-8 sm:px-8">
        <Link to="/" className="mx-auto text-center lg:mr-0 lg:ml-auto lg:w-[26rem]">
          <Logo size="lg" className="justify-center" />
          <p className="mt-2 text-sm text-foreground/85">
            Where Every Imagination Becomes a Universe.
          </p>
        </Link>

        <div className="flex justify-center py-8 lg:justify-end">
          <div className="panel w-full max-w-[26rem] overflow-hidden">
            <div className="grid grid-cols-2" role="tablist" aria-label="Account">
              {(["signin", "signup"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m || (m === "signin" && mode === "forgot")}
                  onClick={() => switchMode(m)}
                  className={cn(
                    "border-b border-border py-3.5 text-sm font-semibold text-muted-foreground transition-colors",
                    (mode === m || (m === "signin" && mode === "forgot")) &&
                      "border-b-2 border-electric bg-primary/25 text-foreground",
                  )}
                >
                  {m === "signin" ? "Sign In" : "Sign Up"}
                </button>
              ))}
            </div>

            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 p-6 sm:p-7">
              {mode === "forgot" ? (
                <p className="text-sm text-muted-foreground">
                  Enter your email and we'll send you a link to choose a new password.
                </p>
              ) : null}

              {notice ? (
                <p role="status" className="flex gap-2.5 rounded-lg border border-success/50 bg-success/15 p-3 text-sm text-foreground">
                  <MailCheck className="mt-0.5 size-4.5 shrink-0 text-success" /> {notice}
                </p>
              ) : null}
              {error ? (
                <p role="alert" className="rounded-lg border border-destructive/60 bg-destructive/15 p-3 text-sm text-foreground">
                  {error}
                </p>
              ) : null}

              {mode === "signup" ? (
                <Field id="fullName" label="Full Name" icon={<User className="size-4.5" />} value={form.fullName} onChange={set("fullName")} autoComplete="name" />
              ) : null}
              <Field id="email" label="Email Address" type="email" icon={<Mail className="size-4.5" />} value={form.email} onChange={set("email")} autoComplete="email" />
              {mode !== "forgot" ? (
                <Field
                  id="password"
                  label="Password"
                  type={show ? "text" : "password"}
                  icon={<Lock className="size-4.5" />}
                  trailing={eye}
                  value={form.password}
                  onChange={set("password")}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                />
              ) : null}
              {mode === "signup" ? (
                <Field id="confirm" label="Confirm Password" type={show ? "text" : "password"} icon={<Lock className="size-4.5" />} value={form.confirm} onChange={set("confirm")} autoComplete="new-password" />
              ) : null}

              {mode === "signin" ? (
                <button type="button" onClick={() => switchMode("forgot")} className="self-end text-xs text-muted-foreground hover:text-electric">
                  Forgot Password?
                </button>
              ) : null}

              <button type="submit" disabled={loading} className="btn-glow mt-1 flex h-12 items-center justify-center gap-2 text-sm font-semibold">
                {loading ? <Loader2 className="size-4.5 animate-spin" /> : null}
                {mode === "signin" ? "Sign In" : mode === "signup" ? "Create Account" : "Send Reset Link"}
                {!loading ? <ArrowRight className="size-4" /> : null}
              </button>

              <p className="pt-2 text-center text-xs text-muted-foreground">
                {mode === "signup" ? "Already have an account? " : mode === "forgot" ? "Remembered it? " : "Don't have an account? "}
                <button type="button" onClick={() => switchMode(mode === "signin" ? "signup" : "signin")} className="font-semibold text-electric hover:underline">
                  {mode === "signin" ? "Create Account" : "Sign In"}
                </button>
              </p>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
