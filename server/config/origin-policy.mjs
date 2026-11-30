const developmentOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173'
]);

function normalizeOrigin(value) {
  if (typeof value !== 'string') return null;
  const origin = value.trim().replace(/\/$/, '');
  return origin || null;
}

export function isOriginAllowed(
  origin,
  {
    environment = process.env.NODE_ENV,
    clientUrl = process.env.CLIENT_URL
  } = {}
) {
  if (!origin) return true;
  if (!environment || environment === 'development') return true;

  if (environment === 'production') {
    return normalizeOrigin(clientUrl) === origin;
  }

  return developmentOrigins.has(origin);
}
