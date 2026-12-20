import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getClaimsMock, createClientMock } = vi.hoisted(() => {
  const getClaimsMock = vi.fn();
  const createClientMock = vi.fn(
    (
      _url: string,
      _key: string,
      _options?: { global?: { fetch?: typeof fetch }; auth?: Record<string, unknown> },
    ) => ({
      auth: {
        getClaims: getClaimsMock,
      },
    }),
  );
  return { getClaimsMock, createClientMock };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

import { emptyCharacter } from "@/lib/story-options";
import {
  GENERATION_TIMEOUT_MS,
  GenerationTimeoutError,
  MAX_GENERATE_BODY_BYTES,
  acquireUserGenerationSlot,
  buildStoryMessages,
  buildStoryPrompt,
  createGenerationSignal,
  readJsonBodyWithLimit,
  userIdFromRequest,
} from "@/lib/story.server";

describe("userIdFromRequest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_dummy_key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns null when authorization header is missing, non-Bearer, or malformed JWT", async () => {
    expect(await userIdFromRequest(new Request("http://localhost/api"))).toBeNull();
    expect(
      await userIdFromRequest(
        new Request("http://localhost/api", { headers: { authorization: "Basic abc" } }),
      ),
    ).toBeNull();
    expect(
      await userIdFromRequest(
        new Request("http://localhost/api", { headers: { authorization: "Bearer not-a-jwt" } }),
      ),
    ).toBeNull();
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("returns null when getClaims rejects or omits sub", async () => {
    getClaimsMock.mockResolvedValueOnce({ data: null, error: new Error("expired") });
    const expiredReq = new Request("http://localhost/api", {
      headers: { authorization: "Bearer aaa.bbb.ccc" },
    });
    expect(await userIdFromRequest(expiredReq)).toBeNull();

    getClaimsMock.mockResolvedValueOnce({ data: { claims: {} }, error: null });
    expect(await userIdFromRequest(expiredReq)).toBeNull();
  });

  it("verifies JWT via getClaims and falls back to VITE_SUPABASE_* variables", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("VITE_SUPABASE_URL", "https://fallback.example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fallback");

    getClaimsMock.mockResolvedValueOnce({
      data: { claims: { sub: "verified-user-42" } },
      error: null,
    });

    const req = new Request("http://localhost/api", {
      headers: { authorization: "Bearer header.payload.sig" },
    });
    expect(await userIdFromRequest(req)).toBe("verified-user-42");
    expect(createClientMock).toHaveBeenCalledWith(
      "https://fallback.example.supabase.co",
      "sb_publishable_fallback",
      expect.objectContaining({
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    );
  });

  it("strips Authorization Bearer header when fetch wrapper sees sb_publishable_ key", async () => {
    getClaimsMock.mockResolvedValueOnce({
      data: { claims: { sub: "user-fetch" } },
      error: null,
    });
    const fetchSpy = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchSpy);

    const req = new Request("http://localhost/api", {
      headers: { authorization: "Bearer a.b.c" },
    });
    await userIdFromRequest(req);

    const clientOptions = createClientMock.mock.calls[0]?.[2] as
      | { global?: { fetch?: typeof fetch } }
      | undefined;
    expect(clientOptions?.global?.fetch).toBeTypeOf("function");

    await clientOptions?.global?.fetch?.("https://example.supabase.co/auth/v1/user", {
      headers: { Authorization: "Bearer sb_publishable_dummy_key" },
    });

    const forwardedInit = fetchSpy.mock.calls[0]?.[1] as { headers: Headers };
    expect(forwardedInit.headers.get("apikey")).toBe("sb_publishable_dummy_key");
    expect(forwardedInit.headers.get("Authorization")).toBeNull();

    vi.unstubAllGlobals();
  });
});

describe("readJsonBodyWithLimit", () => {
  it("parses valid JSON within the 32 KB limit", async () => {
    const req = new Request("http://localhost/api", {
      method: "POST",
      body: JSON.stringify({ title: "Starlight" }),
    });
    expect(await readJsonBodyWithLimit(req)).toEqual({
      ok: true,
      data: { title: "Starlight" },
    });
  });

  it("returns invalid_json for malformed JSON or missing body", async () => {
    const badJson = new Request("http://localhost/api", {
      method: "POST",
      body: "{bad json",
    });
    expect(await readJsonBodyWithLimit(badJson)).toEqual({ ok: false, reason: "invalid_json" });

    const emptyReq = new Request("http://localhost/api", { method: "POST" });
    expect(await readJsonBodyWithLimit(emptyReq)).toEqual({ ok: false, reason: "invalid_json" });
  });

  it("rejects requests exceeding 32 KB via Content-Length or streamed byte count", async () => {
    const tooBigHeader = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-length": String(MAX_GENERATE_BODY_BYTES + 1) },
      body: JSON.stringify({ title: "Small" }),
    });
    expect(await readJsonBodyWithLimit(tooBigHeader)).toEqual({ ok: false, reason: "too_large" });

    // Missing or misleading Content-Length header with streamed body > 32 KB
    const oversizedPayload = new TextEncoder().encode(
      JSON.stringify({ description: "x".repeat(MAX_GENERATE_BODY_BYTES + 500) }),
    );
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(oversizedPayload.subarray(0, 16_384));
        controller.enqueue(oversizedPayload.subarray(16_384));
        controller.close();
      },
    });
    const lyingHeaderReq = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-length": "100" },
      body: stream,
      duplex: "half",
    } as RequestInit);

    expect(await readJsonBodyWithLimit(lyingHeaderReq)).toEqual({
      ok: false,
      reason: "too_large",
    });
  });
});

describe("buildStoryMessages", () => {
  it("constructs system and user prompts with Tamil, length, characters, and extra wishes", () => {
    const messages = buildStoryMessages({
      title: "கடல் நட்சத்திரம்",
      genre: "Fantasy",
      description: "A young sailor finds a glowing pearl beneath the waves.",
      characters: [
        { ...emptyCharacter },
        {
          ...emptyCharacter,
          name: "Iniyan",
          role: "Navigator",
          age: "20",
          personality: "Calm",
          appearance: "Blue cloak",
          abilities: "Reads starlight",
          background: "Grew up near Rameswaram.",
        },
      ],
      language: "Tamil",
      storyLength: "Long",
      writingStyle: "Descriptive",
      additionalInstructions: "Keep dialogue poetic.",
    });

    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("Write the whole story in Tamil");
    expect(messages[0]?.content).toContain("Genre: Fantasy");
    expect(messages[0]?.content).toContain("Writing style: Descriptive");
    expect(messages[0]?.content).toContain("about 1800 words");

    expect(messages[1]?.role).toBe("user");
    expect(messages[1]?.content).toContain("Title: கடல் நட்சத்திரம்");
    expect(messages[1]?.content).toContain("Name: Iniyan");
    expect(messages[1]?.content).not.toContain("Character 2:");
    expect(messages[1]?.content).toContain("Extra wishes: Keep dialogue poetic.");

    const prompt = buildStoryPrompt({
      title: "கடல் நட்சத்திரம்",
      genre: "Fantasy",
      description: "A young sailor finds a glowing pearl beneath the waves.",
      characters: [{ ...emptyCharacter }],
      language: "Tamil",
      storyLength: "Short",
      writingStyle: "Cinematic",
      additionalInstructions: "",
    });
    expect(prompt.systemInstruction).toContain("Write the whole story in Tamil");
    expect(prompt.systemInstruction).toContain("about 400 words");
    expect(prompt.userPrompt).toContain("None provided. Invent fitting, memorable characters yourself.");
  });
});

describe("acquireUserGenerationSlot", () => {
  it("allows 5 requests in 60s, blocks concurrent and 6th requests, then resets after window", () => {
    const userId = "slot-unit-test-user";
    const t0 = 1_000_000;

    // 1st active slot blocks concurrent 2nd request
    const first = acquireUserGenerationSlot(userId, t0);
    expect(first.allowed).toBe(true);
    const concurrent = acquireUserGenerationSlot(userId, t0 + 100);
    expect(concurrent).toEqual({
      allowed: false,
      retryAfterSeconds: 5,
      reason: "concurrent",
    });
    if (first.allowed) first.release();

    // Requests 2..5 succeed sequentially
    for (let i = 1; i < 5; i++) {
      const slot = acquireUserGenerationSlot(userId, t0 + i * 1000);
      expect(slot.allowed).toBe(true);
      if (slot.allowed) slot.release();
    }

    // 6th request within 60s is rate-limited
    const sixth = acquireUserGenerationSlot(userId, t0 + 10_000);
    expect(sixth.allowed).toBe(false);
    if (!sixth.allowed) {
      expect(sixth.reason).toBe("rate");
      expect(sixth.retryAfterSeconds).toBe(50);
    }

    // After 60_000 ms window passes, user is allowed again
    const afterWindow = acquireUserGenerationSlot(userId, t0 + 60_001);
    expect(afterWindow.allowed).toBe(true);
    if (afterWindow.allowed) afterWindow.release();
  });
});

describe("createGenerationSignal", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("propagates client request cancellation without marking timeout", () => {
    const clientController = new AbortController();
    const combined = createGenerationSignal(clientController.signal, GENERATION_TIMEOUT_MS);

    expect(combined.signal.aborted).toBe(false);
    clientController.abort("user-stopped");

    expect(combined.signal.aborted).toBe(true);
    expect(combined.isTimedOut()).toBe(false);
    combined.cleanup();
  });

  it("marks timedOut and aborts with GenerationTimeoutError after timeoutMs", () => {
    vi.useFakeTimers();
    const clientController = new AbortController();
    const combined = createGenerationSignal(clientController.signal, 90_000);

    vi.advanceTimersByTime(89_999);
    expect(combined.signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);
    expect(combined.signal.aborted).toBe(true);
    expect(combined.isTimedOut()).toBe(true);
    expect(combined.signal.reason).toBeInstanceOf(GenerationTimeoutError);
    combined.cleanup();
  });
});
