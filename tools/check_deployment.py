"""Test deployed blob storage with synthetic data. No blockchain interaction."""

import argparse
import hashlib
import json
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="https://infra-serve-json.vercel.app")
    parser.add_argument(
        "--env", type=Path, default=Path(__file__).resolve().parents[1] / ".env.local"
    )
    args = parser.parse_args()
    target = urlsplit(args.url)
    if (
        target.scheme != "https"
        or not target.hostname
        or target.username
        or target.password
        or target.query
        or target.fragment
    ):
        parser.error(
            "Use a public HTTPS origin without credentials or query parameters"
        )
    values = {}
    try:
        for line in args.env.read_text().splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and not key.startswith("#"):
                values[key] = value.strip().strip("\"'")
        secret = values["INFRA_UPLOAD_SECRET"]
        if len(secret) < 32:
            raise ValueError()
    except (OSError, KeyError, ValueError):
        print("FAIL: Set INFRA_UPLOAD_SECRET in .env.local (at least 32 characters).")
        return 1
    opener = build_opener(NoRedirect())
    address, nonce = "5" * 48, uuid4().hex
    # Reserved synthetic test path, not a registered hotkey or gradeable prediction.
    base = args.url.rstrip("/") + "/api/v1/sn89/blobs/testnet/" + address
    url = base + "/" + nonce + ".json"
    blob = dict(
        v=1,
        round=1,
        hk=address,
        owner_pk="11" * 32,
        commit="22" * 32,
        C=dict(nonce="33" * 12, ct="44" * 32),
        W_owner=dict(pke="55" * 32, nonce="66" * 12, ct="77" * 48),
        W_time=dict(ct="88" * 100),
        alg="x25519-hkdf-sha256+chacha20poly1305+drand-tlock",
    )
    binding = hashlib.sha256((address + ":1:").encode())
    binding.update(bytes.fromhex(blob["owner_pk"]))
    binding.update(b":")
    binding.update(bytes.fromhex(blob["W_owner"]["pke"]))
    blob["binding"] = binding.hexdigest()

    def call(destination, data=None):
        headers = {"Accept": "application/json"}
        if data is not None:
            headers.update(
                {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + secret,
                }
            )
        request = Request(
            destination,
            headers=headers,
            data=json.dumps(data).encode() if data is not None else None,
            method="PUT" if data is not None else "GET",
        )
        with opener.open(request, timeout=20) as response:
            return response.status, json.load(response)

    try:
        status, result = call(url, blob)
        if status != 201 or not result.get("stored"):
            raise ValueError("Upload not acknowledged")
        print("PASS: authenticated upload stored the test JSON.")
        status, received = call(url)
        if status != 200 or received != blob:
            raise ValueError("Downloaded content does not match")
        print("PASS: public download matches the uploaded JSON.")
        _, index = call(base + "/index.json")
        if nonce not in index.get("nonces", []):
            raise ValueError("Test JSON absent from discovery index")
        print("PASS: discovery index contains the test JSON.")
        status, retry = call(url, blob)
        if status != 200 or not retry.get("duplicate"):
            raise ValueError("Identical retry was not idempotent")
        print("PASS: identical retry does not overwrite or create another file.")
        print("Open in browser: " + url)
        print(
            "No chain submission was made. One small synthetic test object remains in Blob storage."
        )
        return 0
    except HTTPError as error:
        try:
            code = json.loads(error.read(4096)).get("code", "HTTP_" + str(error.code))
            if not isinstance(code, str) or not code.replace("_", "").isalnum():
                code = "HTTP_" + str(error.code)
        except (ValueError, AttributeError):
            code = "HTTP_" + str(error.code)
        print("FAIL: " + code)
        if code == "UNAUTHORIZED":
            print("Local INFRA_UPLOAD_SECRET differs from the deployed value.")
        elif code == "UPLOAD_NOT_CONFIGURED":
            print("Set INFRA_UPLOAD_SECRET in Vercel Production and redeploy.")
        elif code == "STORAGE_UNAVAILABLE":
            print(
                "Check the deployed Blob store token/access and Vercel function logs."
            )
        return 1
    except (URLError, TimeoutError, OSError, ValueError):
        print("FAIL: network error or unexpected response; check Vercel function logs.")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
