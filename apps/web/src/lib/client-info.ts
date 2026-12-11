import type { SessionClient } from '@tunnelma/shared';

/**
 * Browser name with major version, and operating system, from the user-agent string. Only these
 * coarse values are stored, never the full string, which is close to a fingerprint.
 */
export function describeUserAgent(ua: string): { browser: string; os: string } {
  return { browser: browserOf(ua), os: osOf(ua) };
}

function browserOf(ua: string): string {
  const rules: [RegExp, string][] = [
    [/Edg(?:e|A|iOS)?\/(\d+)/, 'Edge'],
    [/OPR\/(\d+)/, 'Opera'],
    [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/Firefox\/(\d+)/, 'Firefox'],
    [/FxiOS\/(\d+)/, 'Firefox'],
    [/CriOS\/(\d+)/, 'Chrome'],
    [/Chrome\/(\d+)/, 'Chrome'],
    [/Version\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari\//, 'Safari'],
  ];
  for (const [pattern, name] of rules) {
    const major = pattern.exec(ua)?.[1];
    if (major) return `${name} ${major}`;
  }
  return 'Other';
}

function osOf(ua: string): string {
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (ua.includes('Android')) return 'Android';
  if (ua.includes('CrOS')) return 'ChromeOS';
  if (ua.includes('Windows')) return 'Windows';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (ua.includes('Linux')) return 'Linux';
  return 'Other';
}

/** What the session records about the browser (shown in "What's being recorded"). */
export function clientInfo(): SessionClient {
  const { browser, os } = describeUserAgent(navigator.userAgent);
  return {
    browser,
    os,
    viewportWidth: Math.round(window.innerWidth),
    viewportHeight: Math.round(window.innerHeight),
    timezoneOffsetMin: new Date().getTimezoneOffset(),
    language: navigator.language.slice(0, 35),
  };
}
