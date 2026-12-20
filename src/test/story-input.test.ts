import { describe, expect, it } from "vitest";

import { filledCharacters, emptyCharacter, storyInputSchema } from "@/lib/story-options";

const valid = {
  title: "The Lost Kingdom",
  genre: "Fantasy",
  description: "A young boy discovers a magical door inside an abandoned castle.",
  characters: [],
  language: "Tamil",
  storyLength: "Short",
  writingStyle: "Cinematic",
  additionalInstructions: "",
};

describe("story details", () => {
  it("accepts a story with title, genre and situation and no characters", () => {
    expect(storyInputSchema.safeParse(valid).success).toBe(true);
  });

  it("requires a title, a genre and a story situation", () => {
    expect(storyInputSchema.safeParse({ ...valid, title: "  " }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...valid, genre: "" }).success).toBe(false);
    expect(storyInputSchema.safeParse({ ...valid, description: "" }).success).toBe(false);
  });

  it("ignores characters that were added but left blank", () => {
    const named = { ...emptyCharacter, name: "Aria" };
    expect(filledCharacters([{ ...emptyCharacter }, named])).toEqual([named]);
  });
});
