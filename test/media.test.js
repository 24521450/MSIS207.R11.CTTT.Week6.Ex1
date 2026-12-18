import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../server/app.js';
import { createStorage } from '../server/storage.js';
import { Post } from '../server/models.js';

test('the PUT signature binds type, length, write-once and a 300-second expiry', async () => {
  const storage = createStorage({
    endpoint: 'http://127.0.0.1:9000', region: 'us-east-1', bucket: 'media',
    accessKeyId: 'test-key', secretAccessKey: 'test-secret', base: 'https://media.example.test',
  });
  const url = new URL(await storage.presign('media/test', 'video/mp4', 4096));
  const headers = url.searchParams.get('X-Amz-SignedHeaders').split(';');
  for (const name of ['content-type', 'content-length', 'if-none-match']) assert.ok(headers.includes(name), name);
  assert.equal(url.searchParams.get('X-Amz-Expires'), '300');
});

test('post schema rejects undeclared fields and indexes author and chronology', () => {
  assert.throws(() => new Post({ unexpected: true }), /strict/i);
  assert.ok(Post.schema.indexes().some(([index]) =>
    index.authorUid === 1 && index.createdAt === -1 && index._id === -1));
});

test('authenticated publish validates the object, ownership and repeat requests', async t => {
  const grants = new Map();
  const objects = new Map();
  const rows = new Map();
  const app = createApp({
    verify: async token => ({ uid: token }),
    grants: {
      create: async row => { grants.set(row._id, row); },
      findOne: async ({ _id, authorUid }) => {
        const grant = grants.get(_id);
        return grant?.authorUid === authorUid ? grant : null;
      },
    },
    posts: {
      findOne: async ({ uploadId, authorUid }) => {
        const row = rows.get(uploadId);
        return row?.authorUid === authorUid ? row : null;
      },
      create: async row => { rows.set(row.uploadId, row); return row; },
      find: ({ authorUid }) => ({
        sort: () => ({ limit: async () => [...rows.values()].filter(row => row.authorUid === authorUid) }),
      }),
    },
    storage: {
      presign: async key => 'https://uploads.example.test/' + key,
      head: async key => objects.get(key),
      url: key => 'https://media.example.test/' + key,
      avatar: async (_key, mime) => mime,
    },
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const post = (path, body, uid) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(uid && { Authorization: 'Bearer ' + uid }) },
    body: JSON.stringify(body),
  });

  assert.equal((await post('media/presign', { contentType: 'image/png', size: 42 })).status, 401);
  assert.equal((await post('media/presign', { contentType: 'text/html', size: 1 }, 'alice')).status, 400);
  const signed = await post('media/presign', { contentType: 'image/png', size: 42 }, 'alice');
  assert.equal(signed.status, 201);
  const { uploadId } = await signed.json();
  assert.equal((await post('posts', { uploadId }, 'alice')).status, 409);
  assert.equal((await post('posts', { uploadId }, 'bob')).status, 404);
  const key = 'media/' + uploadId;
  objects.set(key, { contentType: 'image/png', size: 41 });
  assert.equal((await post('posts', { uploadId }, 'alice')).status, 409);
  objects.set(key, { contentType: 'image/png', size: 42 });
  assert.equal((await post('posts', { uploadId, mediaUrl: 'https://invalid.example' }, 'alice')).status, 400);
  const result = await post('posts', { uploadId, caption: 'Photo', mediaUrl: 'https://media.example.test/' + key }, 'alice');
  assert.equal(result.status, 201);
  assert.equal((await result.json()).mediaUrl, 'https://media.example.test/' + key);
  assert.equal((await post('posts', { uploadId }, 'alice')).status, 200);
  const feed = await fetch(base + 'posts', { headers: { Authorization: 'Bearer alice' } });
  assert.equal((await feed.json()).length, 1);

  async function avatar(data) {
    const form = new FormData();
    form.append('avatar', new Blob([data], { type: 'image/png' }), 'photo.png');
    return fetch(base + 'avatar', { method: 'POST', headers: { Authorization: 'Bearer alice' }, body: form });
  }
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAj0AAAAASUVORK5CYII=', 'base64');
  assert.equal((await avatar(png)).status, 201);
  assert.equal((await avatar('invalid image')).status, 415);
  assert.equal((await avatar(Buffer.alloc(5 * 1024 * 1024 + 1))).status, 413);
});
