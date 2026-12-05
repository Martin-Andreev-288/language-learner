// @vitest-environment jsdom

import { describe, it, expect, beforeEach } from "vitest";
import {
    EMPTY_DRAFT,
    readInlineTranslateDraft,
    writeInlineTranslateDraft,
    type InlineTranslateDraft,
} from "./inline-translate-draft";

// A draft put straight into storage, the way an earlier version of the page
// may have left it in a tab that is still open after an update.
function stored(value: unknown) {
    window.sessionStorage.setItem("inline-translate:draft", JSON.stringify(value));
}

beforeEach(() => {
    window.sessionStorage.clear();
});

describe("readInlineTranslateDraft", () => {
    it("gives the empty draft when nothing is saved", () => {
        expect(readInlineTranslateDraft()).toEqual(EMPTY_DRAFT);
    });

    it("reads back what was written", () => {
        const draft: InlineTranslateDraft = {
            text: "Das Haus ist alt.",
            sourceLanguage: "German",
            targetLanguages: ["English", "French"],
            markedIndices: [1, 5],
            translations: [
                [
                    "Haus",
                    [
                        { language: "English", text: "house" },
                        { language: "French", text: "maison" },
                    ],
                ],
                ["alt", [{ language: "English", text: "old" }]],
            ],
        };
        writeInlineTranslateDraft(draft);
        expect(readInlineTranslateDraft()).toEqual(draft);
    });
});

// Before a passage could be translated into several languages at once, a
// draft held one `targetLanguage` and each translation as a plain string.
// That one language is what says which language the strings are in.
describe("a draft saved with a single target language", () => {
    it("turns the language into the list, and files each translation under it", () => {
        stored({
            text: "Das Haus",
            sourceLanguage: "German",
            targetLanguage: " English ",
            markedIndices: [1],
            translations: [["Haus", "house"]],
        });
        expect(readInlineTranslateDraft()).toEqual({
            text: "Das Haus",
            sourceLanguage: "German",
            targetLanguages: ["English"],
            markedIndices: [1],
            translations: [["Haus", [{ language: "English", text: "house" }]]],
        });
    });

    // A translation with no language is the thing the database was changed to
    // stop storing, so it is dropped rather than guessed. The text and the
    // marks are still worth having.
    it("drops translations it has no language for, and keeps the rest", () => {
        stored({
            text: "Das Haus",
            sourceLanguage: "German",
            targetLanguage: "  ",
            markedIndices: [1],
            translations: [["Haus", "house"]],
        });
        expect(readInlineTranslateDraft()).toEqual({
            text: "Das Haus",
            sourceLanguage: "German",
            targetLanguages: [],
            markedIndices: [1],
            translations: [],
        });
    });

    it("restores the text of a draft from before marks were saved", () => {
        stored({ text: "Das Haus", sourceLanguage: "German", targetLanguage: "English" });
        expect(readInlineTranslateDraft()).toEqual({
            text: "Das Haus",
            sourceLanguage: "German",
            targetLanguages: ["English"],
            markedIndices: [],
            translations: [],
        });
    });
});

describe("a damaged draft", () => {
    it("skips the entries of the wrong shape and keeps the good ones", () => {
        stored({
            text: "Das Haus ist alt.",
            sourceLanguage: "German",
            targetLanguages: ["English", "", "  ", 7],
            markedIndices: [1, "3", null, 5],
            translations: [
                ["Haus", [{ language: "English", text: "house" }, { language: "French" }]],
                ["alt", [{ text: "old" }]],
                ["ist"],
                [5, [{ language: "English", text: "five" }]],
                "Haus=house",
            ],
        });
        expect(readInlineTranslateDraft()).toEqual({
            text: "Das Haus ist alt.",
            sourceLanguage: "German",
            targetLanguages: ["English"],
            markedIndices: [1, 5],
            translations: [["Haus", [{ language: "English", text: "house" }]]],
        });
    });

    it.each(["{not json", "null", "[]", "42", '{"text": 5}'])(
        "reads %s as the empty draft",
        (raw) => {
            window.sessionStorage.setItem("inline-translate:draft", raw);
            expect(readInlineTranslateDraft()).toEqual(EMPTY_DRAFT);
        },
    );
});
