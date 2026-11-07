import {gateway,HttpError} from '../lib/gateway.js';
import {storage} from '../lib/storage.js';
export const config={api:{bodyParser:false}};
export default async function handler(req,res) {
 res.setHeader('Content-Type','application/json');
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 try {
  let body;
  if(req.method==='PUT') {
   // Authenticate before reading a body or touching storage.
   const {authorize}=await import('../lib/gateway.js');
   authorize(req.headers.authorization,process.env.INFRA_UPLOAD_SECRET);
   if((req.headers['content-type']||'').split(';')[0]!=='application/json') throw new HttpError(415,'JSON_REQUIRED');
   if (req.body !== undefined) {
    const text=Buffer.isBuffer(req.body)?req.body.toString():typeof req.body==='string'?req.body:JSON.stringify(req.body);
    if(Buffer.byteLength(text)>131072) throw new HttpError(413,'BODY_TOO_LARGE');
    try {body=JSON.parse(text);} catch {throw new HttpError(400,'INVALID_JSON');}
   } else {
    const chunks=[];let size=0;
    for await(const chunk of req) { size+=Buffer.byteLength(chunk); if(size>131072) throw new HttpError(413,'BODY_TOO_LARGE');chunks.push(Buffer.from(chunk)); }
    try {body=JSON.parse(Buffer.concat(chunks).toString());} catch {throw new HttpError(400,'INVALID_JSON');}
   }
  }
  const result=await gateway({method:req.method,environment:req.query.environment,address:req.query.address,file:req.query.file,authorization:req.headers.authorization,body},storage,process.env.INFRA_UPLOAD_SECRET);
  res.statusCode=result.status;
  res.end(req.method==='HEAD'?undefined:JSON.stringify(result.data));
 } catch(error) {
  res.statusCode=error instanceof HttpError?error.status:503;
  res.end(JSON.stringify({code:error instanceof HttpError?error.message:'STORAGE_UNAVAILABLE'}));
 }
}
