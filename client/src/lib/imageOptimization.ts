const ext=(type:string)=>type==="image/webp"?"webp":type==="image/avif"?"avif":type==="image/png"?"png":"jpg";
export const imageExtension=(file:Blob)=>ext(file.type);
async function decode<T>(file:File,maxBytes:number,process:(image:HTMLImageElement)=>Promise<T>):Promise<T>{
 if(!["image/jpeg","image/png","image/webp","image/avif"].includes(file.type)||!file.size||file.size>maxBytes)throw Error("Formato ou tamanho de imagem inválido");
 const url=URL.createObjectURL(file);try{
  const image=await new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error("Não foi possível processar a imagem"));img.src=url;});
  if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>80000000)throw Error("Dimensões de imagem não suportadas");
  return await process(image);
 }finally{URL.revokeObjectURL(url);}
}
const encode=(canvas:HTMLCanvasElement,type:string,quality:number)=>new Promise<Blob|null>(resolve=>canvas.toBlob(b=>resolve(b?.type===type&&b.size>0?b:null),type,quality));
const asFile=(blob:Blob,original:File)=>new File([blob],original.name.replace(/\.[^.]+$/,"")+"."+ext(blob.type),{type:blob.type});
export async function normalizeProductImage(file:File):Promise<File>{
 return decode(file,5*1024*1024,async image=>{
  const canvas=document.createElement("canvas");canvas.width=1000;canvas.height=1000;const ctx=canvas.getContext("2d");if(!ctx)throw Error("Não foi possível preparar a imagem");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,1000,1000);ctx.imageSmoothingQuality="high";const scale=Math.min(860/image.naturalWidth,860/image.naturalHeight);
  const w=Math.max(1,Math.round(image.naturalWidth*scale)),h=Math.max(1,Math.round(image.naturalHeight*scale));ctx.drawImage(image,Math.round((1000-w)/2),Math.round((1000-h)/2),w,h);
  const blob=await encode(canvas,"image/webp",.88)||await encode(canvas,"image/jpeg",.9);if(!blob)throw Error("Não foi possível gerar a imagem");return asFile(blob,file);
 });
}
export async function optimizeBanner(file:File,maxSide:number,maxBytes:number):Promise<File>{
 return decode(file,maxBytes,async image=>{
  const scale=Math.min(1,maxSide/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));const ctx=canvas.getContext("2d");if(!ctx)return file;
  ctx.imageSmoothingQuality="high";ctx.drawImage(image,0,0,canvas.width,canvas.height);const blob=await encode(canvas,"image/webp",.88);return !blob||blob.size>maxBytes||(scale===1&&blob.size>=file.size)?file:asFile(blob,file);
 });
}