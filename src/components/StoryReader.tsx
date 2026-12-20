import type { ReactNode } from "react";

import { coverForGenre } from "@/lib/story-options";

/** Renders story text: lines starting with "#" become chapter headings, the rest paragraphs. */
export function StoryContent({ content }: { content: string }) {
  const blocks = content
    .split(/\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  return (
    <div className="mx-auto max-w-[68ch] font-display text-[1.08rem] leading-8 text-foreground/90">
      {blocks.map((block, i) =>
        block.startsWith("#") ? (
          <h2 key={i} className="mt-10 mb-4 text-2xl text-foreground first:mt-0">
            {block.replace(/^#+\s*/, "").replace(/\*\*/g, "")}
          </h2>
        ) : (
          <p key={i} className="mb-5">
            {block.replace(/\*\*/g, "")}
          </p>
        ),
      )}
    </div>
  );
}

export function StoryReader({
  title,
  genre,
  content,
  meta,
  children,
}: {
  title: ReactNode;
  genre: string;
  content: string;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <article>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 text-3xl text-foreground sm:text-4xl">{title}</h1>
        <span className="rounded-full border border-violet/60 bg-violet/25 px-3 py-1 text-xs font-semibold text-foreground">
          {genre}
        </span>
      </div>
      {meta ? <div className="mt-3 text-sm text-muted-foreground">{meta}</div> : null}
      <div className="mt-6 overflow-hidden rounded-xl border border-border shadow-[0_0_40px_-12px_var(--primary)]">
        <img
          src={coverForGenre(genre)}
          alt={`${genre} story cover`}
          width={960}
          height={640}
          className="aspect-[21/9] w-full object-cover"
        />
      </div>
      <div className="panel mt-6 px-5 py-8 sm:px-10 sm:py-12">
        <StoryContent content={content} />
        {children}
      </div>
    </article>
  );
}
