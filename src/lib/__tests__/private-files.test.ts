const mockShare = jest.fn(async (_uri: string) => undefined);
const mockSave = jest.fn();
const mockDelete = jest.fn();
const mockPick = jest.fn();
let mockHasDialog = true;
let mockExists = true;

jest.mock("expo", () => ({ requireOptionalNativeModule: () => (mockHasDialog ? { save: mockSave } : null) }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: async () => true, shareAsync: (uri: string) => mockShare(uri) }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: (options: unknown) => mockPick(options) }));
jest.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache/" } },
  Directory: class {
    exists = true;
    uri: string;
    constructor(_parent: unknown, name: string) { this.uri = `file:///cache/${name}`; }
    create() {}
    delete() { mockDelete(this.uri); }
  },
  File: class {
    size = 5;
    uri: string;
    constructor(parent: string | { uri: string }, name?: string) { this.uri = typeof parent === "string" ? parent : `${parent.uri}/${name}`; }
    get exists() { return mockExists; }
    write() {}
    async text() { return "contents"; }
    delete() { mockDelete(this.uri); }
  }
}));

/** The phone's save dialog is looked up when the module loads. */
function load(hasDialog: boolean): typeof import("../private-files") {
  mockHasDialog = hasDialog;
  let files!: typeof import("../private-files");
  jest.isolateModules(() => { files = require("../private-files"); });
  return files;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockExists = true;
});

describe("saving", () => {
  // Android's share sheet has no way to keep a file on the phone.
  it.each([true, false])("lets the system ask where to keep a file (kept=%s)", async (kept) => {
    mockSave.mockResolvedValueOnce(kept);
    await expect(load(true).saveFile("backup.json", "{}")).resolves.toBe(kept);
    expect(mockSave).toHaveBeenCalledWith("backup.json", "application/json", "{}");
    expect(mockShare).not.toHaveBeenCalled();
  });

  it("shares the file where the share sheet can save it, and keeps no copy", async () => {
    await expect(load(false).saveFile("backup.json", "{}")).resolves.toBe(false);
    expect(mockShare).toHaveBeenCalledWith(expect.stringMatching(/^file:\/\/\/cache\/private-export-.+\/backup\.json$/));
    expect(mockDelete).toHaveBeenCalledWith(expect.stringMatching(/^file:\/\/\/cache\/private-export-[^/]+$/));
  });

  it.each([true, false])("writes nothing once the wallet is locked (dialog=%s)", async (hasDialog) => {
    await expect(load(hasDialog).saveFile("backup.json", "{}", () => false)).resolves.toBe(false);
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockShare).not.toHaveBeenCalled();
  });
});

describe("picking", () => {
  const own = "file:///cache/DocumentPicker/copy.json";
  const pick = (uri: string, size?: number, current = () => true, maxBytes?: number) => {
    mockPick.mockResolvedValueOnce({ canceled: false, assets: [{ uri, size }] });
    return load(true).pickPrivateFile("application/json", current, maxBytes);
  };

  it("reads the file and deletes the picker's copy of it", async () => {
    await expect(pick(own)).resolves.toBe("contents");
    expect(mockPick).toHaveBeenCalledWith({ type: "application/json", copyToCacheDirectory: true });
    expect(mockDelete.mock.calls).toEqual([[own]]);
  });

  it.each(["content://downloads/backup.json", "file:///sdcard/backup.json", "file:///cache/DocumentPicker/sub/backup.json"])(
    "never deletes %s, which is not its own", async (uri) => {
      await expect(pick(uri)).resolves.toBe("contents");
      expect(mockDelete).not.toHaveBeenCalled();
    });

  it("reads nothing when none was chosen", async () => {
    mockPick.mockResolvedValueOnce({ canceled: true });
    await expect(load(true).pickPrivateFile("application/json", () => true)).resolves.toBeNull();
  });

  it("hands nothing over once the wallet is locked, before or while reading", async () => {
    await expect(pick(own, 5, () => false)).resolves.toBeNull();
    await expect(pick(own, 5, jest.fn().mockReturnValueOnce(true).mockReturnValue(false))).resolves.toBeNull();
    expect(mockDelete).toHaveBeenCalledTimes(2);
  });

  it.each([1, 10, undefined])("accepts %s bytes within the limit", async (size) => {
    await expect(pick(own, size, () => true, 10)).resolves.toBe("contents");
  });

  it.each([0, 11, 1.5])("refuses %s bytes, and still cleans up", async (size) => {
    await expect(pick(own, size, () => true, 10)).rejects.toThrow("at most 32 KiB");
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  it("asks the file itself when the picker names no size", async () => {
    await expect(pick(own, undefined, () => true, 4)).rejects.toThrow("at most 32 KiB");
  });

  it("refuses a file that is gone, and has nothing to clean up", async () => {
    mockExists = false;
    await expect(pick(own, 5, () => true, 10)).rejects.toThrow("at most 32 KiB");
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
