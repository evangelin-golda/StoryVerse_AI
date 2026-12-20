import { describe, expect, it } from "vitest";

import {
  CHARACTER_MAX_LENGTHS,
  GENRES,
  LANGUAGES,
  LENGTHS,
  LENGTH_MAX_TOKENS,
  STORY_ERROR_MARK,
  STYLES,
  coverForGenre,
  emptyCharacter,
  parseStoryStreamText,
  storyInputSchema,
} from "@/lib/story-options";

const baseInput = {
  title: "Moonlight Over Madurai",
  genre: "Fantasy",
  description: "A young weaver discovers a glowing star map hidden inside an ancient temple loom.",
  characters: [],
  language: "English",
  storyLength: "Medium",
  writingStyle: "Cinematic",
  additionalInstructions: "",
};

describe("storyInputSchema and character validation", () => {
  it("accepts valid English and Tamil story inputs across supported options", () => {
    for (const genre of GENRES) {
      expect(storyInputSchema.safeParse({ ...baseInput, genre }).success).toBe(true);
    }
    for (const language of LANGUAGES) {
      expect(storyInputSchema.safeParse({ ...baseInput, language }).success).toBe(true);
    }
    for (const storyLength of LENGTHS) {
      expect(storyInputSchema.safeParse({ ...baseInput, storyLength }).success).toBe(true);
      expect(LENGTH_MAX_TOKENS[storyLength]).toBeGreaterThan(0);
    }
    for (const writingStyle of STYLES) {
      expect(storyInputSchema.safeParse({ ...baseInput, writingStyle }).success).toBe(true);
    }

    const tamilWithChars = storyInputSchema.safeParse({
      ...baseInput,
      title: "நிலவு நகரம்",
      language: "Tamil",
      characters: [
        {
          ...emptyCharacter,
          name: "கயல்",
          role: "Protagonist",
          age: "19",
          personality: "Curious and courageous",
        },
      ],
      additionalInstructions: "End with hope.",
    });
    expect(tamilWithChars.success).toBe(true);
  });

  it("rejects missing required fields and excessive lengths", () => {
    expect(storyInputSchema.safeParse({ ...baseInput, title: "" }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...baseInput, title: "a".repeat(151) }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...baseInput, description: "Too short" }).success).toBe(
      false,
    );
    expect(
      storyInputSchema.safeParse({ ...baseInput, description: "a".repeat(3001) }).success,
    ).toBe(false);
    expect(
      storyInputSchema.safeParse({ ...baseInput, additionalInstructions: "a".repeat(1501) })
        .success,
    ).toBe(false);
  });

  it("rejects invalid genre, language, storyLength, or writingStyle values", () => {
    expect(storyInputSchema.safeParse({ ...baseInput, genre: "Cyberpunk" }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...baseInput, language: "Klingon" }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...baseInput, storyLength: "Epic" }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...baseInput, writingStyle: "Robotic" }).success).toBe(
      false,
    );
  });

  it("enforces character array max count and per-field CHARACTER_MAX_LENGTHS", () => {
    const nineChars = Array.from({ length: 9 }, (_, i) => ({
      ...emptyCharacter,
      name: `Hero ${i + 1}`,
    }));
    expect(storyInputSchema.safeParse({ ...baseInput, characters: nineChars }).success).toBe(false);

    for (const [field, max] of Object.entries(CHARACTER_MAX_LENGTHS)) {
      const invalidChar = { ...emptyCharacter, [field]: "x".repeat(max + 1) };
      const res = storyInputSchema.safeParse({ ...baseInput, characters: [invalidChar] });
      expect(res.success).toBe(false);
    }
  });

  it("falls back to fantasy cover for unknown genres", () => {
    expect(coverForGenre("Unknown Genre")).toBe(coverForGenre("Fantasy"));
  });
});

describe("parseStoryStreamText", () => {
  it("returns full story text when no error marker is present", () => {
    expect(parseStoryStreamText("## Chapter 1\n\nOnce upon a time.", false)).toEqual({
      content: "## Chapter 1\n\nOnce upon a time.",
      errorMessage: null,
    });
  });

  it("withholds partial STORY_ERROR_MARK prefixes until more chunks arrive or stream flushes", () => {
    const prefix = STORY_ERROR_MARK.slice(0, 6); // "\n\n[[ST"
    const streaming = parseStoryStreamText(`The stars shone.${prefix}`, false);
    expect(streaming).toEqual({
      content: "The stars shone.",
      errorMessage: null,
    });

    // If the stream ends cleanly with trailing newlines that were not a marker, finalFlush releases them.
    const endedNormally = parseStoryStreamText("The stars shone.\n\n", true);
    expect(endedNormally).toEqual({
      content: "The stars shone.\n\n",
      errorMessage: null,
    });
  });

  it("strips complete STORY_ERROR_MARK and extracts the error message", () => {
    const buffered = `Chapter text.${STORY_ERROR_MARK}AI credits have run out.`;
    expect(parseStoryStreamText(buffered, false)).toEqual({
      content: "Chapter text.",
      errorMessage: "AI credits have run out.",
    });
  });

  it("provides a default error message when STORY_ERROR_MARK has an empty message", () => {
    expect(parseStoryStreamText(`Partial${STORY_ERROR_MARK}`, true)).toEqual({
      content: "Partial",
      errorMessage: "The storyteller ran into a problem. Please try again.",
    });
  });
});
