import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createApp } from '../server/app.js';
import { createStorage } from '../server/storage.js';
import { Post, Upload } from '../server/models.js';

const endpoint = process.env.TEST_S3_ENDPOINT;
const mongo = process.env.TEST_MONGODB_URI;

test('direct PUT round trip to S3 and metadata persistence in MongoDB', { skip: !endpoint || !mongo }, async t => {
  const nonce = randomUUID();
  const bucket = 'week6-smoke-' + nonce;
  const accessKeyId = process.env.TEST_S3_ACCESS_KEY_ID || 'local-key';
  const secretAccessKey = process.env.TEST_S3_SECRET_ACCESS_KEY || 'local-secret';
  const region = process.env.TEST_S3_REGION || 'us-east-1';
  const client = new S3Client({
    endpoint, region, forcePathStyle: true, requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: { accessKeyId, secretAccessKey },
  });
  const storage = createStorage({ bucket, base: 'https://media.example.test/', client });
  await client.send(new CreateBucketCommand({
    Bucket: bucket,
    ...(region === 'us-east-1' ? {} : { CreateBucketConfiguration: { LocationConstraint: region } }),
  }));
  let key;
  t.after(async () => {
    try {
      if (key) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      await client.send(new DeleteBucketCommand({ Bucket: bucket }));
    } finally {
      client.destroy();
    }
  });
  await mongoose.connect(mongo, { dbName: 'week6_smoke_' + nonce });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await Promise.all([Post.init(), Upload.init()]);
  const app = createApp({
    verify: async token => ({ uid: token }), posts: Post, grants: Upload, storage,
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');

  function post(route, payload) {
    return fetch('http://127.0.0.1:' + server.address().port + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer local-fixture' },
      body: JSON.stringify(payload),
    });
  }
  const media = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAj0AAAAASUVORK5CYII=', 'base64');
  const presign = await post('/api/media/presign', { contentType: 'image/png', size: media.length });
  assert.equal(presign.status, 201);
  const signed = await presign.json();
  key = 'media/' + signed.uploadId;
  const upload = await fetch(signed.url, { method: 'PUT', headers: signed.headers, body: media });
  assert.ok(upload.ok, 'Storage HTTP status: ' + upload.status);
  const duplicate = await fetch(signed.url, { method: 'PUT', headers: signed.headers, body: media });
  assert.equal(duplicate.status, 412);
  const publish = await post('/api/posts', { uploadId: signed.uploadId, mediaUrl: signed.mediaUrl, caption: 'Local verification' });
  assert.equal(publish.status, 201);
  const stored = await Post.findOne({ uploadId: signed.uploadId }).lean();
  assert.equal(stored.mediaUrl, signed.mediaUrl);
  assert.equal(stored.size, media.length);
  assert.equal(stored.caption, 'Local verification');
  if (process.env.TEST_RESULT_PATH) await writeFile(process.env.TEST_RESULT_PATH, JSON.stringify(stored, null, 2));
  assert.deepEqual(Object.keys(stored).sort(), [
    '_id', 'authorUid', 'caption', 'contentType', 'createdAt', 'mediaUrl', 'size', 'updatedAt', 'uploadId',
  ]);
});
