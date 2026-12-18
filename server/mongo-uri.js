export function validateMongoUri(uri) {
  if (!uri.startsWith('mongodb://')) {
    throw new Error('Use a direct mongodb:// connection with password or local authentication.');
  }
  const parameters = new URL(uri).searchParams;
  if (parameters.get('authMechanism')?.toUpperCase() === 'MONGODB-OIDC') {
    throw new Error('OIDC authentication is disabled for this lab.');
  }
  return uri;
}