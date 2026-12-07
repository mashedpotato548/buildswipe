// The only place that reads configuration from the environment (see .env.example).

const MIN_SECRET_LENGTH = 16;

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. See .env.example.");
  return url;
}

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET is not set or is shorter than ${MIN_SECRET_LENGTH} characters. See .env.example.`,
    );
  }
  return secret;
}
