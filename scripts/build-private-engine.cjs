const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const esbuild = require("esbuild");
const root = path.resolve(__dirname, "..");
const output = esbuild
  .buildSync({
    absWorkingDir: root,
    entryPoints: ["src/private/engine-entry.js"],
    bundle: true,
    platform: "browser",
    target: "es2022",
    format: "iife",
    minify: true,
    legalComments: "none",
    write: false,
    loader: { ".wasm": "binary" },
  })
  .outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const hash = createHash("sha256").update(output).digest("base64");
const csp = `default-src 'none'; script-src 'sha256-${hash}' 'wasm-unsafe-eval'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'`;
const notice = fs
  .readFileSync(
    path.join(
      path.dirname(require.resolve("@xian-tech/client/matrict/prover.wasm")),
      "NOTICE.txt",
    ),
    "utf8",
  )
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;");
const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><pre hidden>${notice}</pre><script>${output}</script>`;
const source = "data:text/html;base64," + Buffer.from(html).toString("base64");
const folder = path.join(root, ".expo", "private-engine");
fs.mkdirSync(folder, { recursive: true });
const dest = path.join(folder, "uri.js"),
  contents = "module.exports=" + JSON.stringify(source) + ";\n";
if (!fs.existsSync(dest) || fs.readFileSync(dest, "utf8") !== contents)
  fs.writeFileSync(dest, contents);
