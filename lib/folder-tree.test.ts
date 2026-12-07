import { describe, it, expect } from "vitest";
import {
  buildChildrenMap,
  buildItemsMap,
  flattenFolderOptions,
  getDescendantFolderIds,
  getVisibleFolderIds,
} from "./folder-tree";

type Folder = { id: string; name: string; parentFolderId: string | null };
type Item = { id: string; title: string; folderId: string | null };

const folder = (id: string, name: string, parentFolderId: string | null = null): Folder => ({
  id,
  name,
  parentFolderId,
});

// Languages
//   German
//     Grammar
//       Verbs
//   French
// Travel
const folders: Folder[] = [
  folder("languages", "Languages"),
  folder("german", "German", "languages"),
  folder("grammar", "Grammar", "german"),
  folder("verbs", "Verbs", "grammar"),
  folder("french", "French", "languages"),
  folder("travel", "Travel"),
];

const items: Item[] = [
  { id: "n1", title: "Ich bin müde", folderId: "verbs" },
  { id: "n2", title: "Packing list", folderId: "travel" },
  { id: "n3", title: "Bonjour", folderId: "french" },
  { id: "n4", title: "Shopping list", folderId: null },
  { id: "n5", title: "German word order", folderId: "grammar" },
];

// Twelve folders, each inside the one before: level-1 › level-2 › … › level-12.
const chain = Array.from({ length: 12 }, (_, i) =>
  folder(`level-${i + 1}`, `Level ${i + 1}`, i === 0 ? null : `level-${i}`),
);

const ids = (folderList: { id: string }[] | undefined) =>
  (folderList ?? []).map((f) => f.id);

describe("buildChildrenMap and buildItemsMap", () => {
  it("group folders under their parent, top-level ones under null", () => {
    const map = buildChildrenMap(folders);
    expect(ids(map.get(null))).toEqual(["languages", "travel"]);
    expect(ids(map.get("languages"))).toEqual(["german", "french"]);
    expect(map.get("verbs")).toBeUndefined();
  });

  // The dashboards sort the notes and lists first, then build this map, so
  // the order inside each folder is the sort the user picked.
  it("group items by folder, keeping the order they came in", () => {
    const sorted = [
      { id: "b", title: "B", folderId: "travel" },
      { id: "loose", title: "Loose", folderId: null },
      { id: "a", title: "A", folderId: "travel" },
    ];
    const map = buildItemsMap(sorted);
    expect(ids(map.get("travel"))).toEqual(["b", "a"]);
    expect(ids(map.get(null))).toEqual(["loose"]);
  });
});

// A folder can't be moved into itself or anything below it, so these are the
// places the move dialog leaves out and a drop onto is ignored.
describe("getDescendantFolderIds", () => {
  it("finds every folder below, at any depth, but not the folder itself", () => {
    expect(getDescendantFolderIds(folders, "languages")).toEqual(
      new Set(["german", "grammar", "verbs", "french"]),
    );
  });

  it("finds nothing below a folder with no subfolders", () => {
    expect(getDescendantFolderIds(folders, "verbs")).toEqual(new Set());
  });

  it("follows a chain twelve folders deep", () => {
    expect(getDescendantFolderIds(chain, "level-1").size).toBe(11);
  });

  // The server refuses a move that would make a loop, so stored data never
  // has one; this only checks that the page can't hang if it ever did.
  it("finishes even if the folders form a loop", () => {
    const loop = [folder("a", "A", "b"), folder("b", "B", "a")];
    expect(getDescendantFolderIds(loop, "a")).toEqual(new Set(["a", "b"]));
  });
});

describe("getVisibleFolderIds", () => {
  it.each(["", "   "])("shows no folder for the search %j", (term) => {
    expect(getVisibleFolderIds(folders, items, term)).toEqual(new Set());
  });

  it("shows a folder whose name matches, with every folder above it", () => {
    expect(getVisibleFolderIds(folders, items, "gram")).toEqual(
      new Set(["grammar", "german", "languages"]),
    );
  });

  it("shows a folder holding a matching item, with every folder above it", () => {
    expect(getVisibleFolderIds(folders, items, "müde")).toEqual(
      new Set(["verbs", "grammar", "german", "languages"]),
    );
  });

  it("keeps the whole chain above a match twelve folders deep", () => {
    const deepItem = { id: "deep", title: "Deep note", folderId: "level-12" };
    expect(getVisibleFolderIds(chain, [deepItem], "deep").size).toBe(12);
  });

  it("ignores case and the spaces around the search", () => {
    expect(getVisibleFolderIds(folders, items, "  MÜDE ")).toEqual(
      getVisibleFolderIds(folders, items, "müde"),
    );
  });

  // Only matches count as found. What else to show inside a matching folder
  // is the page's decision, not this function's. Grammar holds a match of its
  // own; Verbs, below it, doesn't.
  it("counts a matching folder's subfolders only when they match too", () => {
    expect(getVisibleFolderIds(folders, items, "german")).toEqual(
      new Set(["german", "languages", "grammar"]),
    );
  });

  // The page checks loose items itself, since they're in no folder.
  it("shows no folder for a match among the loose items", () => {
    expect(getVisibleFolderIds(folders, items, "shopping")).toEqual(new Set());
  });
});

// The folder picker: every folder, indented by depth, in the order of the tree.
describe("flattenFolderOptions", () => {
  it("lists every folder in tree order, with its depth", () => {
    expect(flattenFolderOptions(folders, new Set())).toEqual([
      { id: "languages", name: "Languages", depth: 0 },
      { id: "german", name: "German", depth: 1 },
      { id: "grammar", name: "Grammar", depth: 2 },
      { id: "verbs", name: "Verbs", depth: 3 },
      { id: "french", name: "French", depth: 1 },
      { id: "travel", name: "Travel", depth: 0 },
    ]);
  });

  it("leaves out an excluded folder together with everything below it", () => {
    expect(ids(flattenFolderOptions(folders, new Set(["german"])))).toEqual([
      "languages",
      "french",
      "travel",
    ]);
  });

  // What the move dialog does for a folder: the folder itself and everything
  // below it are not places it can go. Where it is now still is.
  it("offers a moved folder every place except itself and its subfolders", () => {
    const moving = new Set(["grammar", ...getDescendantFolderIds(folders, "grammar")]);
    expect(ids(flattenFolderOptions(folders, moving))).toEqual([
      "languages",
      "german",
      "french",
      "travel",
    ]);
  });
});
