import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { uploadSeconds } from './storage.js';

const photos = new Set(['image/jpeg', 'image/png', 'image/webp']);
const accepted = new Set([...photos, 'video/mp4', 'video/webm']);
const maxMediaBytes = 50 * 1024 * 1024;
const avatar = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 2 },
}).single('avatar');
const httpError = (message, status) => Object.assign(new Error(message), { status });

export function createApp({ verify, posts, grants, storage, firebaseConfig = {} }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '8kb' }));
  app.get('/config', (_req, res) => res.json(firebaseConfig));
  app.use('/api', async (req, _res, next) => {
    const token = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
    try {
      if (!token) throw new Error('Missing token');
      req.uid = (await verify(token)).uid;
      if (!req.uid) throw new Error('Missing uid');
    } catch {
      throw httpError('Sign in to continue.', 401);
    }
    next();
  });

  app.post('/api/media/presign', async (req, res) => {
    const { contentType, size } = req.body ?? {};
    if (!accepted.has(contentType) || !Number.isSafeInteger(size) || size < 1 || size > maxMediaBytes) {
      throw httpError('Choose a supported photo or video up to 50 MB.', 400);
    }
    const id = randomUUID();
    await grants.create({
      _id: id, authorUid: req.uid, contentType, size,
      validUntil: new Date(Date.now() + 15 * 60_000),
      deleteAfter: new Date(Date.now() + 24 * 60 * 60_000),
    });
    const url = await storage.presign('media/' + id, contentType, size);
    res.status(201).json({
      uploadId: id, url, mediaUrl: storage.url('media/' + id), headers: { 'Content-Type': contentType, 'If-None-Match': '*' },
      expiresIn: uploadSeconds,
    });
  });

  app.post('/api/posts', async (req, res) => {
    const { uploadId, mediaUrl, caption = '' } = req.body ?? {};
    if (typeof uploadId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(uploadId)
      || typeof caption !== 'string' || caption.length > 500) {
      throw httpError('An upload ID and a caption of up to 500 characters are required.', 400);
    }
    const filter = { uploadId, authorUid: req.uid };
    const previous = await posts.findOne(filter);
    if (previous) return res.json(previous);
    const grant = await grants.findOne({ _id: uploadId, authorUid: req.uid });
    if (!grant || grant.validUntil <= new Date()) throw httpError('Upload expired or unavailable.', 404);
    const key = 'media/' + uploadId;
    const expectedUrl = storage.url(key);
    if (mediaUrl !== undefined && mediaUrl !== expectedUrl) throw httpError('Unexpected media URL.', 400);
    const object = await storage.head(key);
    if (!object || object.size !== grant.size || object.contentType !== grant.contentType) {
      throw httpError('Complete the upload before publishing.', 409);
    }
    try {
      const post = await posts.create({
        ...filter, caption, mediaUrl: expectedUrl, contentType: grant.contentType, size: grant.size,
      });
      res.status(201).json(post);
    } catch (error) {
      if (error.code !== 11000) throw error;
      const existing = await posts.findOne(filter);
      if (!existing) throw error;
      res.json(existing);
    }
  });

  app.get('/api/posts', async (req, res) => {
    res.json(await posts.find({ authorUid: req.uid }).sort({ createdAt: -1, _id: -1 }).limit(50));
  });

  app.post('/api/avatar', avatar, async (req, res) => {
    const type = req.file && await fileTypeFromBuffer(req.file.buffer).catch(() => undefined);
    if (!type || !photos.has(type.mime) || req.file.mimetype !== type.mime) {
      throw httpError('Choose a JPEG, PNG, or WebP image.', 415);
    }
    const url = await storage.avatar('avatars/' + randomUUID() + '.' + type.ext, type.mime, req.file.buffer);
    res.status(201).json({ url });
  });

  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413
      : error instanceof multer.MulterError ? 400 : error.status ?? 500;
    if (status >= 500) console.error(error.name, error.code ?? '');
    res.status(status).json({ error: status >= 500 ? 'Request failed.' : error.message });
  });
  return app;
}
