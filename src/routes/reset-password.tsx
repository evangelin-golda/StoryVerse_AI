import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Logo } from "@/components/Logo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Choose a New Password — StoryVerse AI" },
      { name: "description", content: "Set a new password for your StoryVerse AI account." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Choose a New Password — StoryVerse AI" },
      { property: "og:description", content: "Set a new password for your StoryVerse AI account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const navigate = useNavigate();
  const [ready, setReady] = useState<"checking" | "yes" | "no">("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fromLink = window.location.hash.includes("type=recovery");
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setReady("yes");
    });
    supabase.auth.getSession().then(({ data: s }) => {
      setReady((r) => (r === "yes" || s.session || fromLink ? "yes" : "no"));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirm) return setError("Passwords do not match.");
    setLoading(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (err) return setError(err.message);
    toast.success("Your password has been updated.");
    navigate({ to: "/dashboard" });
  }

  return (
    <div className="bg-cosmic grid min-h-screen place-items-center px-5 py-10 text-foreground">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-8 flex justify-center">
          <Logo size="lg" />
        </Link>
        <div className="panel p-7">
          <h1 className="text-2xl">Choose a New Password</h1>
          {ready === "no" ? (
            <p className="mt-4 text-sm text-muted-foreground">
              This reset link is invalid or has expired.{" "}
              <Link to="/auth" className="font-semibold text-electric hover:underline">
                Request a new one
              </Link>
              .
            </p>
          ) : (
            <form onSubmit={onSubmit} noValidate className="mt-5 flex flex-col gap-4">
              {error ? (
                <p role="alert" className="rounded-lg border border-destructive/60 bg-destructive/15 p-3 text-sm">
                  {error}
                </p>
              ) : null}
              <div className="grid gap-2">
                <Label htmlFor="new-password">New password</Label>
                <Input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="confirm-password">Confirm new password</Label>
                <Input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </div>
              <button type="submit" disabled={loading || ready === "checking"} className="btn-glow flex h-11 items-center justify-center gap-2 text-sm font-semibold">
                {loading ? <Loader2 className="size-4 animate-spin" /> : null} Update Password
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
