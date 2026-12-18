# Week 6 Exercise 1

Media Studio uploads up to 50 MiB directly to S3 or Cloudflare R2. The browser sends post metadata as JSON, and MongoDB stores the caption and object metadata. Google sign-in supplies a Firebase ID token for each API request.

## Run

Use Node 24, MongoDB, Firebase Auth with Google enabled, and an S3-compatible bucket. Run `npm ci`, copy `.env.example` to `.env`, fill in the service configuration, then run `npm start`. Visit http://localhost:3000. Set a Firebase authorized domain, restrict bucket CORS to the app origin, allow PUT with Content-Type and If-None-Match, and give public reads a separate media origin that disables MIME sniffing.

| API | Request and result |
| --- | --- |
| POST /api/media/presign | Accepts contentType and size. Returns a five-minute PUT URL, required headers, uploadId and mediaUrl. |
| POST /api/posts | Accepts uploadId, mediaUrl and caption. Checks the ownership and metadata of the object. A repeated publish returns the existing post. |
| GET /api/posts | Lists the signed-in user's latest 50 posts. |
| POST /api/avatar | Accepts one multipart avatar. Multer caps file size at 5 MiB and the server checks the binary signature. |

The signature binds content type, length and the write-once condition. The browser sets Content-Length when sending a File. Pending grants expire and are cleared by MongoDB TTL. A deployed installation must arrange cleanup for objects that were never published.

Run `npm test` for the signing, schema and endpoint checks. Set TEST_S3_ENDPOINT and TEST_MONGODB_URI to also exercise a direct PUT, write-once enforcement and metadata persistence against a test storage service and MongoDB. The smoke test creates and removes its own bucket and database. It was verified with Moto and MongoDB 8 locally. Live Cloudflare R2, production CDN and Firebase sign-in require service credentials.

The lab uses Mongoose 8 and its driver is pinned to 6.22.0. The app uses direct MongoDB connections and disables OIDC for this lab because the driver 6 line has open advisories for SRV and OIDC. See the [SRV](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) and [OIDC](https://github.com/advisories/GHSA-c5cf-gf4q-92vj) advisories and the [R2 conditional write docs](https://developers.cloudflare.com/r2/api/s3/conditional-operations/).
