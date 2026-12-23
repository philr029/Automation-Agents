export type Theme = "dark" | "light" | "system";
export const getTheme = (): Theme => (localStorage.getItem("bf-theme") as Theme) || "dark";
export function setTheme(t: Theme) { localStorage.setItem("bf-theme", t); document.documentElement.dataset.theme = t === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : t; dispatchEvent(new Event("bf-theme")); }
export const motionOff = () => localStorage.getItem("bf-motion") === "off";
export function setMotionOff(off: boolean) { localStorage.setItem("bf-motion", off ? "off" : "on"); if (off) document.documentElement.dataset.motion = "off"; else delete document.documentElement.dataset.motion; }
