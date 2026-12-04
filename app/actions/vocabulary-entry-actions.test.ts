import { describe, it, expect, vi, beforeEach } from "vitest";
import { VOCABULARY_MAX_WORDS } from "@/lib/limits";

const { auth, deleteMany, createMany, findMany, createTranslations } =
  vi.hoisted(() => ({
    auth: vi.fn(),
    deleteMany: vi.fn(),
    createMany: vi.fn(),
    findMany: vi.fn(),
    createTranslations: vi.fn(),
  }));

vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    vocabularyEntry: { deleteMany, createMany, findMany },
    vocabularyTranslation: { createMany: createTranslations },
  },
}));

import {
  addVocabularyEntries,
  deleteVocabularyEntries,
} from "./vocabulary-entry-actions";

// The ids come from the browser, so they prove nothing about who owns the
// words. What stands between one account and another's list is the userId in
// this query, and that is the line worth holding in place.
describe("deleteVocabularyEntries", () => {
  beforeEach(() => {
    auth.mockReset();
    deleteMany.mockReset();
    auth.mockResolvedValue({ user: { id: "me" } });
    deleteMany.mockResolvedValue({ count: 2 });
  });

  it("only reaches the signed-in user's own words", async () => {
    await deleteVocabularyEntries(["a", "b"]);
    expect(deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: ["a", "b"] }, userId: "me" },
    });
  });

  it("reports how many really went, not how many were asked for", async () => {
    deleteMany.mockResolvedValue({ count: 1 });
    await expect(deleteVocabularyEntries(["a", "b"])).resolves.toEqual({
      deleted: 1,
    });
  });

  it("refuses without a session, and touches nothing", async () => {
    auth.mockResolvedValue(null);
    await expect(deleteVocabularyEntries(["a"])).rejects.toThrow("Unauthorized");
    expect(deleteMany).not.toHaveBeenCalled();
  });
});

// One word per line, the shape the Word List's paste box, Inline Translate and
// the word lookup window all send.
describe("addVocabularyEntries", () => {
  const lines = (count: number, prefix = "word") =>
    Array.from({ length: count }, (_, i) => `${prefix}${i}`).join("\n");

  const savedWords = () =>
    createMany.mock.calls[0][0].data.map(
      (row: { word: string }) => row.word,
    );

  beforeEach(() => {
    for (const mock of [auth, createMany, findMany, createTranslations]) {
      mock.mockReset();
    }
    auth.mockResolvedValue({ user: { id: "me" } });
    createMany.mockImplementation(async ({ data }) => ({ count: data.length }));
    findMany.mockResolvedValue([]);
    createTranslations.mockResolvedValue({ count: 0 });
  });

  describe("the word limit", () => {
    // The paste box counts against VOCABULARY_MAX_WORDS and only disables Add
    // above it, so the server has to accept every paste the box lets through.
    // With a limit of its own, a paste the box showed as fine failed on Add.
    it("accepts as many words as the paste box allows", async () => {
      await expect(
        addVocabularyEntries(lines(VOCABULARY_MAX_WORDS), "German"),
      ).resolves.toEqual({ added: VOCABULARY_MAX_WORDS, skipped: 0 });
      expect(savedWords()).toHaveLength(VOCABULARY_MAX_WORDS);
    });

    it("refuses one word more, and saves nothing", async () => {
      await expect(
        addVocabularyEntries(lines(VOCABULARY_MAX_WORDS + 1), "German"),
      ).rejects.toThrow(`please add ${VOCABULARY_MAX_WORDS} or fewer`);
      expect(createMany).not.toHaveBeenCalled();
    });

    // The paste box counts different non-blank lines, so repeats and blank
    // lines must not use up the server's limit either.
    it("counts words the way the paste box does", async () => {
      const paste = [
        lines(VOCABULARY_MAX_WORDS),
        lines(VOCABULARY_MAX_WORDS),
        "",
        "   ",
      ].join("\n");
      await expect(addVocabularyEntries(paste, "German")).resolves.toEqual({
        added: VOCABULARY_MAX_WORDS,
        skipped: 0,
      });
    });
  });

  describe("the words", () => {
    it("saves each word once, trimmed, under the trimmed language", async () => {
      await addVocabularyEntries("  Haus \n\nHaus\nBaum\n   \n", " German ");
      expect(createMany).toHaveBeenCalledExactlyOnceWith({
        data: [
          { userId: "me", word: "Haus", language: "German" },
          { userId: "me", word: "Baum", language: "German" },
        ],
        skipDuplicates: true,
      });
    });

    // createMany skips a word already in the list and counts only what it
    // made, so the page can say "2 added, 1 already in your list".
    it("reports words already saved as skipped", async () => {
      createMany.mockResolvedValue({ count: 1 });
      await expect(
        addVocabularyEntries("Haus\nBaum\nTür", "German"),
      ).resolves.toEqual({ added: 1, skipped: 2 });
    });

    it("needs a language, and checks before touching the database", async () => {
      await expect(addVocabularyEntries("Haus", "   ")).rejects.toThrow(
        "Enter a language",
      );
      expect(createMany).not.toHaveBeenCalled();
    });

    it("needs at least one word", async () => {
      await expect(addVocabularyEntries("\n  \n", "German")).rejects.toThrow(
        "nothing to add",
      );
      expect(createMany).not.toHaveBeenCalled();
    });

    it("refuses without a session, and touches nothing", async () => {
      auth.mockResolvedValue(null);
      await expect(addVocabularyEntries("Haus", "German")).rejects.toThrow(
        "Unauthorized",
      );
      expect(createMany).not.toHaveBeenCalled();
    });
  });

  describe("the translations", () => {
    const savedTranslations = () =>
      createTranslations.mock.calls[0][0].data.map(
        (row: { entryId: string; text: string }) =>
          `${row.entryId}=${row.text}`,
      );

    beforeEach(() => {
      findMany.mockImplementation(async ({ where }) =>
        where.word.in.map((word: string) => ({ id: `id-${word}`, word })),
      );
    });

    // Lines pair by position in what was sent, blank lines included, so a
    // gap in the words must not shift every translation after it.
    it("pairs each translation with the word on the same line", async () => {
      await addVocabularyEntries(
        "Haus\n\nBaum\nTür",
        "German",
        "house\n\ntree\ndoor",
        "English",
      );
      expect(savedTranslations()).toEqual([
        "id-Haus=house",
        "id-Baum=tree",
        "id-Tür=door",
      ]);
      const { data, skipDuplicates } = createTranslations.mock.calls[0][0];
      expect(data.map((row: { language: string }) => row.language)).toEqual([
        "English",
        "English",
        "English",
      ]);
      // A translation already there in that language is kept, not replaced.
      expect(skipDuplicates).toBe(true);
    });

    it("saves a word whose translation line is blank without one", async () => {
      await addVocabularyEntries("Haus\nBaum", "German", "house\n  ", "English");
      expect(savedWords()).toEqual(["Haus", "Baum"]);
      expect(savedTranslations()).toEqual(["id-Haus=house"]);
    });

    // The translations need the entries' ids, which createMany doesn't return,
    // so they are read back by word, and only from this user's own list.
    it("reads the ids back from the user's own words in that language", async () => {
      await addVocabularyEntries("Haus", "German", "house", "English");
      expect(findMany).toHaveBeenCalledExactlyOnceWith({
        where: { userId: "me", language: "German", word: { in: ["Haus"] } },
        select: { id: true, word: true },
      });
    });

    it("still records the translation of a word already saved", async () => {
      createMany.mockResolvedValue({ count: 0 });
      await expect(
        addVocabularyEntries("Haus", "German", "house", "English"),
      ).resolves.toEqual({ added: 0, skipped: 1 });
      expect(savedTranslations()).toEqual(["id-Haus=house"]);
    });

    it("ignores translations that come without a language", async () => {
      await addVocabularyEntries("Haus", "German", "house");
      expect(findMany).not.toHaveBeenCalled();
      expect(createTranslations).not.toHaveBeenCalled();
    });
  });
});
