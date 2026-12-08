import { describe, it, expect, vi, beforeEach } from "vitest";

const { auth, noteFolder, note, transaction } = vi.hoisted(() => ({
  auth: vi.fn(),
  noteFolder: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    aggregate: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  note: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  transaction: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/prisma", () => ({
  prisma: { noteFolder, note, $transaction: transaction },
}));
vi.mock("@/app/generated/prisma", () => ({
  NotePage: { reading: "reading", listening: "listening" },
}));

import { NotePage } from "@/app/generated/prisma";
import {
  createNoteFolder,
  deleteNoteFolder,
  getNoteFolderTree,
  moveNoteFolder,
  moveNoteToFolder,
  renameNoteFolder,
  reorderNoteFolders,
} from "./note-folder-actions";

type Folder = {
  id: string;
  userId: string;
  page: string;
  name: string;
  parentFolderId: string | null;
  order: number;
};
type Note = {
  id: string;
  userId: string;
  page: string;
  title: string;
  content: string;
  folderId: string | null;
  metadataKind: string | null;
  metadata: string | null;
};

// The database, as plain lists. The fake queries answer from them the way the
// real ones would: a condition left out of a query matches every row, so a
// query that forgot the user or the page would reach the wrong rows. Updates
// change the lists, so a test can look at the result, and can tell whether a
// refused request changed anything before it was refused.
let folders: Folder[];
let notes: Note[];

const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
  Object.entries(where).every(([key, wanted]) => wanted === undefined || row[key] === wanted);

const folderById = (id: string) => folders.find((f) => f.id === id);
const parentOf = (id: string) => folderById(id)?.parentFolderId;
const orderOf = (id: string) => folderById(id)?.order;

function folder(
  id: string,
  parentFolderId: string | null,
  order: number,
  { page = "reading", userId = "me" } = {},
): Folder {
  return { id, userId, page, name: id, parentFolderId, order };
}

function noteRow(id: string, folderId: string | null, overrides: Partial<Note> = {}): Note {
  return {
    id,
    userId: "me",
    page: "reading",
    title: id,
    content: "",
    folderId,
    metadataKind: null,
    metadata: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  // Reading, for this user:      Elsewhere:
  //   languages                    podcasts (Listening, order 5)
  //     german                     theirs (someone else's, order 7)
  //       grammar
  //     french
  //   travel
  folders = [
    folder("languages", null, 0),
    folder("german", "languages", 0),
    folder("grammar", "german", 0),
    folder("french", "languages", 1),
    folder("travel", null, 1),
    folder("podcasts", null, 5, { page: "listening" }),
    folder("theirs", null, 7, { userId: "someone-else" }),
  ];
  notes = [
    noteRow("my-note", null),
    noteRow("their-note", null, { userId: "someone-else" }),
  ];

  auth.mockResolvedValue({ user: { id: "me" } });

  noteFolder.findFirst.mockImplementation(async ({ where }) => {
    const found = folders.find((f) => matches(f, where));
    return found ? { ...found } : null;
  });
  noteFolder.findMany.mockImplementation(async ({ where }) =>
    folders.filter((f) => matches(f, where)).map((f) => ({ ...f })),
  );
  noteFolder.aggregate.mockImplementation(async ({ where }) => {
    const orders = folders.filter((f) => matches(f, where)).map((f) => f.order);
    return { _max: { order: orders.length > 0 ? Math.max(...orders) : null } };
  });
  noteFolder.create.mockImplementation(async ({ data }) => {
    const created = { id: "new", ...data };
    folders.push(created);
    return created;
  });
  noteFolder.update.mockImplementation(async ({ where, data }) =>
    Object.assign(folderById(where.id)!, data),
  );
  noteFolder.delete.mockResolvedValue({});

  note.findFirst.mockImplementation(
    async ({ where }) => notes.find((n) => matches(n, where)) ?? null,
  );
  note.findMany.mockImplementation(async ({ where }) =>
    notes.filter((n) => matches(n, where)),
  );
  note.update.mockImplementation(async ({ where, data }) =>
    Object.assign(notes.find((n) => n.id === where.id)!, data),
  );

  transaction.mockImplementation(async (operations) => Promise.all(operations));
});

describe("createNoteFolder", () => {
  it("puts a new folder after the folders already in its parent", async () => {
    await createNoteFolder(NotePage.reading, "  Italian  ", "languages");
    expect(noteFolder.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        userId: "me",
        page: "reading",
        name: "Italian",
        parentFolderId: "languages",
        order: 2,
      },
    });
  });

  it("starts at 0 in a folder with no subfolders", async () => {
    await createNoteFolder(NotePage.reading, "Verbs", "grammar");
    expect(orderOf("new")).toBe(0);
  });

  // Listening's top-level folder is at 5 and someone else's at 7. Counting
  // either would put the new folder at 6 or 8.
  it("counts only this user's folders on the same page", async () => {
    await createNoteFolder(NotePage.reading, "Books");
    expect(orderOf("new")).toBe(2);
  });

  it("refuses someone else's folder as the parent, and creates nothing", async () => {
    await expect(
      createNoteFolder(NotePage.reading, "Mine", "theirs"),
    ).rejects.toThrow("Folder not found");
    expect(noteFolder.create).not.toHaveBeenCalled();
  });

  it("refuses an empty name, and creates nothing", async () => {
    await expect(createNoteFolder(NotePage.reading, "   ")).rejects.toThrow(
      "Folder name is required",
    );
    expect(noteFolder.create).not.toHaveBeenCalled();
  });

  it("refuses without a session, and touches nothing", async () => {
    auth.mockResolvedValue(null);
    await expect(createNoteFolder(NotePage.reading, "Books")).rejects.toThrow(
      "Unauthorized",
    );
    expect(noteFolder.create).not.toHaveBeenCalled();
  });
});

describe("moveNoteFolder", () => {
  it("moves a folder into another, after the folders already there", async () => {
    await moveNoteFolder("travel", "languages");
    expect(parentOf("travel")).toBe("languages");
    expect(orderOf("travel")).toBe(2);
  });

  it("moves a folder out to the top level, after this page's top-level folders", async () => {
    await moveNoteFolder("grammar", null);
    expect(parentOf("grammar")).toBeNull();
    expect(orderOf("grammar")).toBe(2);
  });

  // French is beside German, not above it, so this is not a loop.
  it("allows a move into a folder that is merely nearby", async () => {
    await moveNoteFolder("french", "grammar");
    expect(parentOf("french")).toBe("grammar");
  });

  it("refuses to move a folder into itself", async () => {
    await expect(moveNoteFolder("german", "german")).rejects.toThrow(
      "cannot be moved into itself",
    );
    expect(noteFolder.update).not.toHaveBeenCalled();
  });

  // The move would make the folder its own ancestor, and the whole branch
  // would disappear from the page with it.
  it.each(["german", "grammar"])(
    "refuses to move a folder into one of its own subfolders (%s)",
    async (target) => {
      await expect(moveNoteFolder("languages", target)).rejects.toThrow(
        "Cannot move a folder into its own subfolder",
      );
      expect(noteFolder.update).not.toHaveBeenCalled();
      expect(parentOf("languages")).toBeNull();
    },
  );

  it("refuses a move into its own subfolder twelve levels down", async () => {
    for (let level = 1; level <= 12; level += 1) {
      folders.push(folder(`level-${level}`, level === 1 ? null : `level-${level - 1}`, 0));
    }
    await expect(moveNoteFolder("level-1", "level-12")).rejects.toThrow(
      "Cannot move a folder into its own subfolder",
    );
    expect(noteFolder.update).not.toHaveBeenCalled();
  });

  it.each([
    ["the folder", "theirs", "languages"],
    ["the new parent", "travel", "theirs"],
  ])("refuses someone else's folder as %s, and moves nothing", async (_, moved, target) => {
    await expect(moveNoteFolder(moved, target)).rejects.toThrow("Folder not found");
    expect(noteFolder.update).not.toHaveBeenCalled();
  });
});

describe("moveNoteToFolder", () => {
  it("moves a note into one of the user's folders, and back to the top level", async () => {
    await moveNoteToFolder("my-note", "grammar");
    expect(notes[0].folderId).toBe("grammar");
    await moveNoteToFolder("my-note", null);
    expect(notes[0].folderId).toBeNull();
  });

  it.each([
    ["someone else's note", "their-note", "grammar", "Note not found"],
    ["someone else's folder", "my-note", "theirs", "Folder not found"],
  ])("refuses %s, and moves nothing", async (_, noteId, folderId, message) => {
    await expect(moveNoteToFolder(noteId, folderId)).rejects.toThrow(message);
    expect(note.update).not.toHaveBeenCalled();
  });
});

describe("reorderNoteFolders", () => {
  it("numbers the folders in the order given", async () => {
    await reorderNoteFolders("languages", ["french", "german"]);
    expect([orderOf("french"), orderOf("german")]).toEqual([0, 1]);
  });

  it.each([
    ["a folder from another parent", "languages", ["french", "grammar"]],
    ["someone else's folder", null, ["travel", "theirs", "languages"]],
  ])("refuses %s, and changes no order", async (_, parent, orderedIds) => {
    await expect(reorderNoteFolders(parent, orderedIds)).rejects.toThrow(
      "Folder not found",
    );
    expect(noteFolder.update).not.toHaveBeenCalled();
  });
});

describe("renaming and deleting a folder", () => {
  it.each([
    ["renameNoteFolder", () => renameNoteFolder("theirs", "Mine now")],
    ["deleteNoteFolder", () => deleteNoteFolder("theirs")],
  ])("%s refuses someone else's folder, and changes nothing", async (_, call) => {
    await expect(call()).rejects.toThrow("Folder not found");
    expect(noteFolder.update).not.toHaveBeenCalled();
    expect(noteFolder.delete).not.toHaveBeenCalled();
  });

  it("renameNoteFolder trims the name, and refuses an empty one", async () => {
    await renameNoteFolder("travel", "  Trips  ");
    expect(folderById("travel")?.name).toBe("Trips");
    await expect(renameNoteFolder("travel", "  ")).rejects.toThrow(
      "Folder name is required",
    );
  });
});

describe("getNoteFolderTree", () => {
  // The page lists every note at once, so it gets a preview, not the whole
  // note, and never the saved conversation or passage a note can carry.
  it("sends a short preview of each note, and never the saved metadata", async () => {
    notes = [
      noteRow("long", null, { content: "a".repeat(141) }),
      noteRow("exact", null, { content: "b".repeat(140) }),
      noteRow("chat", "travel", {
        content: "Hallo",
        metadataKind: "language-chat:v1",
        metadata: '{"messages":[]}',
      }),
    ];
    const { notes: listed } = await getNoteFolderTree(NotePage.reading);

    expect(listed.map((n) => n.preview)).toEqual([
      `${"a".repeat(140)}…`,
      "b".repeat(140),
      "Hallo",
    ]);
    expect(listed[2]).toMatchObject({ folderId: "travel", metadataKind: "language-chat:v1" });
    for (const listedNote of listed) {
      expect(listedNote).not.toHaveProperty("content");
      expect(listedNote).not.toHaveProperty("metadata");
    }
    expect(note.findMany.mock.calls[0][0].select).not.toHaveProperty("metadata");
  });

  it("returns only this user's folders and notes on this page", async () => {
    notes.push(noteRow("listening-note", null, { page: "listening" }));
    const tree = await getNoteFolderTree(NotePage.reading);
    expect(tree.folders.map((f) => f.id)).toEqual([
      "languages",
      "german",
      "grammar",
      "french",
      "travel",
    ]);
    expect(tree.notes.map((n) => n.id)).toEqual(["my-note"]);
  });
});
