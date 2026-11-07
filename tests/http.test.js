import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import handler from '../api/gateway.js';
function response(){return {headers:{},setHeader(k,v){this.headers[k]=v;},end(b){this.body=b;}};}
function request(method,body){const req=Readable.from(body?[body]:[]);req.method=method;req.query={environment:'mainnet',address:'5'.repeat(48),file:'a'.repeat(32)+'.json'};req.headers={'content-type':'application/json'};return req;}
test('HTTP upload without authorization fails before reading storage',async()=>{process.env.INFRA_UPLOAD_SECRET='s'.repeat(40);const req=request('PUT','{}'),res=response();await handler(req,res);assert.equal(res.statusCode,401);assert.equal(JSON.parse(res.body).code,'UNAUTHORIZED');assert.equal(res.headers['Cache-Control'],'no-store');});
test('HTTP malformed JSON rejected',async()=>{process.env.INFRA_UPLOAD_SECRET='s'.repeat(40);const req=request('PUT','{'),res=response();req.headers.authorization='Bearer '+process.env.INFRA_UPLOAD_SECRET;await handler(req,res);assert.equal(res.statusCode,400);});
test('HTTP size limit and content type enforced',async()=>{process.env.INFRA_UPLOAD_SECRET='s'.repeat(40);for(const [body,type,status] of [['x'.repeat(131073),'application/json',413],['{}','text/plain',415]]){const req=request('PUT',body),res=response();req.headers.authorization='Bearer '+process.env.INFRA_UPLOAD_SECRET;req.headers['content-type']=type;await handler(req,res);assert.equal(res.statusCode,status);}});
test('query cannot replace HTTP method',async()=>{const req=request('DELETE'),res=response();req.query.method='GET';await handler(req,res);assert.equal(res.statusCode,405);});
