import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";

export async function pickWalletBackup(maxBytes?: number) {
  const result = await DocumentPicker.getDocumentAsync({
    type: "application/json",
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;
  const [asset] = result.assets;
  if (!asset) return null;
  const file = new File(asset.uri);
  const pickerDirectory = Paths.cache.uri.replace(/\/$/, "") + "/DocumentPicker/";
  try {
    if (maxBytes !== undefined && file.size > maxBytes)
      throw new Error(`Backup exceeds ${maxBytes / 1000} KB.`);
    return { name: asset.name, contents: await file.text() };
  } finally {
    // Expo returns a direct cache child on iOS and Android. A provider URI belongs to the user.
    if (file.uri.startsWith(pickerDirectory) && !file.uri.slice(pickerDirectory.length).includes("/") && file.exists)
      file.delete();
  }
}
