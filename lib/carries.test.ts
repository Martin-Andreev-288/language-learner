// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { UIMessage } from "ai";
import type { FeedbackState } from "./language-chat-note-format";
import { readAndClearShadowingCarry, writeShadowingCarry } from "./shadowing-carry";
import { readAndClearInlineListenCarry, writeInlineListenCarry } from "./inline-listen-carry";
import { readAndClearCarriedColumns, writeCarriedColumns } from "./parallel-listen-carry";
import { readAndClearChatCarry, writeChatCarry, type ChatCarry } from "./language-chat-carry";

vi.mock("@/app/generated/prisma", () => ({
    NotePage: { writing: "writing", speaking: "speaking" },
}));

// A carry hands something from one page to the next exactly once: "Practice
// again" from a note into Shadowing, Inline Translate's passage into Inline
// Listen, a note's or Parallel Translate's columns into Parallel Listen, and a
// saved conversation back into the chat. Read once, it is gone, so a reload of
// the page afterwards keeps what is on screen instead of starting over.

const message: UIMessage = { id: "m1", role: "user", parts: [{ type: "text", text: "Ich bin müde." }] };

const chatCarry: ChatCarry = {
    noteId: "note-1",
    language: "German",
    messages: [message],
    feedback: new Map<string, FeedbackState>([
        ["m1", { status: "done", corrections: [] }],
    ]),
};

type Carry = {
    name: string;
    value: unknown;
    write: () => void;
    read: () => unknown;
    // Stored values each reader must turn down.
    wrongShapes: unknown[];
};

const carries: Carry[] = [
    {
        name: "Shadowing",
        value: { text: "Das Haus ist alt.", language: "German" },
        write: () => writeShadowingCarry({ text: "Das Haus ist alt.", language: "German" }),
        read: readAndClearShadowingCarry,
        wrongShapes: [null, 42, { language: "German" }],
    },
    {
        name: "Inline Listen",
        value: { text: "Das Haus ist alt.", sourceLanguage: "German" },
        write: () =>
            writeInlineListenCarry({ text: "Das Haus ist alt.", sourceLanguage: "German" }),
        read: readAndClearInlineListenCarry,
        wrongShapes: [null, 42, { sourceLanguage: "German" }],
    },
    {
        name: "Parallel Listen",
        value: [
            { name: "German", text: "Das Haus ist alt." },
            { name: "English", text: "The house is old." },
        ],
        write: () =>
            writeCarriedColumns([
                { name: "German", text: "Das Haus ist alt." },
                { name: "English", text: "The house is old." },
            ]),
        read: readAndClearCarriedColumns,
        wrongShapes: [null, 42, { name: "German", text: "Das Haus ist alt." }],
    },
    {
        name: "the chat",
        value: chatCarry,
        write: () => writeChatCarry("writing", chatCarry),
        read: () => readAndClearChatCarry("writing"),
        wrongShapes: [null, 42, { language: "German", messages: [], feedback: [] }],
    },
];

// The storage key a carry uses, found by writing one rather than written out
// here: what matters is that the reader and writer agree, not the name.
function keyOf(write: () => void) {
    write();
    const key = window.sessionStorage.key(0)!;
    window.sessionStorage.clear();
    return key;
}

beforeEach(() => {
    window.sessionStorage.clear();
});

describe.each(carries)("the carry into $name", ({ value, write, read, wrongShapes }) => {
    it("gives nothing when nothing was handed over", () => {
        expect(read()).toBeNull();
    });

    it("hands the value over once, and then nothing", () => {
        write();
        expect(read()).toEqual(value);
        expect(read()).toBeNull();
        expect(window.sessionStorage.length).toBe(0);
    });

    it("gives nothing for a hand-off that isn't JSON, and clears it too", () => {
        const key = keyOf(write);
        window.sessionStorage.setItem(key, "{not json");
        expect(read()).toBeNull();
        expect(window.sessionStorage.getItem(key)).toBeNull();
    });

    it.each(wrongShapes)("turns down %j, and clears it too", (wrong) => {
        const key = keyOf(write);
        window.sessionStorage.setItem(key, JSON.stringify(wrong));
        expect(read()).toBeNull();
        expect(window.sessionStorage.getItem(key)).toBeNull();
    });
});

describe("the carry into Shadowing", () => {
    // Practising again is about the passage, so nothing else rides along: not
    // the sentence reached, nor the recordings.
    it("takes only the passage and its language", () => {
        const key = keyOf(carries[0].write);
        window.sessionStorage.setItem(
            key,
            JSON.stringify({ text: "Hallo", language: "German", sentenceIndex: 4 }),
        );
        expect(readAndClearShadowingCarry()).toEqual({ text: "Hallo", language: "German" });
    });

    it("keeps the passage when the language is missing", () => {
        const key = keyOf(carries[0].write);
        window.sessionStorage.setItem(key, JSON.stringify({ text: "Hallo" }));
        expect(readAndClearShadowingCarry()).toEqual({ text: "Hallo", language: "" });
    });
});

describe("the carry into Inline Listen", () => {
    it("keeps the passage when the language is missing", () => {
        const key = keyOf(carries[1].write);
        window.sessionStorage.setItem(key, JSON.stringify({ text: "Hallo" }));
        expect(readAndClearInlineListenCarry()).toEqual({ text: "Hallo", sourceLanguage: "" });
    });
});

describe("the carry into the chat", () => {
    // "Continue this conversation" from the Writing notes must open the
    // written chat, never the spoken one, and the other way round.
    it("keeps the written and the spoken chat apart", () => {
        writeChatCarry("writing", chatCarry);
        expect(readAndClearChatCarry("speaking")).toBeNull();
        expect(readAndClearChatCarry("writing")).toEqual(chatCarry);
    });

    it.each(["noteId", "language", "messages", "feedback"])(
        "turns down a hand-off without its %s",
        (field) => {
            const key = keyOf(carries[3].write);
            const stored: Record<string, unknown> = {
                noteId: "note-1",
                language: "German",
                messages: [message],
                feedback: [],
            };
            delete stored[field];
            window.sessionStorage.setItem(key, JSON.stringify(stored));
            expect(readAndClearChatCarry("writing")).toBeNull();
        },
    );
});
