import { describe, it, expect } from "vitest";
import {
    LANGUAGE_NAMES,
    guessLanguageCode,
    languageNameForCode,
    languageTag,
    languageTagLabel,
} from "./language-codes";

// Language names are what the app stores; tags are what voices and the word
// lookup speak. A wrong turn between the two is quiet: the browser's default
// voice reads the passage, or a looked-up word is filed under a second copy
// of a language the list already has.

describe("the language list", () => {
    it("is in alphabetical order, the order the picker shows it in", () => {
        const sorted = [...LANGUAGE_NAMES].sort((a, b) => a.localeCompare(b, "en"));
        expect(LANGUAGE_NAMES).toEqual(sorted);
    });

    it("names each language once", () => {
        expect(new Set(LANGUAGE_NAMES).size).toBe(LANGUAGE_NAMES.length);
    });

    // A name from the picker always has a voice, and the tag a voice uses
    // always leads back to the same name.
    it("resolves every name to a tag, and that tag back to the same name", () => {
        for (const name of LANGUAGE_NAMES) {
            const code = guessLanguageCode(name);
            expect(code, name).toBeDefined();
            expect(languageNameForCode(code!), name).toBe(name);
        }
    });
});

describe("guessLanguageCode", () => {
    it("finds a name whatever its case and spacing", () => {
        expect(guessLanguageCode("German")).toBe("de-DE");
        expect(guessLanguageCode("  german ")).toBe("de-DE");
        expect(guessLanguageCode("PORTUGUESE (BRAZIL)")).toBe("pt-BR");
    });

    it.each([
        ["Deutsch", "de-DE"],
        ["français", "fr-FR"],
        ["Español", "es-ES"],
        ["farsi", "fa-IR"],
        ["Tagalog", "fil-PH"],
        ["brazilian", "pt-BR"],
        ["de", "de-DE"],
    ])("finds the alias %s", (alias, code) => {
        expect(guessLanguageCode(alias)).toBe(code);
    });

    it("returns nothing for a language it doesn't list", () => {
        expect(guessLanguageCode("Klingon")).toBeUndefined();
        expect(guessLanguageCode("")).toBeUndefined();
    });
});

describe("languageNameForCode", () => {
    it("matches a whole tag, whatever its case and spacing", () => {
        expect(languageNameForCode("de-DE")).toBe("German");
        expect(languageNameForCode(" FR-fr ")).toBe("French");
    });

    it("files a regional variant under its language", () => {
        expect(languageNameForCode("de-AT")).toBe("German");
        expect(languageNameForCode("en-GB")).toBe("English");
        expect(languageNameForCode("zh-TW")).toBe("Chinese");
        expect(languageNameForCode("es")).toBe("Spanish");
    });

    // The only pair in the list sharing a primary subtag. Whole-tag first is
    // what keeps them apart; subtag-only would file Brazilian Portuguese
    // under Portuguese.
    it("keeps Portuguese and Portuguese (Brazil) apart", () => {
        expect(languageNameForCode("pt-BR")).toBe("Portuguese (Brazil)");
        expect(languageNameForCode("pt-br")).toBe("Portuguese (Brazil)");
        expect(languageNameForCode("pt-PT")).toBe("Portuguese");
        expect(languageNameForCode("pt")).toBe("Portuguese");
        expect(languageNameForCode("pt-AO")).toBe("Portuguese");
    });

    it("returns nothing for a tag it doesn't list, or no tag", () => {
        expect(languageNameForCode("xx-XX")).toBeUndefined();
        expect(languageNameForCode("")).toBeUndefined();
        expect(languageNameForCode("   ")).toBeUndefined();
    });
});

describe("languageTag and languageTagLabel", () => {
    it("shorten a listed language to its primary subtag", () => {
        expect(languageTag("German")).toBe("de");
        expect(languageTag("deutsch")).toBe("de");
        expect(languageTag("Filipino")).toBe("fil");
        expect(languageTagLabel("French")).toBe("[fr]");
    });

    // A typed-in language the list doesn't know keeps its full name rather
    // than an invented abbreviation.
    it("fall back to the name itself for a language not on the list", () => {
        expect(languageTag("  Klingon ")).toBe("Klingon");
        expect(languageTagLabel("Klingon")).toBe("[Klingon]");
    });
});
