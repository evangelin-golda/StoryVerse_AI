import { z } from "zod";

import adventure from "@/assets/cover-adventure.jpg";
import children from "@/assets/cover-children.jpg";
import comedy from "@/assets/cover-comedy.jpg";
import fantasy from "@/assets/cover-fantasy.jpg";
import historical from "@/assets/cover-historical.jpg";
import horror from "@/assets/cover-horror.jpg";
import mystery from "@/assets/cover-mystery.jpg";
import romance from "@/assets/cover-romance.jpg";
import scifi from "@/assets/cover-scifi.jpg";
import thriller from "@/assets/cover-thriller.jpg";

export const GENRES = [
  "Fantasy",
  "Horror",
  "Romance",
  "Mystery",
  "Adventure",
  "Science Fiction",
  "Thriller",
  "Comedy",
  "Historical Fiction",
  "Children's Story",
] as const;

export const LANGUAGES = [
  "English",
  "Tamil",
  "Hindi",
  "Telugu",
  "Malayalam",
  "Kannada",
  "Spanish",
  "French",
  "German",
  "Arabic",
  "Japanese",
  "Chinese",
] as const;

export const LENGTHS = ["Short", "Medium", "Long"] as const;
export const STYLES = ["Simple", "Creative", "Cinematic", "Emotional", "Descriptive"] as const;

/** Approximate word targets the writer is asked to hit for each length. */
export const LENGTH_WORDS: Record<(typeof LENGTHS)[number], number> = {
  Short: 400,
  Medium: 900,
  Long: 1800,
};

/** Output token caps per length with generous headroom for multi-byte languages such as Tamil. */
export const LENGTH_MAX_TOKENS: Record<(typeof LENGTHS)[number], number> = {
  Short: 2500,
  Medium: 4500,
  Long: 8192,
};

const COVERS: Record<string, string> = {
  Fantasy: fantasy,
  Horror: horror,
  Romance: romance,
  Mystery: mystery,
  Adventure: adventure,
  "Science Fiction": scifi,
  Thriller: thriller,
  Comedy: comedy,
  "Historical Fiction": historical,
  "Children's Story": children,
};

/** Covers come from a fixed genre library; no image is generated per story. */
export function coverForGenre(genre: string): string {
  return COVERS[genre] ?? fantasy;
}

export const CHARACTER_MAX_LENGTHS = {
  name: 80,
  role: 80,
  age: 20,
  personality: 300,
  appearance: 300,
  abilities: 300,
  background: 600,
} as const;

export const characterSchema = z.object({
  name: z
    .string()
    .trim()
    .max(CHARACTER_MAX_LENGTHS.name, `Character name must be at most ${CHARACTER_MAX_LENGTHS.name} characters.`),
  role: z
    .string()
    .trim()
    .max(CHARACTER_MAX_LENGTHS.role, `Character role must be at most ${CHARACTER_MAX_LENGTHS.role} characters.`),
  age: z
    .string()
    .trim()
    .max(CHARACTER_MAX_LENGTHS.age, `Age must be at most ${CHARACTER_MAX_LENGTHS.age} characters.`),
  personality: z
    .string()
    .trim()
    .max(
      CHARACTER_MAX_LENGTHS.personality,
      `Personality must be at most ${CHARACTER_MAX_LENGTHS.personality} characters.`,
    ),
  appearance: z
    .string()
    .trim()
    .max(
      CHARACTER_MAX_LENGTHS.appearance,
      `Appearance must be at most ${CHARACTER_MAX_LENGTHS.appearance} characters.`,
    ),
  abilities: z
    .string()
    .trim()
    .max(
      CHARACTER_MAX_LENGTHS.abilities,
      `Special abilities must be at most ${CHARACTER_MAX_LENGTHS.abilities} characters.`,
    ),
  background: z
    .string()
    .trim()
    .max(
      CHARACTER_MAX_LENGTHS.background,
      `Background must be at most ${CHARACTER_MAX_LENGTHS.background} characters.`,
    ),
});
export type StoryCharacter = z.infer<typeof characterSchema>;

export const emptyCharacter: StoryCharacter = {
  name: "",
  role: "",
  age: "",
  personality: "",
  appearance: "",
  abilities: "",
  background: "",
};

export const storyInputSchema = z.object({
  title: z.string().trim().min(1, "Please give your story a title.").max(150),
  genre: z.enum(GENRES, { message: "Please choose a genre." }),
  description: z
    .string()
    .trim()
    .min(10, "Please describe your story situation in at least 10 characters.")
    .max(3000),
  characters: z.array(characterSchema).max(8),
  language: z.enum(LANGUAGES),
  storyLength: z.enum(LENGTHS),
  writingStyle: z.enum(STYLES),
  additionalInstructions: z.string().trim().max(1500),
});
export type StoryInput = z.infer<typeof storyInputSchema>;

/** Characters the user left entirely blank are dropped before sending or saving. */
export function filledCharacters(list: StoryCharacter[]): StoryCharacter[] {
  return list.filter((c) => Object.values(c).some((v) => v.trim() !== ""));
}

export const STORY_ERROR_MARK = "\n\n[[STORY_ERROR]]";

/**
 * Extracts safe story text from a raw stream buffer without exposing partial or complete
 * `STORY_ERROR_MARK` sequences while chunks arrive.
 */
export function parseStoryStreamText(
  rawText: string,
  finalFlush = false,
): { content: string; errorMessage: string | null } {
  const failAt = rawText.indexOf(STORY_ERROR_MARK);
  if (failAt !== -1) {
    return {
      content: rawText.slice(0, failAt),
      errorMessage:
        rawText.slice(failAt + STORY_ERROR_MARK.length).trim() ||
        "The storyteller ran into a problem. Please try again.",
    };
  }

  if (!finalFlush) {
    const maxPrefix = Math.min(rawText.length, STORY_ERROR_MARK.length - 1);
    for (let len = maxPrefix; len > 0; len--) {
      if (rawText.endsWith(STORY_ERROR_MARK.slice(0, len))) {
        return {
          content: rawText.slice(0, -len),
          errorMessage: null,
        };
      }
    }
  }

  return { content: rawText, errorMessage: null };
}
