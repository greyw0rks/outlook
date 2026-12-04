import { cp, mkdir } from "node:fs/promises";

await mkdir("public",{recursive:true});
await Promise.all(["index.html","style.css","engine.js","app.js","theme.js","challenges.js","assets"].map(name=>cp("dist/"+name,"public/"+name,{recursive:true})));
