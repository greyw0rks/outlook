import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";

const types = {".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",
  ".svg":"image/svg+xml",".webp":"image/webp",".woff2":"font/woff2",".txt":"text/plain; charset=utf-8"};
const assets = {};
const paths = ["index.html","style.css","engine.js","app.js","challenges.js","theme.js",
  ...(await readdir("dist/assets")).sort().map(name => "assets/" + name)];
for (const file of paths) {
  const type = types[file.slice(file.lastIndexOf("."))];
  if (!type) throw Error("Unrecognized asset: " + file);
  assets["/" + file] = {type, body:(await readFile("dist/" + file)).toString("base64")};
}
await mkdir("dist/server",{recursive:true});
const source=await readFile("worker/challenges.mjs","utf8");
const market=(await readFile("worker/market-feed.mjs","utf8")).replace(/^export \{.*\};$/m,"");
const events=(await readFile("worker/event-feed.mjs","utf8")).replace(/^export \{.*\};$/m,"");
const worker=source.replace(/^import .*from "\.\/(?:market-feed|event-feed)\.mjs";$/gm,"");
await writeFile("dist/server/index.js", "const ASSETS = " + JSON.stringify(assets) + ";\n" + market + "\n" + events + "\n" + worker);
