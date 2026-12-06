import { Directory, File, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";

export async function sharePrivateFile(
  name: string,
  value: string,
  mimeType: string,
  current: () => boolean,
) {
  if (!(await Sharing.isAvailableAsync()))
    throw Error("File sharing is unavailable on this device.");
  if (!current()) return;
  const directory = new Directory(
    Paths.cache,
    "private-export-" + crypto.randomUUID(),
  );
  directory.create();
  const file = new File(directory, name);
  try {
    file.write(value);
    await Sharing.shareAsync(file.uri, { mimeType });
  } finally {
    if (directory.exists) directory.delete();
  }
}

/** Only delete the picker-owned cache copy. A provider URI belongs to the user. */
export async function pickPrivateFile(
  type: string,
  current: () => boolean,
  maxBytes?: number,
) {
  const picked = await DocumentPicker.getDocumentAsync({
    type,
    copyToCacheDirectory: true,
  });
  if (picked.canceled) return null;
  const asset = picked.assets[0]!,
    file = new File(asset.uri);
  const ownDirectory = Paths.cache.uri.replace(/\/$/, "") + "/DocumentPicker/";
  try {
    if (!current()) return null;
    const size = asset.size ?? file.size;
    if (
      maxBytes !== undefined &&
      (!file.exists ||
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > maxBytes)
    )
      throw Error("Choose a one-time XIAN invoice file of at most 32 KiB.");
    const text = await file.text();
    return current() ? text : null;
  } finally {
    if (
      file.uri.startsWith(ownDirectory) &&
      !file.uri.slice(ownDirectory.length).includes("/") &&
      file.exists
    )
      file.delete();
  }
}
