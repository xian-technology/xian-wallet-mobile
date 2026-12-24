import { readFileSync } from "node:fs";
import { describe, expect, it } from "@jest/globals";

const { scheme } = JSON.parse(readFileSync("app.json", "utf8")).expo;

// Sites open the wallet with this scheme. The native projects are checked in, so app.json alone changes nothing.
describe("the link that opens the wallet", () => {
  it("is registered on Android", () => {
    const manifest = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
    const filters = manifest.slice(manifest.indexOf("<activity ")).match(/<intent-filter>[\s\S]*?<\/intent-filter>/g) ?? [];
    const link = filters.find((filter) => filter.includes(`android:scheme="${scheme}"`));
    for (const name of ["action.VIEW", "category.DEFAULT", "category.BROWSABLE"]) {
      expect(link).toContain(`android.intent.${name}`);
    }
  });

  it("is registered on iOS", () => {
    const types = readFileSync("ios/XianWallet/Info.plist", "utf8").split("CFBundleURLTypes")[1];
    expect(types).toContain(`<string>${scheme}</string>`);
  });
});
