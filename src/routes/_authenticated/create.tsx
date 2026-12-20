import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  Trash2,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { StoryReader } from "@/components/StoryReader";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import {
  CHARACTER_MAX_LENGTHS,
  GENRES,
  LANGUAGES,
  LENGTHS,
  STYLES,
  emptyCharacter,
  parseStoryStreamText,
  storyInputSchema,
  type StoryCharacter,
  type StoryInput,
} from "@/lib/story-options";

export const Route = createFileRoute("/_authenticated/create")({
  head: () => ({
    meta: [
      { title: "Create Your Own Story — StoryVerse AI" },
      { name: "description", content: "Describe your idea and let AI bring your story to life." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Create Your Own Story — StoryVerse AI" },
      { property: "og:description", content: "Describe your idea and let AI bring your story to life." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CreateStory,
});

type FormState = {
  title: string;
  genre: string;
  description: string;
  characters: StoryCharacter[];
  language: string;
  storyLength: string;
  writingStyle: string;
  additionalInstructions: string;
};

const initial: FormState = {
  title: "",
  genre: "",
  description: "",
  characters: [],
  language: "English",
  storyLength: "Medium",
  writingStyle: "Creative",
  additionalInstructions: "",
};

const characterFields: { key: keyof StoryCharacter; label: string; placeholder: string; wide?: boolean }[] = [
  { key: "name", label: "Character name", placeholder: "e.g. Aria" },
  { key: "role", label: "Character role", placeholder: "e.g. Young explorer" },
  { key: "age", label: "Age (optional)", placeholder: "e.g. 16" },
  { key: "personality", label: "Personality", placeholder: "e.g. Brave, curious, stubborn" },
  { key: "appearance", label: "Physical appearance", placeholder: "e.g. Silver hair, green cloak" },
  { key: "abilities", label: "Special abilities", placeholder: "e.g. Can read ancient runes" },
  { key: "background", label: "Background description", placeholder: "Where do they come from? What do they want?", wide: true },
];

function Choice({
  id,
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: readonly string[];
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full bg-background/50">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type GenerationStatus = "idle" | "generating" | "completed" | "failed" | "cancelled";

function CreateStory() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [charsOpen, setCharsOpen] = useState(false);
  const [view, setView] = useState<"form" | "story">("form");
  const [generationStatus, setGenerationStatus] = useState<GenerationStatus>("idle");
  const [content, setContent] = useState("");
  const [used, setUsed] = useState<StoryInput | null>(null);
  const [saved, setSaved] = useState(false);
  const runRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const generating = generationStatus === "generating";

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const setCharacter = (index: number, key: keyof StoryCharacter, value: string) =>
    set(
      "characters",
      form.characters.map((c, i) => (i === index ? { ...c, [key]: value } : c)),
    );

  function stopGeneration() {
    abortRef.current?.abort();
  }

  async function generate(input: StoryInput) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const run = ++runRef.current;
    setUsed(input);
    setContent("");
    setSaved(false); // a new version is never tied to an already saved story
    setGenerationStatus("generating");
    setView("story");
    window.scrollTo({ top: 0 });
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/generate-story", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${data.session?.access_token ?? ""}`,
        },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error((await response.text()) || "The story could not be created.");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        if (run !== runRef.current) return;
        const parsedChunk = parseStoryStreamText(text, false);
        setContent(parsedChunk.content);
      }
      text += decoder.decode();
      if (run !== runRef.current) return;

      const finalResult = parseStoryStreamText(text, true);
      setContent(finalResult.content);
      if (finalResult.errorMessage !== null) {
        throw new Error(finalResult.errorMessage);
      }
      if (!finalResult.content.trim()) {
        throw new Error("The storyteller returned an empty story. Please try again.");
      }
      setGenerationStatus("completed");
    } catch (err) {
      if (run !== runRef.current) return;
      if (err instanceof DOMException && err.name === "AbortError") {
        setGenerationStatus("cancelled");
        toast.info("Story generation stopped.");
      } else {
        setGenerationStatus("failed");
        toast.error(err instanceof Error ? err.message : "The story could not be created.");
      }
      setContent((c) => {
        if (!c.trim()) setView("form");
        return c;
      });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const activeCharacters: StoryCharacter[] = [];
    const charIndexMap: number[] = [];
    form.characters.forEach((c, idx) => {
      if (Object.values(c).some((v) => v.trim() !== "")) {
        activeCharacters.push(c);
        charIndexMap.push(idx);
      }
    });

    const parsed = storyInputSchema.safeParse({
      ...form,
      characters: activeCharacters,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      let hasCharacterError = false;
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "characters" && typeof issue.path[1] === "number") {
          const originalIdx = charIndexMap[issue.path[1]];
          const fieldKey = typeof issue.path[2] === "string" ? issue.path[2] : "";
          if (originalIdx !== undefined && fieldKey) {
            next[`characters.${originalIdx}.${fieldKey}`] ??= issue.message;
            hasCharacterError = true;
          } else {
            next["characters"] ??= issue.message;
            hasCharacterError = true;
          }
          continue;
        }
        const key = String(issue.path[0] ?? "form");
        next[key] ??= issue.message;
      }
      setErrors(next);
      if (hasCharacterError) setCharsOpen(true);
      toast.error("Please fill in the required story details.");
      return;
    }
    setErrors({});
    void generate(parsed.data);
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!used || generationStatus !== "completed" || !content.trim()) {
        throw new Error("Please finish generating a complete story before saving.");
      }
      const { error } = await supabase.from("stories").insert({
        title: used.title,
        genre: used.genre,
        description: used.description,
        characters: used.characters.length ? used.characters : null,
        language: used.language,
        story_length: used.storyLength,
        writing_style: used.writingStyle,
        additional_instructions: used.additionalInstructions || null,
        content,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ["stories"] });
      toast.success("Story saved to your library.");
    },
    onError: () => toast.error("We couldn't save your story. Please try again."),
  });

  if (view === "story" && used) {
    const canSave = generationStatus === "completed" && content.trim() !== "";
    const canCopy = !generating && content.trim() !== "";
    const actionClass = "btn-ghost-glow inline-flex items-center gap-2 px-4 py-2 text-sm font-medium disabled:opacity-50";
    return (
      <div>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link to="/dashboard" className={actionClass}>
            <ArrowLeft className="size-4" /> Back to Dashboard
          </Link>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!canSave || saved || save.isPending}
              onClick={() => save.mutate()}
              className="inline-flex items-center gap-2 rounded-full bg-success px-5 py-2 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-6px_var(--success)] transition hover:brightness-110 disabled:opacity-60"
            >
              {save.isPending ? <Loader2 className="size-4 animate-spin" /> : saved ? <Check className="size-4" /> : <Save className="size-4" />}
              {saved ? "Saved" : "Save Story"}
            </button>
            <button
              type="button"
              disabled={!canCopy}
              onClick={async () => {
                await navigator.clipboard.writeText(`${used.title}\n\n${content}`);
                toast.success("Story copied.");
              }}
              className={actionClass}
            >
              <Copy className="size-4" /> Copy Story
            </button>
            <button type="button" disabled={generating} onClick={() => void generate(used)} className={actionClass}>
              <RefreshCw className="size-4" /> Regenerate Story
            </button>
            {generating ? (
              <button type="button" onClick={stopGeneration} className={actionClass}>
                <Square className="size-4" /> Stop Generating
              </button>
            ) : null}
            <button type="button" disabled={generating} onClick={() => setView("form")} className={actionClass}>
              <Pencil className="size-4" /> Edit Details
            </button>
          </div>
        </div>

        <StoryReader title={used.title} genre={used.genre} content={content}>
          {generating ? (
            <div role="status" className="mx-auto mt-6 flex max-w-[68ch] items-center gap-3 text-sm text-muted-foreground">
              <span className="relative grid size-9 place-items-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-primary/40" />
                <Sparkles className="relative size-5 text-electric" />
              </span>
              {content ? "Your story is still being written…" : "Weaving your story from stardust…"}
            </div>
          ) : generationStatus === "cancelled" || generationStatus === "failed" ? (
            <p role="status" className="mx-auto mt-6 max-w-[68ch] text-sm text-muted-foreground">
              {generationStatus === "cancelled"
                ? "Story generation was stopped before completion. Regenerate to create a complete story before saving."
                : "Story generation did not finish cleanly. Regenerate to create a complete story before saving."}
            </p>
          ) : null}
        </StoryReader>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl sm:text-4xl">Create Your Own Story</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Give your imagination a direction, and let AI bring your story to life.
      </p>

      <form onSubmit={onSubmit} noValidate className="panel mt-7 flex flex-col gap-7 p-5 sm:p-8">
        <section className="grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="grid gap-2">
            <Label htmlFor="title">
              Story Title <span className="text-destructive">*</span>
            </Label>
            <Input
              id="title"
              value={form.title}
              maxLength={150}
              onChange={(e) => set("title", e.target.value)}
              placeholder="e.g. The Mystery of the Forgotten Kingdom"
              aria-invalid={Boolean(errors["title"])}
              className="bg-background/50"
            />
            {errors["title"] ? <p className="text-xs text-destructive">{errors["title"]}</p> : null}
          </div>
          <div>
            <Choice id="genre" label="Genre *" value={form.genre} options={GENRES} placeholder="Choose a genre" onChange={(v) => set("genre", v)} />
            {errors["genre"] ? <p className="mt-2 text-xs text-destructive">{errors["genre"]}</p> : null}
          </div>
          <div className="grid gap-2 md:col-span-2">
            <Label htmlFor="description">
              Story Situation <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="description"
              rows={5}
              value={form.description}
              maxLength={3000}
              onChange={(e) => set("description", e.target.value)}
              placeholder="Describe what you want in your story. e.g. A young boy discovers a mysterious magical door inside an abandoned castle."
              aria-invalid={Boolean(errors["description"])}
              className="bg-background/50"
            />
            {errors["description"] ? <p className="text-xs text-destructive">{errors["description"]}</p> : null}
          </div>
        </section>

        <Collapsible open={charsOpen} onOpenChange={setCharsOpen} className="rounded-xl border border-border bg-surface/60">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
            <CollapsibleTrigger className="flex min-w-0 items-center gap-3 text-left text-sm font-semibold">
              <Users className="size-5 shrink-0 text-electric" />
              <span className="min-w-0">
                Customize Your Characters (Optional)
                <span className="block text-xs font-normal text-muted-foreground">
                  Leave this empty and AI will invent fitting characters for you.
                </span>
              </span>
              <ChevronDown className={`size-4 shrink-0 transition-transform ${charsOpen ? "rotate-180" : ""}`} />
            </CollapsibleTrigger>
            <button
              type="button"
              disabled={form.characters.length >= 8}
              onClick={() => {
                set("characters", [...form.characters, { ...emptyCharacter }]);
                setCharsOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/60 bg-primary/20 px-3 py-2 text-xs font-semibold transition-colors hover:bg-primary/40 disabled:opacity-50"
            >
              <Plus className="size-4" /> Add Character
            </button>
          </div>
          <CollapsibleContent>
            <div className="flex flex-col gap-4 border-t border-border p-4">
              {form.characters.length === 0 ? (
                <p className="text-sm text-muted-foreground">No characters added yet.</p>
              ) : null}
              {form.characters.map((c, i) => (
                <fieldset key={i} className="rounded-lg border border-border bg-card/70 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <legend className="text-sm font-semibold">Character {i + 1}</legend>
                    <button
                      type="button"
                      onClick={() => set("characters", form.characters.filter((_, j) => j !== i))}
                      className="inline-flex items-center gap-1.5 text-xs text-destructive hover:underline"
                    >
                      <Trash2 className="size-3.5" /> Remove
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {characterFields.map((f) => {
                      const errKey = `characters.${i}.${f.key}`;
                      const errMsg = errors[errKey];
                      const maxLen = CHARACTER_MAX_LENGTHS[f.key];
                      return (
                        <div key={f.key} className={`grid gap-1.5 ${f.wide ? "sm:col-span-2 lg:col-span-3" : ""}`}>
                          <Label htmlFor={`c${i}-${f.key}`} className="text-xs text-muted-foreground">
                            {f.label}
                          </Label>
                          {f.wide ? (
                            <Textarea
                              id={`c${i}-${f.key}`}
                              rows={2}
                              maxLength={maxLen}
                              value={c[f.key]}
                              placeholder={f.placeholder}
                              aria-invalid={Boolean(errMsg)}
                              onChange={(e) => setCharacter(i, f.key, e.target.value)}
                              className="bg-background/50"
                            />
                          ) : (
                            <Input
                              id={`c${i}-${f.key}`}
                              maxLength={maxLen}
                              value={c[f.key]}
                              placeholder={f.placeholder}
                              aria-invalid={Boolean(errMsg)}
                              onChange={(e) => setCharacter(i, f.key, e.target.value)}
                              className="bg-background/50"
                            />
                          )}
                          {errMsg ? <p className="text-xs text-destructive">{errMsg}</p> : null}
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>

        <section className="grid gap-5 sm:grid-cols-3">
          <Choice id="language" label="Language" value={form.language} options={LANGUAGES} onChange={(v) => set("language", v)} />
          <Choice id="length" label="Story Length" value={form.storyLength} options={LENGTHS} onChange={(v) => set("storyLength", v)} />
          <Choice id="style" label="Writing Style" value={form.writingStyle} options={STYLES} onChange={(v) => set("writingStyle", v)} />
          <div className="grid gap-2 sm:col-span-3">
            <Label htmlFor="extra">Additional Instructions (Optional)</Label>
            <Textarea
              id="extra"
              rows={3}
              value={form.additionalInstructions}
              maxLength={1500}
              onChange={(e) => set("additionalInstructions", e.target.value)}
              placeholder="Anything specific? e.g. End with a surprising twist."
              className="bg-background/50"
            />
          </div>
        </section>

        <button type="submit" className="btn-glow mx-auto inline-flex items-center gap-2.5 px-10 py-4 text-base font-semibold">
          <Sparkles className="size-5" /> Generate My Story
        </button>
      </form>
    </div>
  );
}
