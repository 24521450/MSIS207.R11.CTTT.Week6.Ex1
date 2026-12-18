import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateMongoUri } from '../server/mongo-uri.js';

test('Mongo connection accepts direct password and local authentication', () => {
  assert.equal(validateMongoUri('mongodb://user:password@localhost:27017/week6'), 'mongodb://user:password@localhost:27017/week6');
  assert.equal(validateMongoUri('mongodb://localhost:27017/week6'), 'mongodb://localhost:27017/week6');
});

test('Mongo connection blocks SRV and OIDC driver paths', () => {
  assert.throws(() => validateMongoUri('mongodb+srv://user:password@example.test/week6'), /direct mongodb/);
  assert.throws(() => validateMongoUri('mongodb://user:password@localhost:27017/week6?authMechanism=MONGODB-OIDC'), /OIDC/);
  assert.throws(() => validateMongoUri('mongodb://user:password@localhost:27017/week6?authMechanism=MONGODB-%4fIDC'), /OIDC/);
});