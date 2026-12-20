import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, FinishReason, ThinkingLevel } from "@google/genai";
import { APIConnectionError, APIError as GroqApiError } from "groq-sdk";

const {
  getClaimsMock,
  createClientMock,
  generateContentStreamMock,
  googleGenAIConstructorMock,
  groqCompletionsCreateMock,
  groqConstructorMock,
} = vi.hoisted(() => {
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
  const generateContentStreamMock = vi.fn();
  const googleGenAIConstructorMock = vi.fn(function (this: unknown, _options?: { apiKey?: string }) {
    return {
      models: {
        generateContentStream: generateContentStreamMock,
      },
    };
  });
  const groqCompletionsCreateMock = vi.fn();
  const groqConstructorMock = vi.fn(function (this: unknown, _options?: { apiKey?: string }) {
    return {
      chat: {
        completions: {
          create: groqCompletionsCreateMock,
        },
      },
    };
  });
  return {
    getClaimsMock,
    createClientMock,
    generateContentStreamMock,
    googleGenAIConstructorMock,
    groqCompletionsCreateMock,
    groqConstructorMock,
  };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: googleGenAIConstructorMock,
  };
});

vi.mock("groq-sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("groq-sdk")>();
  return {
    ...actual,
    default: groqConstructorMock,
  };
});

import { LENGTH_MAX_TOKENS, STORY_ERROR_MARK } from "@/lib/story-options";
import { MAX_GENERATE_BODY_BYTES } from "@/lib/story.server";
import { Route as GenerateStoryRoute } from "@/routes/api/generate-story";

const validBody = {
  title: "The Celestial Library",
  genre: "Fantasy",
  description: "An apprentice archivist opens a forbidden ledger that rewrites the sky.",
  characters: [],
  language: "English",
  storyLength: "Short",
  writingStyle: "Cinematic",
  additionalInstructions: "",
};

function getPostHandler() {
  const handlers = GenerateStoryRoute.options.server?.handlers;
  const handler =
    typeof handlers === "object" && handlers !== null && "POST" in handlers
      ? handlers.POST
      : undefined;
  if (typeof handler !== "function") {
    throw new Error("POST handler is missing on /api/generate-story route");
  }
  return handler as (ctx: { request: Request }) => Promise<Response>;
}

function makeAuthRequest(
  body: unknown,
  token = "header.payload.signature",
  extraHeaders: Record<string, string> = {},
) {
  return new Request("http://localhost/api/generate-story", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...extraHeaders,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function mockAuthenticatedUser(userId: string) {
  getClaimsMock.mockResolvedValue({
    data: { claims: { sub: userId } },
    error: null,
  });
}

type MockGeminiChunk = {
  text?: string;
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{ finishReason?: FinishReason }>;
};

function createGeminiTextStream(chunks: Array<string | MockGeminiChunk>) {
  return (async function* () {
    for (const chunk of chunks) {
      yield typeof chunk === "string" ? { text: chunk } : chunk;
    }
  })();
}

type MockGroqChunk = {
  choices: Array<{
    delta?: { content?: string | null };
    finish_reason?: "stop" | "length" | null;
  }>;
};

function createGroqTextStream(chunks: Array<string | MockGroqChunk>) {
  return (async function* () {
    for (const chunk of chunks) {
      yield typeof chunk === "string"
        ? { choices: [{ delta: { content: chunk }, finish_reason: null }] }
        : chunk;
    }
  })();
}

describe("POST /api/generate-story (Gemini primary + Groq fallback)", () => {
  const postHandler = getPostHandler();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_dummy_key");
    vi.stubEnv("GEMINI_API_KEY", "dummy-gemini-key");
    vi.stubEnv("GROQ_API_KEY", "dummy-groq-key");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("returns 401 when auth token is missing or invalid", async () => {
    const noAuthReq = new Request("http://localhost/api/generate-story", {
      method: "POST",
      body: JSON.stringify(validBody),
    });
    const res1 = await postHandler({ request: noAuthReq });
    expect(res1.status).toBe(401);

    getClaimsMock.mockResolvedValueOnce({ data: null, error: new Error("invalid jwt") });
    const res2 = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res2.status).toBe(401);
    expect(generateContentStreamMock).not.toHaveBeenCalled();
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();
  });

  it("returns 400 for malformed JSON or invalid story fields", async () => {
    mockAuthenticatedUser("user-validation");

    const badJsonRes = await postHandler({ request: makeAuthRequest("{broken") });
    expect(badJsonRes.status).toBe(400);

    const invalidGenreRes = await postHandler({
      request: makeAuthRequest({ ...validBody, genre: "InvalidGenre" }),
    });
    expect(invalidGenreRes.status).toBe(400);

    const missingTitleRes = await postHandler({
      request: makeAuthRequest({ ...validBody, title: "   " }),
    });
    expect(missingTitleRes.status).toBe(400);
    expect(generateContentStreamMock).not.toHaveBeenCalled();
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();
  });

  it("returns 413 when request body exceeds 32 KB", async () => {
    mockAuthenticatedUser("user-size-limit");

    const oversized = {
      ...validBody,
      extraPadding: "a".repeat(MAX_GENERATE_BODY_BYTES + 200),
    };
    const res = await postHandler({ request: makeAuthRequest(oversized) });
    expect(res.status).toBe(413);
    expect(generateContentStreamMock).not.toHaveBeenCalled();
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();
  });

  it("returns 503 when GEMINI_API_KEY is missing", async () => {
    mockAuthenticatedUser("user-missing-key");
    vi.stubEnv("GEMINI_API_KEY", "");

    const res = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res.status).toBe(503);
    expect(generateContentStreamMock).not.toHaveBeenCalled();
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();
  });

  it("streams English stories from Gemini without calling Groq", async () => {
    mockAuthenticatedUser("user-english-stream");
    generateContentStreamMock.mockResolvedValueOnce(
      createGeminiTextStream([
        "## Chapter 1\n\n",
        {
          text: "The stars whispered across the sky.",
          candidates: [{ finishReason: FinishReason.STOP }],
        },
      ]),
    );

    const res = await postHandler({
      request: makeAuthRequest({ ...validBody, storyLength: "Long" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(await res.text()).toBe("## Chapter 1\n\nThe stars whispered across the sky.");

    expect(googleGenAIConstructorMock).toHaveBeenCalledWith({ apiKey: "dummy-gemini-key" });
    expect(generateContentStreamMock).toHaveBeenCalledWith({
      model: "gemini-3.8-flash",
      contents: expect.stringContaining("Title: The Celestial Library"),
      config: expect.objectContaining({
        systemInstruction: expect.stringContaining("Write the whole story in English"),
        maxOutputTokens: LENGTH_MAX_TOKENS.Long,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        abortSignal: expect.any(AbortSignal),
      }),
    });
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();
  });

  it("streams Tamil stories from Gemini and falls back to Groq for Tamil and English prompts", async () => {
    mockAuthenticatedUser("verified-jwt-user");
    generateContentStreamMock.mockResolvedValueOnce(
      createGeminiTextStream(["## அத்தியாயம் 1\n\n", "நட்சத்திரம் ஒளிர்ந்தது."]),
    );

    const spoofedTamil = {
      ...validBody,
      language: "Tamil",
      storyLength: "Medium",
      userId: "spoofed-attacker-id",
      user_id: "spoofed-attacker-id",
    };
    const geminiRes = await postHandler({ request: makeAuthRequest(spoofedTamil) });

    expect(geminiRes.status).toBe(200);
    expect(await geminiRes.text()).toBe("## அத்தியாயம் 1\n\nநட்சத்திரம் ஒளிர்ந்தது.");
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();

    const geminiArg = generateContentStreamMock.mock.calls[0]?.[0] as {
      contents: string;
      config: { systemInstruction: string; maxOutputTokens: number };
    };
    expect(geminiArg.config.systemInstruction).toContain("Write the whole story in Tamil");
    expect(geminiArg.config.maxOutputTokens).toBe(LENGTH_MAX_TOKENS.Medium);
    expect(geminiArg.contents).not.toContain("spoofed-attacker-id");

    // Verify Tamil prompt and Short token cap also map properly when falling back to Groq.
    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Service unavailable", status: 503 }),
    );
    groqCompletionsCreateMock.mockResolvedValueOnce(
      createGroqTextStream(["## அத்தியாயம் 1\n\n", "வானம் பேசியது."]),
    );

    const groqTamilRes = await postHandler({
      request: makeAuthRequest({ ...spoofedTamil, storyLength: "Short" }),
    });
    expect(groqTamilRes.status).toBe(200);
    expect(await groqTamilRes.text()).toBe("## அத்தியாயம் 1\n\nவானம் பேசியது.");

    expect(groqConstructorMock).toHaveBeenCalledWith({ apiKey: "dummy-groq-key" });
    expect(groqCompletionsCreateMock).toHaveBeenCalledWith(
      {
        model: "openai/gpt-oss-120b",
        messages: [
          {
            role: "system",
            content: expect.stringContaining("Write the whole story in Tamil"),
          },
          {
            role: "user",
            content: expect.stringContaining("Title: The Celestial Library"),
          },
        ],
        max_completion_tokens: LENGTH_MAX_TOKENS.Short,
        stream: true,
      },
      { signal: expect.any(AbortSignal) },
    );
    const groqMessages = (
      groqCompletionsCreateMock.mock.calls[0]?.[0] as {
        messages: Array<{ role: string; content: string }>;
      }
    ).messages;
    expect(groqMessages[1]?.content).not.toContain("spoofed-attacker-id");
  });

  it("falls back to Groq when Gemini returns 503 before first content (connect error or pre-first-chunk stream error)", async () => {
    mockAuthenticatedUser("user-fallback-503");

    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "High demand", status: 503 }),
    );
    groqCompletionsCreateMock.mockResolvedValueOnce(
      createGroqTextStream(["Once upon a falling star, ", "a secret book awoke."]),
    );

    const res1 = await postHandler({
      request: makeAuthRequest({ ...validBody, storyLength: "Long" }),
    });
    expect(res1.status).toBe(200);
    expect(await res1.text()).toBe("Once upon a falling star, a secret book awoke.");
    expect(groqCompletionsCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "openai/gpt-oss-120b",
        max_completion_tokens: LENGTH_MAX_TOKENS.Long,
        stream: true,
      }),
      { signal: expect.any(AbortSignal) },
    );

    // Also verify failover when stream opens cleanly, emits empty text, and fails 503 before first chunk.
    generateContentStreamMock.mockResolvedValueOnce(
      (async function* () {
        yield { text: "" };
        throw new ApiError({ message: "Upstream reset", status: 503 });
      })(),
    );
    groqCompletionsCreateMock.mockResolvedValueOnce(
      createGroqTextStream(["Fallback story from stream error."]),
    );

    const res2 = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res2.status).toBe(200);
    expect(await res2.text()).toBe("Fallback story from stream error.");
  });

  it("falls back to Groq on Gemini 429 and transient network errors before first content", async () => {
    mockAuthenticatedUser("user-fallback-429-net");

    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Rate limit", status: 429 }),
    );
    groqCompletionsCreateMock.mockResolvedValueOnce(
      createGroqTextStream(["Recovered after 429."]),
    );
    const res429 = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res429.status).toBe(200);
    expect(await res429.text()).toBe("Recovered after 429.");

    generateContentStreamMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    groqCompletionsCreateMock.mockResolvedValueOnce(
      createGroqTextStream(["Recovered after network failure."]),
    );
    const resNet = await postHandler({ request: makeAuthRequest(validBody) });
    expect(resNet.status).toBe(200);
    expect(await resNet.text()).toBe("Recovered after network failure.");
  });

  it("does not fall back to Groq on Gemini 401, 403, 400, or pre-content safety refusal", async () => {
    mockAuthenticatedUser("user-no-fallback");

    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Unauthorized: dummy-gemini-key", status: 401 }),
    );
    const res401 = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res401.status).toBe(503);
    expect(await res401.text()).not.toContain("dummy-gemini-key");

    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "API key not valid: dummy-gemini-key", status: 403 }),
    );
    const res403 = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res403.status).toBe(503);
    expect(await res403.text()).not.toContain("dummy-gemini-key");

    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Invalid argument", status: 400 }),
    );
    const res400 = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res400.status).toBe(400);

    generateContentStreamMock.mockResolvedValueOnce(
      createGeminiTextStream([{ promptFeedback: { blockReason: "SAFETY" } }]),
    );
    const resSafety = await postHandler({ request: makeAuthRequest(validBody) });
    expect(resSafety.status).toBe(422);

    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();
  });

  it("returns a safe generic failure when GROQ_API_KEY is missing and Gemini temporarily fails", async () => {
    mockAuthenticatedUser("user-groq-missing");
    vi.stubEnv("GROQ_API_KEY", "");

    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Overloaded", status: 503 }),
    );

    const res = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain("GROQ_API_KEY");
    expect(text).not.toContain("GEMINI_API_KEY");
    expect(text.toLowerCase()).not.toContain("groq");
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();
  });

  it("returns a safe generic failure when both Gemini and Groq fail", async () => {
    mockAuthenticatedUser("user-both-fail");

    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Gemini unavailable", status: 503 }),
    );
    groqCompletionsCreateMock.mockRejectedValueOnce(
      new GroqApiError(503, { error: { message: "secret-key-detail" } }, "Groq down", new Headers()),
    );

    const res1 = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res1.status).toBe(503);
    const body1 = await res1.text();
    expect(body1).not.toContain("dummy-groq-key");
    expect(body1).not.toContain("secret-key-detail");

    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Gemini busy", status: 429 }),
    );
    groqCompletionsCreateMock.mockRejectedValueOnce(
      new APIConnectionError({ message: "socket hang up" }),
    );

    const res2 = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res2.status).toBe(503);
    expect(await res2.text()).toContain("temporarily unavailable");
  });

  it("never switches to Groq when Gemini fails after streaming first content and blocks saving via STORY_ERROR_MARK", async () => {
    mockAuthenticatedUser("user-midstream-lock");

    // Mid-stream ApiError after first text chunk
    generateContentStreamMock.mockResolvedValueOnce(
      (async function* () {
        yield { text: "Opening paragraph." };
        throw new ApiError({ message: "Service unavailable", status: 503 });
      })(),
    );
    const errRes = await postHandler({ request: makeAuthRequest(validBody) });
    expect(errRes.status).toBe(200);
    const errText = await errRes.text();
    expect(errText).toContain("Opening paragraph.");
    expect(errText).toContain(STORY_ERROR_MARK);
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();

    // Mid-stream safety filter
    generateContentStreamMock.mockResolvedValueOnce(
      createGeminiTextStream([
        { text: "Half scene.", candidates: [{ finishReason: FinishReason.SAFETY }] },
      ]),
    );
    const safetyRes = await postHandler({ request: makeAuthRequest(validBody) });
    expect(await safetyRes.text()).toContain(STORY_ERROR_MARK);
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();

    // Truncated by MAX_TOKENS
    generateContentStreamMock.mockResolvedValueOnce(
      createGeminiTextStream([
        { text: "Cut off story...", candidates: [{ finishReason: FinishReason.MAX_TOKENS }] },
      ]),
    );
    const maxTokensRes = await postHandler({ request: makeAuthRequest(validBody) });
    expect(await maxTokensRes.text()).toContain(STORY_ERROR_MARK);
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();

    // Empty output before any text returns 502 (not 200) and does not call Groq
    generateContentStreamMock.mockResolvedValueOnce(createGeminiTextStream([{ text: "" }]));
    const emptyRes = await postHandler({ request: makeAuthRequest(validBody) });
    expect(emptyRes.status).toBe(502);
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();

    // Mid-stream failure during Groq fallback also marks partial story unsavable
    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Unavailable", status: 503 }),
    );
    groqCompletionsCreateMock.mockResolvedValueOnce(
      (async function* () {
        yield { choices: [{ delta: { content: "Groq part 1." }, finish_reason: null }] };
        throw new GroqApiError(500, {}, "Groq stream reset", new Headers());
      })(),
    );
    const groqErrRes = await postHandler({ request: makeAuthRequest(validBody) });
    expect(groqErrRes.status).toBe(200);
    const groqErrText = await groqErrRes.text();
    expect(groqErrText).toContain("Groq part 1.");
    expect(groqErrText).toContain(STORY_ERROR_MARK);
  });

  it("returns 499 on user cancellation during Gemini without invoking Groq", async () => {
    mockAuthenticatedUser("user-cancel-gemini");
    const clientController = new AbortController();

    generateContentStreamMock.mockImplementationOnce(
      (params: { config?: { abortSignal?: AbortSignal } }) =>
        new Promise((_resolve, reject) => {
          const signal = params.config?.abortSignal;
          signal?.addEventListener(
            "abort",
            () => reject(signal.reason ?? new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        }),
    );

    const req = new Request("http://localhost/api/generate-story", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer header.payload.signature",
      },
      body: JSON.stringify(validBody),
      signal: clientController.signal,
    });

    const pending = postHandler({ request: req });
    await vi.waitFor(() => expect(generateContentStreamMock).toHaveBeenCalledTimes(1));
    clientController.abort();

    const res = await pending;
    expect(res.status).toBe(499);
    expect(groqCompletionsCreateMock).not.toHaveBeenCalled();
  });

  it("handles user cancellation during Groq fallback and releases the concurrency lock cleanly", async () => {
    mockAuthenticatedUser("user-cancel-groq");
    const clientController = new AbortController();

    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Unavailable", status: 503 }),
    );
    groqCompletionsCreateMock.mockImplementationOnce(
      (_params: unknown, options?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          const signal = options?.signal;
          signal?.addEventListener(
            "abort",
            () => reject(signal.reason ?? new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        }),
    );

    const req = new Request("http://localhost/api/generate-story", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer header.payload.signature",
      },
      body: JSON.stringify(validBody),
      signal: clientController.signal,
    });

    const pending = postHandler({ request: req });
    await vi.waitFor(() => expect(groqCompletionsCreateMock).toHaveBeenCalledTimes(1));
    clientController.abort();

    const cancelledRes = await pending;
    expect(cancelledRes.status).toBe(499);

    // Concurrency slot must be released so a subsequent generation succeeds immediately.
    generateContentStreamMock.mockResolvedValueOnce(createGeminiTextStream(["After cancel"]));
    const nextRes = await postHandler({ request: makeAuthRequest(validBody) });
    expect(nextRes.status).toBe(200);
    expect(await nextRes.text()).toBe("After cancel");
  });

  it("shares a single 90-second overall timeout across Gemini and Groq", async () => {
    vi.useFakeTimers();
    mockAuthenticatedUser("user-shared-timeout");

    // Gemini fails after 60s; Groq receives the SAME remaining 30s signal and times out at 90s total.
    generateContentStreamMock.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new ApiError({ message: "Temporary 503", status: 503 })), 60_000);
        }),
    );
    groqCompletionsCreateMock.mockImplementationOnce(
      (_params: unknown, options?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          const signal = options?.signal;
          signal?.addEventListener(
            "abort",
            () => reject(signal.reason ?? new Error("timed out")),
            { once: true },
          );
        }),
    );

    const pending = postHandler({ request: makeAuthRequest(validBody) });
    await vi.waitFor(() => expect(generateContentStreamMock).toHaveBeenCalledTimes(1));

    // Advance 60s -> Gemini rejects, Groq starts on remaining 30s budget
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(groqCompletionsCreateMock).toHaveBeenCalledTimes(1));

    // Advance remaining 30s (90s total, not another 90s) -> overall timeout fires -> HTTP 504
    await vi.advanceTimersByTimeAsync(30_000);
    const res = await pending;
    expect(res.status).toBe(504);
    expect(await res.text()).toContain("timed out");
  });

  it("counts a Gemini-to-Groq fallback generation as one request in the 5-per-60s rate limiter", async () => {
    const userId = "user-rate-limit-fallback";
    mockAuthenticatedUser(userId);

    for (let i = 0; i < 5; i++) {
      generateContentStreamMock.mockRejectedValueOnce(
        new ApiError({ message: "Service unavailable", status: 503 }),
      );
      groqCompletionsCreateMock.mockResolvedValueOnce(
        createGroqTextStream([`Fallback Story ${i + 1}`]),
      );
      const res = await postHandler({ request: makeAuthRequest(validBody) });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe(`Fallback Story ${i + 1}`);
    }

    const sixth = await postHandler({ request: makeAuthRequest(validBody) });
    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(generateContentStreamMock).toHaveBeenCalledTimes(5);
    expect(groqCompletionsCreateMock).toHaveBeenCalledTimes(5);
  });

  it("blocks concurrent generation requests for the same verified user even while Groq streams", async () => {
    const userId = "user-concurrent-groq-lock";
    mockAuthenticatedUser(userId);

    let releaseSecondChunk: (() => void) | undefined;
    generateContentStreamMock.mockRejectedValueOnce(
      new ApiError({ message: "Unavailable", status: 503 }),
    );
    groqCompletionsCreateMock.mockResolvedValueOnce(
      (async function* () {
        yield { choices: [{ delta: { content: "Groq Part 1 " }, finish_reason: null }] };
        await new Promise<void>((resolve) => {
          releaseSecondChunk = resolve;
        });
        yield { choices: [{ delta: { content: "Groq Part 2" }, finish_reason: "stop" }] };
      })(),
    );

    const res1 = await postHandler({ request: makeAuthRequest(validBody) });
    expect(res1.status).toBe(200);
    const reader = res1.body!.getReader();
    await reader.read();

    const concurrentRes = await postHandler({ request: makeAuthRequest(validBody) });
    expect(concurrentRes.status).toBe(429);

    releaseSecondChunk?.();
    while (!(await reader.read()).done) {
      // drain stream so lock releases
    }

    generateContentStreamMock.mockResolvedValueOnce(createGeminiTextStream(["Next story"]));
    const afterFinishRes = await postHandler({ request: makeAuthRequest(validBody) });
    expect(afterFinishRes.status).toBe(200);
    await afterFinishRes.text();
  });
});
