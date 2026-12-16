// B7-6: the platform of each alr download (the assets of src/generated/install.json, GitHub releases of alire-project/alire, allowlisted
// URLs only: scripts/lib/install.mts), so a page can put first the file that matches the visitor's OS and architecture. The match itself is
// made in the browser (public/assets/site.js, block "alr download"): navigator.userAgentData, else userAgent / platform. Pure, erasable TS.

export type AlrOs = 'linux' | 'macos' | 'windows';
export type AlrArch = 'x86_64' | 'aarch64' | 'universal';
export interface AlrPlatform {
  os: AlrOs;
  arch: AlrArch;
  /** zip (the binaries), installer (Windows .exe), appimage (Linux). */
  format: 'zip' | 'installer' | 'appimage';
  /** Preference among the files of the same OS and architecture: 0 first. Windows: the installer; Linux: the zip, then the AppImage. */
  rank: number;
}

/** The platform of an asset name, or null for the sources and anything else (never offered as the visitor's download). */
export function alrPlatform(name: string): AlrPlatform | null {
  const bin = /-bin-(aarch64|x86_64|universal)-(linux|macos|windows)\.zip$/.exec(name);
  if (bin) {
    const os = bin[2] as AlrOs;
    return { os, arch: bin[1] as AlrArch, format: 'zip', rank: os === 'windows' ? 1 : 0 };
  }
  if (/-installer-x86_64-windows\.exe$/.test(name)) return { os: 'windows', arch: 'x86_64', format: 'installer', rank: 0 };
  if (/-x86_64\.AppImage$/.test(name)) return { os: 'linux', arch: 'x86_64', format: 'appimage', rank: 1 };
  return null;
}

/** Human name of an OS + architecture, as the pick line shows it ("macOS, Apple silicon (aarch64)"). */
export function platformLabel(os: AlrOs, arch: AlrArch): string {
  const o = { linux: 'Linux', macos: 'macOS', windows: 'Windows' }[os];
  const a = arch === 'universal' ? 'universal (Intel and Apple silicon)' : os === 'macos' && arch === 'aarch64' ? 'Apple silicon (aarch64)' : os === 'macos' ? 'Intel (x86_64)' : arch;
  return `${o}, ${a}`;
}
