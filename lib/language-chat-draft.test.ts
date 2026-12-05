// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { UIMessage } from "ai";
import type { FeedbackState } from "./language-chat-note-format";
import {
    clearChatDraft,
    readChatDraft,
    writeChatDraft,
    type ChatDraft,
    type TranslationState,
} from "./language-chat-draft";

vi.mock("@/app/generated/prisma", () => ({
    NotePage: { writing: "writing", speaking: "speaking" },
}));

function message(id: string, role: "user" | "assistant", text: string): UIMessage {
    return { id, role, parts: [{ type: "text", text }] };
}

// Every switch is set away from its default, so a reader that ignored one
// and fell back on the default would fail the round trip.
function draft(overrides: Partial<ChatDraft> = {}): ChatDraft {
    return {
        language: "German",
        messages: [
            message("m1", "user", "Ich bin müde."),
            message("m2", "assistant", "Warum bist du müde?"),
        ],
        feedback: new Map<string, FeedbackState>([
            ["m1", { status: "done", corrections: [] }],
        ]),
        noteId: "note-1",
        translateInto: "English",
        translations: new Map<string, TranslationState>([
            ["m2", { status: "done", text: "Why are you tired?" }],
        ]),
        speakReplies: false,
        autoSend: true,
        speechRate: 1.5,
        ...overrides,
    };
}

// A draft put straight into storage, the way an earlier version of the page
// may have left it in a tab that is still open after an update. The key is
// written out on purpose: the written chat kept its original one so that a
// conversation already in an open tab would survive.
function stored(value: unknown) {
    window.sessionStorage.setItem("language-chat:draft", JSON.stringify(value));
}

beforeEach(() => {
    window.sessionStorage.clear();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("writeChatDraft and readChatDraft", () => {
    it("give nothing when no conversation is saved", () => {
        expect(readChatDraft("writing")).toBeNull();
    });

    it("bring back the whole conversation and its settings", () => {
        writeChatDraft("writing", draft());
        expect(readChatDraft("writing")).toEqual(draft());
    });

    // A check or a translation still running belongs to a page that is gone,
    // so nothing is left to finish it. Restored, it would pulse forever.
    it("leave out a check still running, and keep a failed one", () => {
        writeChatDraft(
            "writing",
            draft({
                feedback: new Map<string, FeedbackState>([
                    ["m1", { status: "checking" }],
                    ["m3", { status: "error", message: "The check failed." }],
                    ["m5", { status: "done", corrections: [] }],
                ]),
            }),
        );
        expect(readChatDraft("writing")?.feedback).toEqual(
            new Map<string, FeedbackState>([
                ["m3", { status: "error", message: "The check failed." }],
                ["m5", { status: "done", corrections: [] }],
            ]),
        );
    });

    it("keep only finished translations", () => {
        writeChatDraft(
            "writing",
            draft({
                translations: new Map<string, TranslationState>([
                    ["m2", { status: "loading" }],
                    ["m4", { status: "error", message: "Try again." }],
                    ["m6", { status: "done", text: "Good night." }],
                ]),
            }),
        );
        expect(readChatDraft("writing")?.translations).toEqual(
            new Map([["m6", { status: "done", text: "Good night." }]]),
        );
    });

    it("keep the written and the spoken chat apart", () => {
        writeChatDraft("writing", draft());
        expect(readChatDraft("speaking")).toBeNull();

        writeChatDraft("speaking", draft({ language: "French" }));
        expect(readChatDraft("writing")?.language).toBe("German");

        clearChatDraft("speaking");
        expect(readChatDraft("speaking")).toBeNull();
        expect(readChatDraft("writing")?.language).toBe("German");
    });
});

describe("a draft saved by an earlier version", () => {
    // The conversation is what matters. Settings added later fall back on
    // their defaults instead of costing the whole conversation.
    it("restores a conversation saved before translations and the voice switches", () => {
        stored({
            language: "German",
            messages: [message("m1", "user", "Hallo")],
            feedback: [["m1", { status: "done", corrections: [] }]],
        });
        expect(readChatDraft("writing")).toEqual({
            language: "German",
            messages: [message("m1", "user", "Hallo")],
            feedback: new Map([["m1", { status: "done", corrections: [] }]]),
            noteId: null,
            translateInto: "",
            translations: new Map(),
            speakReplies: true,
            autoSend: false,
            speechRate: 1,
        });
    });

    it.each([
        ["no language", { messages: [], feedback: [] }],
        ["no messages", { language: "German", feedback: [] }],
        ["no feedback", { language: "German", messages: [] }],
        ["feedback that isn't pairs", { language: "German", messages: [], feedback: ["x"] }],
        ["null", null],
    ])("discards a draft with %s", (_, value) => {
        stored(value);
        expect(readChatDraft("writing")).toBeNull();
    });

    it("discards a draft that isn't JSON", () => {
        window.sessionStorage.setItem("language-chat:draft", "{not json");
        expect(readChatDraft("writing")).toBeNull();
    });
});

// The rate goes straight to the browser's speech engine, so only a sensible
// one is let through.
describe("the stored speech rate", () => {
    it.each([
        [0.5, 0.5],
        [3, 3],
        [0, 1],
        [-1, 1],
        [3.5, 1],
        ["2", 1],
        [null, 1],
    ])("reads %j as %j", (rate, expected) => {
        stored({ language: "German", messages: [], feedback: [], speechRate: rate });
        expect(readChatDraft("writing")?.speechRate).toBe(expected);
    });
});

describe("a browser that refuses storage", () => {
    it("lets the chat go on when the storage is full", () => {
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new Error("QuotaExceededError");
        });
        expect(() => writeChatDraft("writing", draft())).not.toThrow();
        expect(Storage.prototype.setItem).toHaveBeenCalled();
        expect(readChatDraft("writing")).toBeNull();
    });

    it("reads no draft, and clears without an error, when storage is blocked", () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new Error("SecurityError");
        });
        vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
            throw new Error("SecurityError");
        });
        expect(readChatDraft("writing")).toBeNull();
        expect(() => clearChatDraft("writing")).not.toThrow();
    });
});
