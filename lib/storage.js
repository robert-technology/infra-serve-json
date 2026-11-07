import {get,put,list} from '@vercel/blob';
export const storage={
 async read(path) {
  const result=await get(path,{access:'private',useCache:false});
  if (!result) return null;
  return JSON.parse(await new Response(result.stream).text());
 },
 async create(path,body) { return put(path,body,{access:'private',addRandomSuffix:false,allowOverwrite:false,contentType:'application/json'}); },
 async index(prefix) {
  let cursor; const entries=[];
  do {
   const page=await list({prefix,cursor,limit:1000});
   for (const blob of page.blobs) {
    const name=blob.pathname.slice(prefix.length);
    if (/^[a-f0-9]{32}\.json$/.test(name)) entries.push({nonce:name.slice(0,-5),at:blob.uploadedAt});
   }
   cursor=page.hasMore?page.cursor:undefined;
  } while(cursor);
  return entries.sort((a,b)=>new Date(a.at)-new Date(b.at)).map(e=>e.nonce);
 }
};
