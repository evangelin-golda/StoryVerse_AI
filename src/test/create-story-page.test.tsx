import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionMock, insertMock, toastMock } = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
  insertMock: vi.fn(),
  toastMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
      <a href={to} className={className}>
        {children}
      </a>
    ),
  };
});

vi.mock("sonner", () => ({
  toast: toastMock,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: getSessionMock,
    },
    from: vi.fn(() => ({
      insert: insertMock,
    })),
  },
}));

import { CHARACTER_MAX_LENGTHS, STORY_ERROR_MARK } from "@/lib/story-options";
import { Route as CreateRoute } from "@/routes/_authenticated/create";

const CreateStory = CreateRoute.options.component!;

function renderCreatePage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <CreateStory />
    </QueryClientProvider>,
  );
}

function fillRequiredStoryDetails() {
  fireEvent.change(screen.getByLabelText(/story title/i), {
    target: { value: "The Starlight Lantern" },
  });
  fireEvent.click(screen.getByRole("combobox", { name: /genre/i }));
  fireEvent.click(screen.getByRole("option", { name: "Fantasy" }));
  fireEvent.change(screen.getByLabelText(/story situation/i), {
    target: { value: "A curious lantern-maker finds a fallen star in her courtyard." },
  });
}

describe("CreateStory page", () => {
  beforeAll(() => {
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
    }
    if (!Element.prototype.releasePointerCapture) {
      Element.prototype.releasePointerCapture = () => {};
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    getSessionMock.mockResolvedValue({
      data: { session: { access_token: "dummy.jwt.token" } },
    });
    insertMock.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("applies Zod maxLength limits to character fields and shows inline character validation errors", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderCreatePage();

    fireEvent.click(screen.getByRole("button", { name: /add character/i }));

    expect(screen.getByLabelText("Character name")).toHaveAttribute(
      "maxLength",
      String(CHARACTER_MAX_LENGTHS.name),
    );
    expect(screen.getByLabelText("Character role")).toHaveAttribute(
      "maxLength",
      String(CHARACTER_MAX_LENGTHS.role),
    );
    expect(screen.getByLabelText("Age (optional)")).toHaveAttribute(
      "maxLength",
      String(CHARACTER_MAX_LENGTHS.age),
    );
    expect(screen.getByLabelText("Personality")).toHaveAttribute(
      "maxLength",
      String(CHARACTER_MAX_LENGTHS.personality),
    );
    expect(screen.getByLabelText("Physical appearance")).toHaveAttribute(
      "maxLength",
      String(CHARACTER_MAX_LENGTHS.appearance),
    );
    expect(screen.getByLabelText("Special abilities")).toHaveAttribute(
      "maxLength",
      String(CHARACTER_MAX_LENGTHS.abilities),
    );
    expect(screen.getByLabelText("Background description")).toHaveAttribute(
      "maxLength",
      String(CHARACTER_MAX_LENGTHS.background),
    );

    fillRequiredStoryDetails();
    fireEvent.change(screen.getByLabelText("Character name"), {
      target: { value: "x".repeat(CHARACTER_MAX_LENGTHS.name + 1) },
    });

    fireEvent.click(screen.getByRole("button", { name: /generate my story/i }));

    expect(
      screen.getByText(`Character name must be at most ${CHARACTER_MAX_LENGTHS.name} characters.`),
    ).toBeInTheDocument();
    expect(toastMock.error).toHaveBeenCalledWith("Please fill in the required story details.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("disables Save Story during streaming and enables saving only after clean completion", async () => {
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            streamController = controller;
          },
        }),
        { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderCreatePage();
    fillRequiredStoryDetails();
    fireEvent.click(screen.getByRole("button", { name: /generate my story/i }));

    const saveBtn = await screen.findByRole("button", { name: /save story/i });
    expect(saveBtn).toBeDisabled();
    expect(screen.getByRole("button", { name: /stop generating/i })).toBeInTheDocument();

    streamController.enqueue(encoder.encode("## Chapter 1\n\nStars fell softly over the city."));
    await screen.findByText("Stars fell softly over the city.");
    expect(saveBtn).toBeDisabled();

    streamController.close();

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /stop generating/i })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /save story/i })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole("button", { name: /save story/i }));

    await waitFor(() => {
      expect(insertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "The Starlight Lantern",
          genre: "Fantasy",
          content: "## Chapter 1\n\nStars fell softly over the city.",
        }),
      );
    });
    expect(await screen.findByRole("button", { name: /saved/i })).toBeDisabled();
  });

  it("hides split STORY_ERROR_MARK chunks and prevents saving failed streams", async () => {
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              streamController = controller;
            },
          }),
          { status: 200 },
        ),
      ),
    );

    renderCreatePage();
    fillRequiredStoryDetails();
    fireEvent.click(screen.getByRole("button", { name: /generate my story/i }));

    await screen.findByRole("button", { name: /save story/i });

    const splitIndex = 6; // splits "\n\n[[ST" and "ORY_ERROR]]"
    streamController.enqueue(
      encoder.encode(`First paragraph.${STORY_ERROR_MARK.slice(0, splitIndex)}`),
    );

    await screen.findByText("First paragraph.");
    expect(document.body.textContent).not.toContain("[[ST");

    streamController.enqueue(
      encoder.encode(`${STORY_ERROR_MARK.slice(splitIndex)}Upstream gateway failed`),
    );
    streamController.close();

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith("Upstream gateway failed");
    });

    expect(document.body.textContent).not.toContain("[[STORY_ERROR]]");
    expect(document.body.textContent).not.toContain("Upstream gateway failed");
    expect(screen.getByRole("button", { name: /save story/i })).toBeDisabled();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("prevents saving when generated content is empty", async () => {
    const encoder = new TextEncoder();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode("   \n\n  "));
              controller.close();
            },
          }),
          { status: 200 },
        ),
      ),
    );

    renderCreatePage();
    fillRequiredStoryDetails();
    fireEvent.click(screen.getByRole("button", { name: /generate my story/i }));

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith(
        "The storyteller returned an empty story. Please try again.",
      );
    });

    // Empty content returns user to the form view so no empty story can be saved
    expect(screen.getByRole("button", { name: /generate my story/i })).toBeInTheDocument();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("aborts the request on Stop Generating and disables Save Story for partial output", async () => {
    const encoder = new TextEncoder();
    let capturedSignal: AbortSignal | undefined;

    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode("Partial story opening."));
            capturedSignal?.addEventListener(
              "abort",
              () => {
                controller.error(new DOMException("Aborted", "AbortError"));
              },
              { once: true },
            );
          },
        });
        return Promise.resolve(new Response(stream, { status: 200 }));
      }),
    );

    renderCreatePage();
    fillRequiredStoryDetails();
    fireEvent.click(screen.getByRole("button", { name: /generate my story/i }));

    await screen.findByText("Partial story opening.");
    const stopBtn = screen.getByRole("button", { name: /stop generating/i });
    fireEvent.click(stopBtn);

    await waitFor(() => {
      expect(capturedSignal?.aborted).toBe(true);
      expect(toastMock.info).toHaveBeenCalledWith("Story generation stopped.");
      expect(screen.queryByRole("button", { name: /stop generating/i })).not.toBeInTheDocument();
    });

    expect(screen.getByRole("button", { name: /save story/i })).toBeDisabled();
    expect(screen.getByText(/stopped before completion/i)).toBeInTheDocument();
    expect(insertMock).not.toHaveBeenCalled();
  });
});
