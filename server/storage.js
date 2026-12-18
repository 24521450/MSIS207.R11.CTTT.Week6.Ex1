import { S3Client, PutObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const uploadSeconds = 300;

export function createStorage({ endpoint, region, bucket, accessKeyId, secretAccessKey, base, client }) {
  const s3 = client ?? new S3Client({
    endpoint, region, forcePathStyle: true, requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: { accessKeyId, secretAccessKey },
  });
  const headers = new Set(['content-type', 'content-length', 'if-none-match']);
  return {
    presign(key, contentType, size) {
      return getSignedUrl(s3, new PutObjectCommand({
        Bucket: bucket, Key: key, ContentType: contentType, ContentLength: size, IfNoneMatch: '*',
      }), { expiresIn: uploadSeconds, signableHeaders: headers });
    },
    async head(key) {
      try {
        const object = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { contentType: object.ContentType, size: object.ContentLength };
      } catch (error) {
        if (error.$metadata?.httpStatusCode === 404) return null;
        throw error;
      }
    },
    async avatar(key, contentType, body) {
      await s3.send(new PutObjectCommand({
        Bucket: bucket, Key: key, ContentType: contentType, ContentLength: body.length,
        Body: body, IfNoneMatch: '*',
      }));
      return this.url(key);
    },
    url(key) {
      return new URL(key, base.endsWith('/') ? base : base + '/').href;
    },
  };
}
