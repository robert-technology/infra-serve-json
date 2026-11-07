# Infra encrypted JSON gateway

Vercel gateway between miner infrastructure and SN89 validators.

## Routes

- `PUT /api/v1/sn89/blobs/{testnet|mainnet}/{hotkey}/{nonce}.json`:
  authenticated infra upload of an official encrypted envelope.
- `GET` or `HEAD` at the same URL: public validator retrieval.
- `GET /api/v1/sn89/blobs/{network}/{hotkey}/index.json`:
  automatically generated `{ "nonces": [...] }` discovery list.

Nonce is 32 lowercase hexadecimal characters, matching the backend prediction
UUID without hyphens. URLs are deterministic and can be committed on-chain
before upload. A missing blob returns 404 with `Cache-Control: no-store` so
validators can retry after upload. Successful reads also avoid gateway caching.

Upload uses `Authorization: Bearer <INFRA_UPLOAD_SECRET>` and
`Content-Type: application/json`; request body is the encrypted envelope itself,
not a plaintext prediction, model credential, wallet keyfile, or wrapper object.
The API validates the pinned SN89 envelope shape and cryptographic binding.
It does not decrypt or grade predictions. Payloads are limited to 128 KiB.

## Persistence and retries

A PRIVATE Vercel Blob store holds immutable encrypted objects. The public API
serves their contents; the storage write token never reaches validators.
Writes use no random suffix and forbid overwrite. Same-path/same-content retries
return 200; different content returns 409. New uploads return 201 only after
storage completes. Indexes are derived from stored blobs, avoiding a shared
mutable index that could lose entries during simultaneous uploads.

The store must be dedicated to this project. Do not delete prediction objects
while they may still be required for grading, appeals or verification. This
project exposes no delete API. Storage/provider administrators can still delete
objects, so operational retention and backups remain your responsibility.

## Deploy to Vercel

1. Import `quasimodo-tech/infra-serve-json`. Framework preset: Other; Node 22+;
   output directory `public` (also configured in vercel.json).
2. Create/connect a **private Vercel Blob store**, producing
   `BLOB_READ_WRITE_TOKEN` in the project environment.
3. Generate a separate random upload secret (for example
   `python3 -c "import secrets; print(secrets.token_urlsafe(48))"`) and save it
   as `INFRA_UPLOAD_SECRET` in Vercel. Store the matching value only in infra's
   server environment. Never commit either secret.
4. Deploy/redeploy. The public blob GET routes must be accessible to validators
   without Vercel deployment protection/login. Upload authentication remains
   enforced by this application.
5. Use the stable production domain, not a disposable preview URL, in commitments:
   `https://YOUR-PROJECT.vercel.app/api/v1/sn89/blobs/mainnet`.

No domain, Vercel store or credentials are provisioned by this repository.
Implementation follows https://vercel.com/docs/vercel-blob/using-blob-sdk.

## Infra contract: broadcast first

Infra prepares the encrypted envelope and final URL, persists it locally, and
broadcasts the commitment. A durable publication worker must then PUT the saved
envelope here. It must retry the exact same path/body after timeouts or 5xx
responses, never repeat the chain broadcast. Show publication pending/failed
separately from chain confirmation; do not mark the entire workflow completed
until publication succeeds. Model API keys and hotkey secrets must never be sent
here. This repository supplies the receiving/serving side; the backend uploader
and its durable retries need integration before using this host for broadcasts.

## Development

```bash
npm ci
npm test
npm run build
```

Tests use an in-memory store and send no predictions to a chain. Live Vercel
storage and deployment must be verified after provisioning the environment.

Infra upload example (run on the infra server, with its secret set in the environment):

```bash
curl --fail-with-body --request PUT \
  --header "Authorization: Bearer $INFRA_UPLOAD_SECRET" \
  --header 'Content-Type: application/json' \
  --data-binary @encrypted-envelope.json \
  'https://YOUR-PROJECT.vercel.app/api/v1/sn89/blobs/mainnet/HOTKEY/NONCE.json'
```

Validators GET that exact URL with no authentication. Replace HOTKEY/NONCE with
those used to prepare the on-chain commitment. Never use plaintext model JSON
as `encrypted-envelope.json`.

## Check a deployed project

After setting the local and deployed `INFRA_UPLOAD_SECRET` to the same value:

```bash
python3 tools/check_deployment.py
```

The default target is https://infra-serve-json.vercel.app. Override it with
`--url https://YOUR-PRODUCTION-DOMAIN`. The script reads only the upload secret
from `.env.local`, never prints it, and checks authenticated upload, public
retrieval, discovery and identical retry behavior. It uses a reserved synthetic
testnet path and makes no blockchain submission. Each run leaves one small test
object in your persistent store; remove those test objects through the storage
dashboard if desired. It does not remove or modify real predictions.
