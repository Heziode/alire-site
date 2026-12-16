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

/** The visitor's system as far as the browser ESTABLISHES it; `arch` null = not established (never guessed); '32-bit' = a 32-bit system
 * explicitly signalled (bitness "32"): no alr build runs there. */
export interface DetectedSystem { os: AlrOs; arch: 'x86_64' | 'aarch64' | '32-bit' | null }

/** From navigator.userAgentData high-entropy values (Chromium). A 64-bit architecture only when `bitness` is "64": an x86 or arm
 * system with bitness "32" or none has no established 64-bit architecture (review B7-R1-1). An OS other than macOS, Windows, Linux: null. */
export function systemFromUaData(v: { platform?: string; architecture?: string; bitness?: string }): DetectedSystem | null {
  const os = ({ macOS: 'macos', Windows: 'windows', Linux: 'linux' } as Record<string, AlrOs>)[v.platform ?? ''];
  if (!os) return null;
  const arch = v.bitness === '32' ? '32-bit' : v.bitness !== '64' ? null : v.architecture === 'x86' ? 'x86_64' : v.architecture === 'arm' ? 'aarch64' : null;
  return { os, arch };
}

/** From the user agent string (and navigator.platform when the string names no OS): Safari, Firefox. Only explicit 64-bit tokens give an
 * architecture: Windows "Win64; x64" / "WOW64" (a 64-bit Windows) or "ARM64"; Linux "x86_64" / "aarch64" / "arm64". A Mac gives none
 * (Safari reports Intel on Apple silicon). A phone or a tablet, or no known OS: null. */
export function systemFromUa(ua: string, platform = ''): DetectedSystem | null {
  if (/Android|iPhone|iPad|iPod/.test(ua)) return null;
  const os: AlrOs | null = /Windows/.test(ua) ? 'windows' : /Mac OS X|Macintosh/.test(ua) ? 'macos' : /Linux|X11/.test(ua) ? 'linux'
    : /^Win/.test(platform) ? 'windows' : /^Mac/.test(platform) ? 'macos' : /^Linux/.test(platform) ? 'linux' : null;
  if (!os) return null;
  const s = `${ua} ${platform}`;
  if (os === 'macos') return { os, arch: null };
  if (os === 'windows') return { os, arch: /\bARM64\b/i.test(ua) ? 'aarch64' : /\b(Win64|WOW64|x64)\b/.test(ua) ? 'x86_64' : null };
  return { os, arch: /\b(aarch64|arm64)\b/i.test(s) ? 'aarch64' : /\bx86_64\b/.test(s) ? 'x86_64' : null };
}

/** The file to put first for a detected system, or null (then nothing is recommended: "No build for your system detected — choose below" and
 * the full list). Rule (owner arbitration, review B7-r2):
 *  - the exact OS and 64-bit architecture when the browser establishes them (Windows: the installer first);
 *  - macOS with an UNKNOWN architecture: the universal build (it runs on arm64 and x86_64, and every macOS alr supports is 64-bit);
 *  - a 32-bit system explicitly signalled (bitness "32"), macOS included: nothing;
 *  - any other case (unknown architecture off macOS, an OS without a build, a phone): nothing. Never another file of the same OS. */
export function pickAlrAsset(system: DetectedSystem | null, names: readonly string[]): string | null {
  if (!system || system.arch === '32-bit') return null;
  let best: string | null = null;
  let score = Infinity;
  for (const n of names) {
    const p = alrPlatform(n);
    if (!p || p.os !== system.os) continue;
    const s = system.arch !== null && p.arch === system.arch ? p.rank : p.os === 'macos' && p.arch === 'universal' ? 10 + p.rank : -1;
    if (s >= 0 && s < score) { best = n; score = s; }
  }
  return best;
}

/** Human name of an OS + architecture, as the pick line shows it ("macOS, Apple silicon (aarch64)"). */
export function platformLabel(os: AlrOs, arch: AlrArch): string {
  const o = { linux: 'Linux', macos: 'macOS', windows: 'Windows' }[os];
  const a = arch === 'universal' ? 'universal (Intel and Apple silicon)' : os === 'macos' && arch === 'aarch64' ? 'Apple silicon (aarch64)' : os === 'macos' ? 'Intel (x86_64)' : arch;
  return `${o}, ${a}`;
}
