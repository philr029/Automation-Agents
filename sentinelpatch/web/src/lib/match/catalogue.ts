import { key } from "./version";
/**
 * The curated identity list. A finding can only be "confirmed" when the installed name and publisher both match an entry here
 * and the entry points at the exact vendor and product names used in CVE records. Everything else is at most "potential".
 */
export type Entry = { id: string; name: RegExp; publisher: RegExp; targets: [vendor: string, product: string][]; platforms?: string[] };
export const catalogue: Entry[] = [
  { id: "chrome", name: /^google chrome$/i, publisher: /^google/i, targets: [["Google", "Chrome"]] },
  { id: "edge", name: /^microsoft edge$/i, publisher: /^microsoft/i, targets: [["Microsoft", "Microsoft Edge (Chromium-based)"]] },
  { id: "firefox-esr", name: /^(mozilla )?firefox esr\b/i, publisher: /^mozilla/i, targets: [["Mozilla", "Firefox ESR"]] },
  { id: "firefox", name: /^(mozilla )?firefox( \(.*\))?$/i, publisher: /^mozilla/i, targets: [["Mozilla", "Firefox"]] },
  { id: "thunderbird", name: /^(mozilla )?thunderbird( \(.*\))?$/i, publisher: /^mozilla/i, targets: [["Mozilla", "Thunderbird"]] },
  { id: "7zip", name: /^7-zip\b/i, publisher: /^igor pavlov/i, targets: [["7-Zip", "7-Zip"]] },
  { id: "winrar", name: /^winrar\b/i, publisher: /^win\.rar/i, targets: [["RARLAB", "WinRAR"], ["win.rar GmbH", "WinRAR"]] },
  { id: "notepadpp", name: /^notepad\+\+/i, publisher: /^notepad\+\+ team/i, targets: [["notepad-plus-plus", "notepad-plus-plus"], ["Notepad++", "Notepad++"]] },
  { id: "acrobat-reader", name: /^adobe acrobat( reader| \(64-bit\)|$)/i, publisher: /^adobe/i, targets: [["Adobe", "Acrobat Reader"]] },
  { id: "putty", name: /^putty release/i, publisher: /^simon tatham/i, targets: [["PuTTY", "PuTTY"]] },
  { id: "winscp", name: /^winscp\b/i, publisher: /^martin prikryl/i, targets: [["WinSCP", "WinSCP"]] },
  { id: "vlc", name: /^vlc media player$/i, publisher: /^videolan/i, targets: [["VideoLAN", "VLC media player"], ["VideoLAN", "VLC"]] },
  { id: "teamviewer", name: /^teamviewer( host)?$/i, publisher: /^teamviewer/i, targets: [["TeamViewer", "Remote"], ["TeamViewer", "TeamViewer"]] },
  { id: "git", name: /^git$/i, publisher: /^the git development community/i, targets: [["git", "git"], ["git-for-windows", "git"]] },
  { id: "nodejs", name: /^node\.js$/i, publisher: /^node\.js foundation/i, targets: [["NodeJS", "Node"], ["nodejs", "node"]] },
  { id: "m365", name: /^microsoft 365 apps/i, publisher: /^microsoft/i, targets: [["Microsoft", "Microsoft 365 Apps for Enterprise"]] },
];
export const identify = (name: string, publisher: string) => catalogue.find((e) => e.name.test(name.trim()) && e.publisher.test(publisher.trim())) ?? null;
export const targetKeys = (e: Entry) => e.targets.map(([v, p]) => ({ vkey: key(v), pkey: key(p) }));
