function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export const config = {
  port: positiveInt(process.env.APP_PORT, 3001),
  demoAppUrl: process.env.DEMO_APP_URL ?? 'http://127.0.0.1:3002',
} as const;
