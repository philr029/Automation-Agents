import "server-only";
export const demoMode = () => process.env.DEMO_MODE === "true";
export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
export const entraConfigured = () => !!(process.env.ENTRA_CLIENT_ID && process.env.ENTRA_CLIENT_SECRET);
export const aiConfigured = () => !!process.env.ANTHROPIC_API_KEY;
