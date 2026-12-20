import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, Calendar, Check, Clock, Copy, Loader2, Pencil, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { StoryReader } from "@/components/StoryReader";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatDate, storyQuery } from "@/lib/stories";

export const Route = createFileRoute("/_authenticated/stories/$storyId")({
  head: () => ({
    meta: [
      { title: "Your Story — StoryVerse AI" },
      { name: "description", content: "Read a story from your StoryVerse AI library." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Your Story — StoryVerse AI" },
      { property: "og:description", content: "Read a story from your StoryVerse AI library." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StoryPage,
});

function BackLink() {
  return (
    <Link to="/dashboard" className="btn-ghost-glow inline-flex items-center gap-2 px-4 py-2 text-sm font-medium">
      <ArrowLeft className="size-4" /> Back to Dashboard
    </Link>
  );
}

function StoryPage() {
  const { storyId } = Route.useParams();
  const queryClient = useQueryClient();
  const { data: story, isPending, error } = useQuery({ ...storyQuery(storyId), retry: false });
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");

  const rename = useMutation({
    mutationFn: async (next: string) => {
      const { error: err } = await supabase.from("stories").update({ title: next }).eq("id", storyId);
      if (err) throw new Error(err.message);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["stories"] });
      setEditing(false);
      toast.success("Title updated.");
    },
    onError: () => toast.error("We couldn't update the title. Please try again."),
  });

  if (isPending) {
    return (
      <div className="grid place-items-center py-32 text-muted-foreground">
        <Loader2 className="size-7 animate-spin" />
      </div>
    );
  }
  if (error || !story) {
    return (
      <div className="panel p-10 text-center">
        <h1 className="text-2xl">Story not found</h1>
        <p className="mt-2 mb-6 text-sm text-muted-foreground">
          This story doesn't exist or is no longer in your library.
        </p>
        <BackLink />
      </div>
    );
  }

  const minutes = Math.max(1, Math.round(story.content.split(/\s+/).length / 200));
  const characters = Array.isArray(story.characters) ? story.characters.length : 0;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <BackLink />
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => {
              setTitle(story.title);
              setEditing(true);
            }}
            className="btn-ghost-glow inline-flex items-center gap-2 px-4 py-2 text-sm font-medium"
          >
            <Pencil className="size-4" /> Edit Title
          </button>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(`${story.title}\n\n${story.content}`);
              toast.success("Story copied.");
            }}
            className="btn-ghost-glow inline-flex items-center gap-2 px-4 py-2 text-sm font-medium"
          >
            <Copy className="size-4" /> Copy
          </button>
        </div>
      </div>

      <StoryReader
        genre={story.genre}
        content={story.content}
        title={
          editing ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const next = title.trim();
                if (next) rename.mutate(next);
              }}
            >
              <Input
                aria-label="Story title"
                value={title}
                maxLength={150}
                onChange={(e) => setTitle(e.target.value)}
                className="h-11 w-[min(70vw,28rem)] font-sans text-base"
                autoFocus
              />
              <button type="submit" aria-label="Save title" disabled={rename.isPending} className="grid size-10 place-items-center rounded-lg bg-primary text-primary-foreground">
                <Check className="size-4" />
              </button>
              <button type="button" aria-label="Cancel" onClick={() => setEditing(false)} className="grid size-10 place-items-center rounded-lg border border-border">
                <X className="size-4" />
              </button>
            </form>
          ) : (
            story.title
          )
        }
        meta={
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="size-4" /> Created on {formatDate(story.created_at)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-4" /> Reading time ~{minutes} min
            </span>
            <span>
              {story.language} · {story.story_length} · {story.writing_style}
              {characters ? ` · ${characters} custom character${characters > 1 ? "s" : ""}` : ""}
            </span>
          </div>
        }
      />
    </div>
  );
}
