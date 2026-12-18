import mongoose from 'mongoose';

const { Schema } = mongoose;
const post = new Schema({
  authorUid: { type: String, required: true, immutable: true },
  uploadId: { type: String, required: true, unique: true, immutable: true },
  mediaUrl: { type: String, required: true, immutable: true },
  contentType: { type: String, required: true, immutable: true },
  size: { type: Number, required: true, min: 1, immutable: true },
  caption: { type: String, trim: true, maxlength: 500, default: '' },
}, { timestamps: true, strict: 'throw', versionKey: false });
post.index({ authorUid: 1, createdAt: -1, _id: -1 });

const grant = new Schema({
  _id: String,
  authorUid: { type: String, required: true },
  contentType: { type: String, required: true },
  size: { type: Number, required: true },
  validUntil: { type: Date, required: true },
  deleteAfter: { type: Date, required: true, expires: 0 },
}, { strict: 'throw', versionKey: false });

export const Post = mongoose.model('Post', post);
export const Upload = mongoose.model('UploadGrant', grant);
