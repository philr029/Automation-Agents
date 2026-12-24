/** Shared by the browser and the server. */
export const MAX_FILE = 25 * 1024 * 1024;
/** Hosts limit one request (Vercel to 4.5 MB), so anything larger than this is sent in parts of this size. */
export const PART = 3 * 1024 * 1024;
export const TOO_BIG = "Files can be up to 25 MB.";
