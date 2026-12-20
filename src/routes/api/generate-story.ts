import { createFileRoute } from "@tanstack/react-router";
import { ApiError as GeminiApiError, FinishReason, GoogleGenAI, ThinkingLevel } from "@google/genai";
import Groq, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError as GroqApiError,
  APIUserAbortError,
} from "groq-sdk";

import { LENGTH_MAX_TOKENS, STORY_ERROR_MARK, storyInputSchema } from "@/lib/story-options";
import type { StoryInput } from "@/lib/story-options";
import {
  GenerationTimeoutError,
  acquireUserGenerationSlot,
  buildStoryPrompt,
  createGenerationSignal,
  readJsonBodyWithLimit,
  userIdFromRequest,
} from "@/lib/story.server";

const GEMINI_MODEL = "gemini-3.8-flash";
const GROQ_MODEL = "openai/gpt-oss-120b";

type ProviderName = "gemini" | "groq";

type NormalizedStreamEvent =
  | { kind: "text"; text: string }
  | { kind: "blocked"; message: string }
  | { kind: "truncated" };

type PrimedProviderStream =
  | {
      status: "ready";
      provider: ProviderName;
      firstText: string;
      iterator: AsyncIterator<NormalizedStreamEvent>;
    }
  | { status: "blocked"; provider: ProviderName; message: string }
  | { status: "empty"; provider: ProviderName; truncated: boolean };

const BLOCKED_FINISH_REASONS = new Set<FinishReason>([
  FinishReason.SAFETY,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.BLOCKLIST,
  FinishReason.SPII,
  FinishReason.RECITATION,
  FinishReason.LANGUAGE,
]);

const FALLBACK_ELIGIBLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

const NETWORK_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EPIPE",
  "ECONNABORTED",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

function safeErrorSummary(error: unknown): string {
  if (error instanceof GeminiApiError) return `GeminiApiError(status=${error.status})`;
  if (error instanceof APIConnectionTimeoutError) return "GroqAPIConnectionTimeoutError";
  if (error instanceof APIConnectionError) return "GroqAPIConnectionError";
  if (error instanceof APIUserAbortError) return "GroqAPIUserAbortError";
  if (error instanceof GroqApiError) return `GroqApiError(status=${error.status ?? "unknown"})`;
  if (error instanceof GenerationTimeoutError) return "GenerationTimeoutError";
  if (error instanceof Error) return error.name;
  return "unknown_error";
}

function isNetworkFailure(error: unknown): boolean {
  if (error instanceof GeminiApiError || error instanceof GroqApiError) return false;
  if (error instanceof GenerationTimeoutError) return false;
  if (error instanceof TypeError) return true;
  if (typeof error !== "object" || error === null) return false;

  const code = "code" in error && typeof error.code === "string" ? error.code : null;
  if (code && NETWORK_ERROR_CODES.has(code)) return true;

  if ("cause" in error && typeof error.cause === "object" && error.cause !== null) {
    const causeCode =
      "code" in error.cause && typeof error.cause.code === "string" ? error.cause.code : null;
    if (causeCode && NETWORK_ERROR_CODES.has(causeCode)) return true;
  }

  return error instanceof Error && error.name === "FetchError";
}

function isEligibleForGroqFallback(
  error: unknown,
  requestSignal: AbortSignal,
  timedOut: boolean,
): boolean {
  if (timedOut || error instanceof GenerationTimeoutError) return false;
  if (requestSignal.aborted) return false;
  if (error instanceof GeminiApiError) {
    return FALLBACK_ELIGIBLE_HTTP_STATUSES.has(error.status);
  }
  return isNetworkFailure(error);
}

function mapStatusToErrorResponse(
  statusCode: number | undefined,
): { status: number; message: string } | null {
  if (statusCode === 429) {
    return {
      status: 429,
      message: "The storyteller is busy right now. Please try again in a moment.",
    };
  }
  if (statusCode === 401 || statusCode === 403) {
    return {
      status: 503,
      message: "Story generation is temporarily unavailable due to server configuration.",
    };
  }
  if (statusCode === 400) {
    return {
      status: 400,
      message:
        "Your story request could not be processed. Please review your details and try again.",
    };
  }
  if (statusCode === 408 || statusCode === 504) {
    return {
      status: 504,
      message: "Story generation timed out. Please try again.",
    };
  }
  if (typeof statusCode === "number" && statusCode >= 500) {
    return {
      status: statusCode === 503 ? 503 : 502,
      message: "The AI storyteller is temporarily unavailable. Please try again shortly.",
    };
  }
  return null;
}

function providerErrorResponse(
  error: unknown,
  timedOut: boolean,
): { status: number; message: string } {
  if (
    timedOut ||
    error instanceof GenerationTimeoutError ||
    error instanceof APIConnectionTimeoutError
  ) {
    return {
      status: 504,
      message: "Story generation timed out. Please try again.",
    };
  }
  if (error instanceof APIConnectionError) {
    return {
      status: 503,
      message: "The AI storyteller is temporarily unavailable. Please try again shortly.",
    };
  }
  if (error instanceof GeminiApiError || error instanceof GroqApiError) {
    const mapped = mapStatusToErrorResponse(error.status);
    if (mapped) return mapped;
  }
  if (isNetworkFailure(error)) {
    return {
      status: 503,
      message: "The AI storyteller is temporarily unavailable. Please try again shortly.",
    };
  }
  return {
    status: 502,
    message: "The storyteller ran into a problem. Please try again.",
  };
}

async function* openGeminiEvents(
  apiKey: string,
  input: StoryInput,
  systemInstruction: string,
  userPrompt: string,
  signal: AbortSignal,
): AsyncGenerator<NormalizedStreamEvent> {
  const ai = new GoogleGenAI({ apiKey });
  const stream = await ai.models.generateContentStream({
    model: GEMINI_MODEL,
    contents: userPrompt,
    config: {
      systemInstruction,
      maxOutputTokens: LENGTH_MAX_TOKENS[input.storyLength],
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.LOW,
      },
      abortSignal: signal,
    },
  });

  for await (const chunk of stream) {
    if (signal.aborted) break;

    if (chunk.promptFeedback?.blockReason) {
      yield {
        kind: "blocked",
        message:
          "Your story prompt could not be processed due to safety guidelines. Please adjust your details and try again.",
      };
      return;
    }

    const text = chunk.text;
    if (typeof text === "string" && text) {
      yield { kind: "text", text };
    }

    const finishReason = chunk.candidates?.[0]?.finishReason;
    if (finishReason && BLOCKED_FINISH_REASONS.has(finishReason)) {
      yield {
        kind: "blocked",
        message:
          "Story generation was stopped by content safety filters. Please adjust your prompt and try again.",
      };
      return;
    }
    if (finishReason === FinishReason.MAX_TOKENS) {
      yield { kind: "truncated" };
    }
  }
}

async function* openGroqEvents(
  apiKey: string,
  input: StoryInput,
  systemInstruction: string,
  userPrompt: string,
  signal: AbortSignal,
): AsyncGenerator<NormalizedStreamEvent> {
  const groq = new Groq({ apiKey });
  const stream = await groq.chat.completions.create(
    {
      model: GROQ_MODEL,
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: userPrompt },
      ],
      max_completion_tokens: LENGTH_MAX_TOKENS[input.storyLength],
      stream: true,
    },
    { signal },
  );

  for await (const chunk of stream) {
    if (signal.aborted) break;

    const choice = chunk.choices[0];
    const text = choice?.delta?.content;
    if (typeof text === "string" && text) {
      yield { kind: "text", text };
    }
    if (choice?.finish_reason === "length") {
      yield { kind: "truncated" };
    }
  }
}

async function closeIteratorSafely(
  iterator: AsyncIterator<NormalizedStreamEvent> | null | undefined,
) {
  try {
    await iterator?.return?.();
  } catch {
    // Ignore cleanup errors when closing aborted/failed upstream iterators.
  }
}

/**
 * Buffers upstream events until the first non-empty text chunk arrives so
 * pre-content provider failures can fail over before sending HTTP 200.
 */
async function primeProviderStream(
  provider: ProviderName,
  events: AsyncIterable<NormalizedStreamEvent>,
): Promise<PrimedProviderStream> {
  const iterator = events[Symbol.asyncIterator]();
  let truncated = false;

  try {
    while (true) {
      const step = await iterator.next();
      if (step.done) {
        return { status: "empty", provider, truncated };
      }
      const event = step.value;
      if (event.kind === "text") {
        return {
          status: "ready",
          provider,
          firstText: event.text,
          iterator,
        };
      }
      if (event.kind === "blocked") {
        await closeIteratorSafely(iterator);
        return { status: "blocked", provider, message: event.message };
      }
      truncated = true;
    }
  } catch (error) {
    await closeIteratorSafely(iterator);
    throw error;
  }
}

function providerLabel(provider: ProviderName): string {
  return provider === "gemini" ? "Gemini" : "Groq";
}

// Streams the story as plain text with Gemini primary and Groq automatic pre-content fallback.
export const Route = createFileRoute("/api/generate-story")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const userId = await userIdFromRequest(request);
        if (!userId) return new Response("Please sign in to create a story.", { status: 401 });

        const bodyResult = await readJsonBodyWithLimit(request);
        if (!bodyResult.ok) {
          if (bodyResult.reason === "too_large") {
            return new Response("Story request is too large.", { status: 413 });
          }
          return new Response("Invalid story details.", { status: 400 });
        }

        const parsed = storyInputSchema.safeParse(bodyResult.data);
        if (!parsed.success) {
          return new Response(parsed.error.issues[0]?.message ?? "Invalid story details.", {
            status: 400,
          });
        }

        const geminiApiKey = process.env["GEMINI_API_KEY"]?.trim();
        if (!geminiApiKey) {
          console.error("story generation unavailable: missing GEMINI_API_KEY");
          return new Response("Story generation is not configured on the server.", { status: 503 });
        }

        const groqApiKey = process.env["GROQ_API_KEY"]?.trim();

        const slot = acquireUserGenerationSlot(userId);
        if (!slot.allowed) {
          const message =
            slot.reason === "concurrent"
              ? "A story is already being generated for your account. Please wait or stop it first."
              : "You are creating stories too quickly. Please wait a moment and try again.";
          return new Response(message, {
            status: 429,
            headers: { "retry-after": String(slot.retryAfterSeconds) },
          });
        }

        const generationSignal = createGenerationSignal(request.signal);
        let resourcesReleased = false;
        const cleanupResources = () => {
          if (resourcesReleased) return;
          resourcesReleased = true;
          generationSignal.cleanup();
          slot.release();
        };

        const { systemInstruction, userPrompt } = buildStoryPrompt(parsed.data);

        let primed: PrimedProviderStream | null = null;
        let usedFallback = false;

        try {
          primed = await primeProviderStream(
            "gemini",
            openGeminiEvents(
              geminiApiKey,
              parsed.data,
              systemInstruction,
              userPrompt,
              generationSignal.signal,
            ),
          );
        } catch (geminiError) {
          const timedOutAfterGemini = generationSignal.isTimedOut();

          if (request.signal.aborted && !timedOutAfterGemini) {
            cleanupResources();
            return new Response("Story generation was cancelled.", { status: 499 });
          }

          if (!isEligibleForGroqFallback(geminiError, request.signal, timedOutAfterGemini)) {
            cleanupResources();
            console.error(
              "Gemini failed before streaming started:",
              safeErrorSummary(geminiError),
            );
            const { status, message } = providerErrorResponse(geminiError, timedOutAfterGemini);
            return new Response(message, { status });
          }

          if (!groqApiKey || generationSignal.signal.aborted) {
            cleanupResources();
            if (!groqApiKey) {
              console.warn(
                "Gemini temporary failure; Groq fallback unavailable (missing GROQ_API_KEY):",
                safeErrorSummary(geminiError),
              );
            } else {
              console.error(
                "Gemini temporary failure; overall signal already aborted:",
                safeErrorSummary(geminiError),
              );
            }
            const { status, message } = providerErrorResponse(geminiError, timedOutAfterGemini);
            return new Response(message, { status });
          }

          console.warn(
            "Gemini temporary failure; attempting Groq fallback:",
            safeErrorSummary(geminiError),
          );
          usedFallback = true;

          try {
            primed = await primeProviderStream(
              "groq",
              openGroqEvents(
                groqApiKey,
                parsed.data,
                systemInstruction,
                userPrompt,
                generationSignal.signal,
              ),
            );
          } catch (groqError) {
            const timedOutAfterGroq = generationSignal.isTimedOut();
            cleanupResources();
            if (request.signal.aborted && !timedOutAfterGroq) {
              return new Response("Story generation was cancelled.", { status: 499 });
            }
            console.error(
              "Both providers failed:",
              `primary=${safeErrorSummary(geminiError)}`,
              `fallback=${safeErrorSummary(groqError)}`,
            );
            const { status, message } = providerErrorResponse(groqError, timedOutAfterGroq);
            return new Response(message, { status });
          }
        }

        if (primed.status === "blocked") {
          cleanupResources();
          console.warn(`${providerLabel(primed.provider)} blocked prompt before streaming.`);
          return new Response(primed.message, { status: 422 });
        }

        if (primed.status === "empty") {
          cleanupResources();
          if (request.signal.aborted && !generationSignal.isTimedOut()) {
            return new Response("Story generation was cancelled.", { status: 499 });
          }
          if (generationSignal.isTimedOut()) {
            return new Response("Story generation timed out. Please try again.", { status: 504 });
          }
          console.error(
            `${providerLabel(primed.provider)} returned empty output before streaming.`,
          );
          return new Response(
            primed.truncated
              ? "The story reached the maximum length limit before finishing. Please try again."
              : "The storyteller returned an empty story. Please try again.",
            { status: 502 },
          );
        }

        const activeProvider = primed.provider;
        const firstText = primed.firstText;
        const iterator = primed.iterator;
        const encoder = new TextEncoder();
        let streamClosed = false;

        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            let blockedMessage: string | null = null;
            let truncated = false;
            let failedMidStream = false;

            try {
              controller.enqueue(encoder.encode(firstText));

              while (true) {
                if (request.signal.aborted) break;
                const step = await iterator.next();
                if (step.done) break;

                const event = step.value;
                if (event.kind === "text") {
                  controller.enqueue(encoder.encode(event.text));
                } else if (event.kind === "blocked") {
                  blockedMessage = event.message;
                  break;
                } else {
                  truncated = true;
                }
              }

              if (!request.signal.aborted) {
                if (blockedMessage) {
                  failedMidStream = true;
                  controller.enqueue(encoder.encode(STORY_ERROR_MARK + blockedMessage));
                } else if (truncated) {
                  failedMidStream = true;
                  controller.enqueue(
                    encoder.encode(
                      STORY_ERROR_MARK +
                        "The story reached the maximum length limit before finishing. Please try again.",
                    ),
                  );
                } else if (generationSignal.isTimedOut()) {
                  failedMidStream = true;
                  controller.enqueue(
                    encoder.encode(
                      STORY_ERROR_MARK + "Story generation timed out. Please try again.",
                    ),
                  );
                }
              }

              if (!failedMidStream && !request.signal.aborted) {
                if (usedFallback) {
                  console.info("Groq fallback succeeded.");
                } else {
                  console.info("Gemini generation succeeded.");
                }
              }
            } catch (error) {
              const timedOut = generationSignal.isTimedOut();
              if (!request.signal.aborted || timedOut) {
                console.error(
                  `${providerLabel(activeProvider)} failed after streaming started:`,
                  safeErrorSummary(error),
                );
                const { message } = providerErrorResponse(error, timedOut);
                controller.enqueue(encoder.encode(STORY_ERROR_MARK + message));
              }
            } finally {
              await closeIteratorSafely(iterator);
              cleanupResources();
              if (!streamClosed) {
                streamClosed = true;
                controller.close();
              }
            }
          },
          cancel() {
            streamClosed = true;
            void closeIteratorSafely(iterator);
            cleanupResources();
          },
        });

        return new Response(body, {
          headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
        });
      },
    },
  },
});
