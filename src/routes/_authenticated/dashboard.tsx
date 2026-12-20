import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { BookOpen, Loader2, Plus, Search, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import emptyBook from "@/assets/empty-book.jpg";
import heroImage from "@/assets/hero.jpg";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { formatDate, profileQuery, storiesQuery } from "@/lib/stories";
import { GENRES, coverForGenre } from "@/lib/story-options";

export const Route = createFileRoute("/_authenticated/dashboard")({
  validateSearch: z.object({
    q: z.string().optional(),
    genre: z.string().optional(),
    sort: z.string().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Dashboard — StoryVerse AI" },
      { name: "description", content: "Your personal library of AI-written stories." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Dashboard — StoryVerse AI" },
      { property: "og:description", content: "Your personal library of AI-written stories." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

const WEEK = 7 * 24 * 60 * 60 * 1000;

function Dashboard() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const { data: profile } = useQuery(profileQuery);
  const { data: stories, isPending, error } = useQuery(storiesQuery);
  const [toDelete, setToDelete] = useState<{ id: string; title: string } | null>(null);

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error: err } = await supabase.from("stories").delete().eq("id", id);
      if (err) throw new Error(err.message);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["stories"] });
      toast.success("Story deleted.");
      setToDelete(null);
    },
    onError: () => toast.error("We couldn't delete that story. Please try again."),
  });

  const firstName = (profile?.name || "Storyteller").split(" ")[0];
  const all = stories ?? [];
  const recent = all.filter((s) => Date.now() - new Date(s.created_at).getTime() < WEEK).length;
  const q = (search.q ?? "").trim().toLowerCase();
  const genre = search.genre ?? "all";
  const oldest = search.sort === "oldest";
  const visible = all
    .filter((s) => (q ? s.title.toLowerCase().includes(q) : true))
    .filter((s) => (genre === "all" ? true : s.genre === genre));
  if (oldest) visible.reverse();

  const update = (patch: { q?: string; genre?: string; sort?: string }) =>
    navigate({
      to: ".",
      replace: true,
      search: (prev) => {
        const next = { ...prev, ...patch };
        return {
          ...(next.q ? { q: next.q } : {}),
          ...(next.genre && next.genre !== "all" ? { genre: next.genre } : {}),
          ...(next.sort === "oldest" ? { sort: "oldest" } : {}),
        };
      },
    });

  return (
    <div className="flex flex-col gap-8">
      <section className="dark relative isolate overflow-hidden rounded-2xl border border-border p-6 text-foreground sm:p-9">
        <img
          src={heroImage}
          alt=""
          width={1400}
          height={788}
          fetchPriority="high"
          className="absolute inset-0 -z-20 size-full object-cover object-[80%_30%]"
        />
        <div className="absolute inset-0 -z-10 bg-linear-to-r from-background via-background/80 to-background/10" />
        <h1 className="text-3xl sm:text-4xl">Welcome back, {firstName}!</h1>
        <p className="mt-2 max-w-md text-sm text-foreground/85">
          Your imagination has no limits. What story will you create today?
        </p>
        <Link
          to="/create"
          className="btn-glow mt-6 inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold"
        >
          <Plus className="size-4.5" /> Create New Story
        </Link>

        <dl className="mt-8 grid max-w-lg grid-cols-2 gap-4">
          <div className="panel flex items-center gap-4 p-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-lg border border-primary/50 bg-primary/20 text-electric">
              <BookOpen className="size-6" strokeWidth={1.6} />
            </span>
            <div>
              <dt className="text-xs text-muted-foreground">Total Stories</dt>
              <dd className="text-2xl font-bold">{all.length}</dd>
            </div>
          </div>
          <div className="panel flex items-center gap-4 p-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-lg border border-gold/50 bg-gold/15 text-gold">
              <Star className="size-6" strokeWidth={1.6} />
            </span>
            <div>
              <dt className="text-xs text-muted-foreground">Last 7 Days</dt>
              <dd className="text-2xl font-bold">{recent}</dd>
            </div>
          </div>
        </dl>
      </section>

      <section id="stories" className="scroll-mt-24">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="text-2xl">Your Stories</h2>
          {all.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_9rem] lg:w-[36rem]">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Search stories by title"
                  placeholder="Search by title…"
                  value={search.q ?? ""}
                  onChange={(e) => update({ q: e.target.value })}
                  className="bg-card/60 pl-9"
                />
              </div>
              <Select value={genre} onValueChange={(v) => update({ genre: v })}>
                <SelectTrigger aria-label="Filter by genre" className="w-full bg-card/60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All genres</SelectItem>
                  {GENRES.map((g) => (
                    <SelectItem key={g} value={g}>
                      {g}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={oldest ? "oldest" : "newest"} onValueChange={(v) => update({ sort: v })}>
                <SelectTrigger aria-label="Sort stories" className="w-full bg-card/60">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest first</SelectItem>
                  <SelectItem value="oldest">Oldest first</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>

        {isPending ? (
          <div className="grid place-items-center py-20 text-muted-foreground">
            <Loader2 className="size-7 animate-spin" />
          </div>
        ) : error ? (
          <p role="alert" className="panel mt-6 p-6 text-sm">
            We couldn't load your stories. Please refresh the page.
          </p>
        ) : all.length === 0 ? (
          <div className="panel mt-6 flex flex-col items-center px-6 py-12 text-center">
            <img
              src={emptyBook}
              alt="A glowing magical open book"
              width={800}
              height={800}
              loading="lazy"
              className="float-slow size-52 rounded-full object-cover mask-radial-from-50% mask-radial-to-70%"
            />
            <h3 className="mt-6 text-2xl">Your Story Universe Starts Here.</h3>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              You haven't created any stories yet. Create your first story and begin your journey.
            </p>
            <Link
              to="/create"
              className="btn-glow mt-6 inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold"
            >
              <Plus className="size-4.5" /> Create Your First Story
            </Link>
          </div>
        ) : visible.length === 0 ? (
          <p className="panel mt-6 p-8 text-center text-sm text-muted-foreground">
            No stories match your search.
          </p>
        ) : (
          <ul className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {visible.map((s) => (
              <li key={s.id} className="panel group flex flex-col overflow-hidden transition-colors hover:border-electric/70">
                <img
                  src={coverForGenre(s.genre)}
                  alt={`${s.genre} cover`}
                  width={960}
                  height={640}
                  loading="lazy"
                  className="aspect-[3/2] w-full object-cover"
                />
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <h3 className="truncate font-sans text-base font-bold">{s.title}</h3>
                  <span className="w-fit rounded-md border border-gold/40 bg-gold/15 px-2 py-0.5 text-xs font-semibold text-gold">
                    {s.genre}
                  </span>
                  <p className="line-clamp-2 text-sm text-muted-foreground">{s.description}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(s.created_at)}</p>
                  <div className="mt-auto grid grid-cols-[minmax(0,1fr)_auto] gap-3 pt-2">
                    <Link
                      to="/stories/$storyId"
                      params={{ storyId: s.id }}
                      className="rounded-lg border border-primary/60 bg-primary/25 py-2 text-center text-sm font-semibold text-foreground transition-colors hover:bg-primary/45"
                    >
                      View Story
                    </Link>
                    <button
                      type="button"
                      aria-label={`Delete ${s.title}`}
                      onClick={() => setToDelete({ id: s.id, title: s.title })}
                      className="grid w-11 place-items-center rounded-lg border border-destructive/40 text-destructive transition-colors hover:bg-destructive/15"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AlertDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this story?</AlertDialogTitle>
            <AlertDialogDescription>
              "{toDelete?.title}" will be permanently removed from your library. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (toDelete) remove.mutate(toDelete.id);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {remove.isPending ? "Deleting…" : "Delete Story"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
