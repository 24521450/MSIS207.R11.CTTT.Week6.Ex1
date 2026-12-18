import 'dotenv/config';
import mongoose from 'mongoose';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createApp } from './app.js';
import { Post, Upload } from './models.js';
import { createStorage } from './storage.js';

const env = process.env;
const required = ['MONGODB_URI', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY',
  'MEDIA_BASE_URL', 'FIREBASE_PROJECT_ID', 'FIREBASE_AUTH_DOMAIN', 'FIREBASE_API_KEY'];
for (const name of required) if (!env[name]) throw new Error('Missing ' + name);

const firebase = initializeApp({ credential: applicationDefault(), projectId: env.FIREBASE_PROJECT_ID });
const storage = createStorage({
  endpoint: env.S3_ENDPOINT, region: env.S3_REGION || 'auto', bucket: env.S3_BUCKET,
  accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY, base: env.MEDIA_BASE_URL,
});
const mongoUri = env.MONGODB_URI;
if (!mongoUri.startsWith('mongodb://') || /authMechanism=mongodb-oidc/i.test(decodeURIComponent(mongoUri))) {
  throw new Error('Use a direct mongodb:// connection with password or local authentication.');
}
await mongoose.connect(mongoUri);
await Promise.all([Post.init(), Upload.init()]);
const app = createApp({
  verify: token => getAuth(firebase).verifyIdToken(token), posts: Post, grants: Upload, storage,
  firebaseConfig: { projectId: env.FIREBASE_PROJECT_ID, authDomain: env.FIREBASE_AUTH_DOMAIN, apiKey: env.FIREBASE_API_KEY },
});
const port = Number(env.PORT || 3000);
app.listen(port, () => console.log('Media app: http://localhost:' + port));
