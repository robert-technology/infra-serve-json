import {createHash, timingSafeEqual} from 'node:crypto';
export class HttpError extends Error { constructor(status, code) { super(code); this.status=status; } }
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value==='object') return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
export const encode = value => JSON.stringify(canonical(value));
function exact(value, keys) { return value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).sort().join()===keys.sort().join(); }
function hex(value, bytes) { return typeof value==='string' && /^[a-f0-9]+$/.test(value) && value.length%2===0 && (!bytes || value.length===bytes*2); }
export function validate(blob, address) {
  if (!exact(blob,['v','round','hk','owner_pk','commit','C','W_owner','W_time','binding','alg']) || blob.v!==1 || blob.hk!==address || !Number.isSafeInteger(blob.round) || blob.round<1 || blob.alg!=='x25519-hkdf-sha256+chacha20poly1305+drand-tlock' || !hex(blob.owner_pk,32) || !hex(blob.commit,32) || !hex(blob.binding,32) || !exact(blob.C,['nonce','ct']) || !hex(blob.C.nonce,12) || !hex(blob.C.ct) || blob.C.ct.length<32 || !exact(blob.W_owner,['pke','nonce','ct']) || !hex(blob.W_owner.pke,32) || !hex(blob.W_owner.nonce,12) || !hex(blob.W_owner.ct,48) || !exact(blob.W_time,['ct']) || !hex(blob.W_time.ct)) throw new HttpError(422,'INVALID_ENCRYPTED_ENVELOPE');
  const binding=createHash('sha256').update(address+':'+blob.round+':').update(Buffer.from(blob.owner_pk,'hex')).update(':').update(Buffer.from(blob.W_owner.pke,'hex')).digest('hex');
  if (binding!==blob.binding) throw new HttpError(422,'INVALID_BINDING');
}
export function pathOf(environment,address,file) {
  if (!['testnet','mainnet'].includes(environment) || typeof address!=='string' || !/^[1-9A-HJ-NP-Za-km-z]{46,50}$/.test(address) || typeof file!=='string' || !/^(?:index|[a-f0-9]{32})\.json$/.test(file)) throw new HttpError(404,'NOT_FOUND');
  return `sn89/${environment}/${address}/${file}`;
}
export function authorize(header, secret) {
  if (!secret || secret.length<32) throw new HttpError(503,'UPLOAD_NOT_CONFIGURED');
  const supplied=createHash('sha256').update(typeof header==='string'?header:'').digest();
  const expected=createHash('sha256').update('Bearer '+secret).digest();
  if (!timingSafeEqual(supplied,expected)) throw new HttpError(401,'UNAUTHORIZED');
}
export async function gateway({method,environment,address,file,authorization,body},store,secret) {
  const path=pathOf(environment,address,file);
  if (method==='GET' || method==='HEAD') {
    const data=file==='index.json'?{nonces:await store.index(path.slice(0,-10))}:await store.read(path);
    if (!data) throw new HttpError(404,'NOT_FOUND');
    return {status:200,data};
  }
  if (method!=='PUT') throw new HttpError(405,'METHOD_NOT_ALLOWED');
  authorize(authorization,secret);
  if(file==='index.json') throw new HttpError(405,'INDEX_IS_AUTOMATIC');
  validate(body,address);
  const text=encode(body);
  try { await store.create(path,text); }
  catch(error) {
    const existing=await store.read(path);
    if (!existing) throw error;
    if (encode(existing)!==text) throw new HttpError(409,'BLOB_CONFLICT');
    return {status:200,data:{stored:true,duplicate:true,path:`/api/v1/sn89/blobs/${environment}/${address}/${file}`}};
  }
  return {status:201,data:{stored:true,duplicate:false,path:`/api/v1/sn89/blobs/${environment}/${address}/${file}`}};
}
