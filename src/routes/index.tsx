import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, BookOpen, Feather, Save, ShieldCheck, Sparkles, UserPlus, Users } from "lucide-react";

import heroImage from "@/assets/hero.jpg";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/lib/theme";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "StoryVerse AI — Where Every Imagination Becomes a Universe" },
      {
        name: "description",
        content:
          "Turn your ideas into extraordinary stories with the power of AI. Create magical worlds, shape your characters and save every story.",
      },
      { property: "og:title", content: "StoryVerse AI — AI Story Generator" },
      {
        property: "og:description",
        content: "Every great story begins with an imagination. Create yours in seconds.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const features = [
  { icon: Feather, title: "Create Stories", text: "Turn ideas into magical stories." },
  { icon: Users, title: "Customize Characters", text: "Bring unique characters to life." },
  { icon: ShieldCheck, title: "Save Your Creations", text: "Keep your stories forever.", gold: true },
];

const steps = [
  { icon: UserPlus, title: "1. Sign Up", text: "Create your free account" },
  { icon: Feather, title: "2. Create", text: "Share your story idea" },
  { icon: Sparkles, title: "3. Generate", text: "Let AI craft your story" },
  { icon: Save, title: "4. Save", text: "Access anytime" },
];

function Index() {
  return (
    <div className="bg-cosmic min-h-screen text-foreground">
      {/* The hero always uses the night palette because it sits on the galaxy artwork. */}
      <section className="dark relative isolate overflow-hidden text-foreground">
        <img
          src={heroImage}
          alt=""
          fetchPriority="high"
          width={1400}
          height={788}
          className="absolute inset-0 -z-20 size-full object-cover object-[70%_center]"
        />
        <div className="absolute inset-0 -z-10 bg-linear-to-r from-background via-background/70 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-linear-to-t from-background to-transparent" />

        <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <Link to="/" aria-label="StoryVerse AI home">
            <Logo />
          </Link>
          <nav className="flex items-center gap-2 sm:gap-3" aria-label="Main">
            <Link
              to="/"
              className="hidden border-b-2 border-electric px-2 py-1 text-sm text-foreground sm:block"
            >
              Home
            </Link>
            <Link to="/auth" className="btn-ghost-glow px-3 py-1.5 text-sm font-medium whitespace-nowrap sm:px-4">
              Sign In
            </Link>
            <Link
              to="/auth"
              search={{ mode: "signup" }}
              className="btn-glow px-3 py-1.5 text-sm font-semibold whitespace-nowrap sm:px-4"
            >
              Sign Up
            </Link>
            <ThemeToggle className="hidden sm:inline-flex" />
          </nav>
        </header>

        <div className="mx-auto max-w-6xl px-5 pt-14 pb-28 sm:px-8 sm:pt-24 sm:pb-40">
          <h1 className="max-w-xl text-5xl leading-[1.08] sm:text-6xl">
            Every Great Story Begins With an <span className="text-gold">Imagination.</span>
          </h1>
          <p className="mt-6 max-w-md text-lg text-foreground/85">
            Turn your ideas into extraordinary stories with the power of AI. Create magical worlds,
            unforgettable adventures and unique stories in seconds.
          </p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link
              to="/auth"
              search={{ mode: "signup" }}
              className="btn-glow px-7 py-3 text-base font-semibold"
            >
              Start Creating
            </Link>
            <Link to="/auth" className="btn-ghost-glow px-7 py-3 text-base font-medium">
              Sign In
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto -mt-16 max-w-6xl px-5 sm:px-8">
        <div className="grid gap-4 md:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="panel flex items-center gap-4 p-5">
              <span
                className={`grid size-14 shrink-0 place-items-center rounded-xl border ${f.gold ? "border-gold/50 bg-gold/15 text-gold" : "border-primary/50 bg-primary/20 text-electric"}`}
              >
                <f.icon className="size-7" strokeWidth={1.6} />
              </span>
              <div>
                <h3 className="font-sans text-base font-bold">{f.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-5 py-20 text-center sm:px-8">
        <BookOpen className="mx-auto size-8 text-gold" strokeWidth={1.4} />
        <h2 className="mt-4 text-3xl sm:text-4xl">Where Every Imagination Becomes a Universe.</h2>
        <p className="mt-5 text-lg leading-8 text-muted-foreground">
          StoryVerse AI writes one-of-a-kind stories from your ideas. Give it a title, a genre and a
          situation, add your own characters if you like, choose the language and length, and keep
          every story in your personal library to read whenever you return.
        </p>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-20 sm:px-8">
        <h2 className="text-center text-3xl">How It Works?</h2>
        <div className="mx-auto mt-3 flex w-40 items-center gap-2 text-gold" aria-hidden>
          <span className="h-px flex-1 bg-gold/60" />
          <Sparkles className="size-4" />
          <span className="h-px flex-1 bg-gold/60" />
        </div>
        <ol className="mt-10 grid grid-cols-2 gap-8 md:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.title} className="relative text-center">
              <span className="mx-auto grid size-14 place-items-center rounded-full border border-primary/60 bg-primary/20 text-electric shadow-[0_0_24px_-6px_var(--primary)]">
                <s.icon className="size-6" strokeWidth={1.6} />
              </span>
              {i < steps.length - 1 ? (
                <ArrowRight className="absolute top-5 -right-6 hidden size-5 text-muted-foreground md:block" />
              ) : null}
              <h3 className="mt-4 font-sans text-base font-bold">{s.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
            </li>
          ))}
        </ol>
        <div className="mt-14 text-center">
          <Link
            to="/auth"
            search={{ mode: "signup" }}
            className="btn-glow inline-flex items-center gap-2 px-8 py-3.5 text-base font-semibold"
          >
            Get Started <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground sm:flex-row sm:px-8">
          <Logo />
          <p>Where Every Imagination Becomes a Universe.</p>
          <p>© {new Date().getFullYear()} StoryVerse AI</p>
        </div>
      </footer>
    </div>
  );
}
