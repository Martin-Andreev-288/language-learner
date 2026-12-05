import { describe, it, expect, vi, beforeEach } from "vitest";

const { auth, note, noteFolder } = vi.hoisted(() => ({
  auth: vi.fn(),
  note: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  noteFolder: { findFirst: vi.fn() },
}));

vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { note, noteFolder } }));
vi.mock("@/app/generated/prisma", () => ({
  NotePage: { reading: "reading", listening: "listening", writing: "writing" },
}));

import { NotePage } from "@/app/generated/prisma";
import {
  createNote,
  deleteNote,
  getNote,
  renameNote,
  updateNoteContent,
  upsertNote,
} from "./note-actions";

type StoredNote = { id: string; userId: string; page: string; title: string };

// The notes already in the database. The fake queries answer from these the
// way the real ones would: a condition left out of the query matches every
// note, so a query that forgot the user or the page would count the wrong
// notes, and the numbering would show it.
let notes: StoredNote[];

const matches = (value: string, wanted: string | undefined) =>
  wanted === undefined || value === wanted;

function saved(title: string, page = "reading", userId = "me", id?: string) {
  notes.push({ id: id ?? `note-${notes.length + 1}`, userId, page, title });
}

const createdTitle = () => note.create.mock.calls[0][0].data.title;

beforeEach(() => {
  vi.resetAllMocks();
  notes = [];
  auth.mockResolvedValue({ user: { id: "me" } });
  note.findMany.mockImplementation(async ({ where }) =>
    notes
      .filter(
        (n) =>
          matches(n.userId, where.userId) &&
          matches(n.page, where.page) &&
          n.title.startsWith(where.title.startsWith),
      )
      .map((n) => ({ title: n.title })),
  );
  note.findFirst.mockImplementation(
    async ({ where }) =>
      notes.find(
        (n) => matches(n.id, where.id) && matches(n.userId, where.userId),
      ) ?? null,
  );
  note.create.mockImplementation(async ({ data }) => ({ id: "new", ...data }));
  note.update.mockImplementation(async ({ where, data }) => ({
    id: where.id,
    ...data,
  }));
  noteFolder.findFirst.mockResolvedValue(null);
});

// Most tools name a saved note after its language, so three German passages
// saved from one page would otherwise be three notes called "German".
describe("the title of a new note", () => {
  it("is kept, trimmed, when nothing on the page uses it", async () => {
    await createNote(NotePage.reading, "  German  ", "Das Haus");
    expect(createdTitle()).toBe("German");
  });

  it("gets (2) when it is taken", async () => {
    saved("German");
    await createNote(NotePage.reading, "German", "Das Haus");
    expect(createdTitle()).toBe("German (2)");
  });

  it("gets the next free number", async () => {
    saved("German");
    saved("German (2)");
    await createNote(NotePage.reading, "German", "Das Haus");
    expect(createdTitle()).toBe("German (3)");
  });

  it("reuses a number that was freed", async () => {
    saved("German");
    saved("German (3)");
    await createNote(NotePage.reading, "German", "Das Haus");
    expect(createdTitle()).toBe("German (2)");
  });

  it("finds a free number however many are taken", async () => {
    saved("German");
    for (let n = 2; n <= 10; n += 1) saved(`German (${n})`);
    await createNote(NotePage.reading, "German", "Das Haus");
    expect(createdTitle()).toBe("German (11)");
  });

  it("only counts the exact title, not titles that start with it", async () => {
    saved("Germanic");
    saved("German grammar");
    saved("German (2)");
    await createNote(NotePage.reading, "German", "Das Haus");
    expect(createdTitle()).toBe("German");
  });

  it("doesn't count another page's notes, or another user's", async () => {
    saved("German", "listening");
    saved("German", "reading", "someone-else");
    await createNote(NotePage.reading, "German", "Das Haus");
    expect(createdTitle()).toBe("German");
  });
});

describe("createNote", () => {
  it("saves the note with what is needed to reopen it", async () => {
    await createNote(NotePage.listening, "German", "Das Haus", null, {
      kind: "inline-listen:v1",
      data: '{"passage":"Das Haus"}',
    });
    expect(note.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        userId: "me",
        page: "listening",
        title: "German",
        content: "Das Haus",
        folderId: null,
        metadataKind: "inline-listen:v1",
        metadata: '{"passage":"Das Haus"}',
      },
    });
  });

  it("files the note in a folder of the user's own", async () => {
    noteFolder.findFirst.mockResolvedValue({ id: "folder-1" });
    await createNote(NotePage.reading, "German", "Das Haus", "folder-1");
    expect(noteFolder.findFirst).toHaveBeenCalledExactlyOnceWith({
      where: { id: "folder-1", userId: "me" },
    });
    expect(note.create.mock.calls[0][0].data.folderId).toBe("folder-1");
  });

  it("refuses a folder that isn't the user's, and saves nothing", async () => {
    await expect(
      createNote(NotePage.reading, "German", "Das Haus", "their-folder"),
    ).rejects.toThrow("Folder not found");
    expect(note.create).not.toHaveBeenCalled();
  });

  it("refuses an empty title, and saves nothing", async () => {
    await expect(createNote(NotePage.reading, "   ", "Das Haus")).rejects.toThrow(
      "Note title is required",
    );
    expect(note.create).not.toHaveBeenCalled();
  });

  it("refuses without a session, and touches nothing", async () => {
    auth.mockResolvedValue(null);
    await expect(createNote(NotePage.reading, "German", "Das Haus")).rejects.toThrow(
      "Unauthorized",
    );
    expect(note.findMany).not.toHaveBeenCalled();
    expect(note.create).not.toHaveBeenCalled();
  });
});

// The chat saves the same conversation again as it grows, into the note its
// first save made.
describe("upsertNote", () => {
  const metadata = { kind: "language-chat:v1", data: "{}" };

  // Someone may have renamed the note in Notes since, and that name is theirs.
  it("saves into the user's note, and leaves its title alone", async () => {
    saved("My German chat", "writing", "me", "chat-note");
    await upsertNote("chat-note", NotePage.writing, "German", "Hallo", metadata);
    expect(note.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: "chat-note" },
      data: { content: "Hallo", metadataKind: "language-chat:v1", metadata: "{}" },
      select: { id: true },
    });
    expect(note.create).not.toHaveBeenCalled();
  });

  it("numbers the title on a first save, like any new note", async () => {
    saved("German", "writing");
    await upsertNote(null, NotePage.writing, "German", "Hallo", metadata);
    expect(createdTitle()).toBe("German (2)");
    expect(note.update).not.toHaveBeenCalled();
  });

  it("makes a new note when the old one was deleted", async () => {
    await upsertNote("deleted-note", NotePage.writing, "German", "Hallo", metadata);
    expect(note.update).not.toHaveBeenCalled();
    expect(createdTitle()).toBe("German");
  });

  it("never writes into someone else's note", async () => {
    saved("German", "writing", "someone-else", "their-note");
    await upsertNote("their-note", NotePage.writing, "German", "Hallo", metadata);
    expect(note.update).not.toHaveBeenCalled();
    expect(note.create.mock.calls[0][0].data).toMatchObject({
      userId: "me",
      title: "German",
    });
  });
});

describe("the actions on a single note", () => {
  beforeEach(() => {
    saved("German", "reading", "someone-else", "their-note");
  });

  it.each([
    ["getNote", () => getNote("their-note")],
    ["renameNote", () => renameNote("their-note", "Mine now")],
    ["updateNoteContent", () => updateNoteContent("their-note", "Overwritten")],
    ["deleteNote", () => deleteNote("their-note")],
  ])("%s refuses someone else's note, and changes nothing", async (_, call) => {
    await expect(call()).rejects.toThrow("Note not found");
    expect(note.update).not.toHaveBeenCalled();
    expect(note.delete).not.toHaveBeenCalled();
  });

  it("renameNote trims the new title, and refuses an empty one", async () => {
    saved("German", "reading", "me", "my-note");
    await renameNote("my-note", "  German grammar  ");
    expect(note.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: "my-note" },
      data: { title: "German grammar" },
    });
    await expect(renameNote("my-note", "   ")).rejects.toThrow(
      "Note title is required",
    );
  });
});
