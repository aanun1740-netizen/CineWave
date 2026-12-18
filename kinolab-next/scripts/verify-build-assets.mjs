import { access, readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

const root=resolve(process.argv[2]||"dist");
const entries=["index.html","admin/index.html"];
let checked=0;
for(const entry of entries){
  const html=await readFile(resolve(root,entry),"utf8");
  const refs=[...html.matchAll(/(?:src|href)="([^"\n]+)"/g)]
    .map(match=>match[1])
    .filter(value=>!/^([a-z]+:|#|\/\/)/i.test(value));
  if(!refs.length)throw Error(entry+" contains no local asset references");
  for(const ref of refs){
    const clean=decodeURIComponent(ref.split(/[?#]/)[0]);
    const target=clean.startsWith("/")
      ? resolve(root,"."+clean)
      : resolve(root,entry.includes("/")?entry.slice(0,entry.lastIndexOf("/")):".",clean);
    if(target!==root&&!target.startsWith(root+sep))throw Error("Asset path escapes build: "+ref);
    try{await access(target);}catch{throw Error(entry+" references missing build asset: "+ref);}
    checked++;
  }
}
console.log("Verified "+entries.length+" HTML entries and "+checked+" local references inside the candidate build.");
