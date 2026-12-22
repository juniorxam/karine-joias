import { readFile,readdir,mkdir,writeFile } from "node:fs/promises";
const source=new URL("./catalog-thumbs/",import.meta.url),dest=new URL("../dist/public/catalog-thumbs/",import.meta.url);await mkdir(dest,{recursive:true});let count=0;
for(const pack of (await readdir(source)).filter(n=>/^pack-\d+\.json$/.test(n))){
 for(const [name,base64] of Object.entries(JSON.parse(await readFile(new URL(pack,source),"utf8")))){
  if(!/^[a-f0-9]{24}\.webp$/.test(name)||typeof base64!=="string")throw Error("Invalid thumbnail");
  const b=Buffer.from(base64,"base64");if(b.subarray(0,4).toString()!=="RIFF"||b.subarray(8,12).toString()!=="WEBP")throw Error("Invalid WebP");await writeFile(new URL(name,dest),b);count++;
 }
}console.log(`Generated ${count} catalog WebP thumbnails`);