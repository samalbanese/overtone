/**
 * Project rules that used to live as prose in AGENTS.md and the design docs, now checked on
 * every `npm test`. Each failure message says what the rule protects and how to fix it.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEMOS } from '../src/audio/demos';
import {
  MAX_DURATION,
  MAX_ENGINE_EDITS,
  MAX_SAMPLE_RATE,
  MIN_SAMPLE_RATE,
} from '../src/audio/engine';
import { FFT_SIZE, HOP_SIZE } from '../src/audio/stft';
import { MAX_EDITS, MAX_FILE_MB } from '../src/config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter((path) => path && existsSync(join(root, path)));
const textFiles = files.filter((path) => /\.(md|ts|tsx|css|html|json|ya?ml|svg|txt)$/.test(path));
const sourceFiles = files.filter(
  (path) => /^src\/.*\.(ts|tsx)$/.test(path) && !/\.test\.ts$/.test(path),
);
const markdownFiles = files.filter((path) => path.endsWith('.md'));
const cssFiles = files.filter((path) => /^src\/.*\.css$/.test(path));

/** Lines of a file that match a pattern, as "path:line: text", for readable failures. */
function matches(path: string, pattern: RegExp): string[] {
  return read(path)
    .split('\n')
    .flatMap((line, index) => (pattern.test(line) ? [`${path}:${index + 1}: ${line.trim()}`] : []));
}

describe('audio stays in the browser', () => {
  it('uses none of the browser network APIs in the studio source', () => {
    const network =
      /\bfetch\s*\(|\bXMLHttpRequest\b|\bsendBeacon\b|\bWebSocket\b|\bEventSource\b|\bRTCPeerConnection\b|\bimportScripts\s*\(|\bimport\s*\(\s*["'`]https?:/;
    expect(
      sourceFiles.flatMap((path) => matches(path, network)),
      'Recordings must never leave the device. Remove the network call; the studio is static.',
    ).toEqual([]);
  });

  it('loads no analytics, trackers or remote scripts, styles or media', () => {
    const analytics =
      /gtag|googletagmanager|google-analytics|plausible\.io|posthog|mixpanel|segment\.(io|com)|hotjar|clarity\.ms|sentry/i;
    // Anything the browser would fetch from another site, in HTML or JSX. Plain <a href> links
    // and <meta> preview tags are not fetched by the page, so they are allowed. Elements are
    // matched across lines, because Prettier puts long JSX attributes on lines of their own.
    const remoteInHtml =
      /<(script|img|iframe|audio|video|source|embed|object)\b[^>]*\b(src|data)=\{?\s*["'`]?(https?:)?\/\/|<link\b(?![^>]*rel=\{?\s*["'`](canonical|me|author|alternate)["'`])[^>]*href=\{?\s*["'`]?(https?:)?\/\//gi;
    const remoteInCode =
      /\b(src|poster|srcSet|action)=\{?\s*["'`](https?:)?\/\/|\bnew Audio\(\s*["'`](https?:)?\/\/|\.src\s*=\s*["'`](https?:)?\/\/|url\(\s*["']?(https?:)?\/\/|@import\s+(url\()?\s*["']?(https?:)?\/\//;
    const elements = (path: string) =>
      [...read(path).matchAll(remoteInHtml)].map(
        (match) =>
          `${path}:${read(path).slice(0, match.index).split('\n').length}: ${match[0].slice(0, 80)}`,
      );
    expect(
      [
        ...[...sourceFiles, 'index.html'].flatMap((path) => matches(path, analytics)),
        ...[...sourceFiles, 'index.html'].flatMap(elements),
        ...[...sourceFiles, ...cssFiles].flatMap((path) => matches(path, remoteInCode)),
      ],
      'OVERTONE has no analytics and ships its own fonts, code, icons and media.',
    ).toEqual([]);
  });

  it('keeps runtime dependencies to the reviewed list', () => {
    const reviewed = [
      '@fontsource/ibm-plex-mono',
      '@fontsource/space-grotesk',
      'lucide-react',
      'react',
      'react-dom',
    ];
    const runtime = Object.keys(JSON.parse(read('package.json')).dependencies ?? {});
    expect(
      runtime.filter((name) => !reviewed.includes(name)),
      'A new runtime dependency ships to every visitor. OVERTONE has no backend, analytics or paid ' +
        'services; if the package is none of those, add it to `reviewed` in checks/repo-rules.test.ts.',
    ).toEqual([]);
  });
});

describe('nothing private in the repository', () => {
  it('has no environment files or credentials', () => {
    const envFiles = files.filter(
      (path) => /(^|\/)\.env(\.|$)/.test(path) && !path.endsWith('.example'),
    );
    const secret =
      /sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{22,}|glpat-[A-Za-z0-9_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
    expect([...envFiles, ...textFiles.flatMap((path) => matches(path, secret))]).toEqual([]);
  });

  it('has no email addresses or phone numbers', () => {
    const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
    const phone =
      /\btel:|\(\d{3}\)\s?\d{3}-\d{4}\b|\b\d{3}[-.]\d{3}[-.]\d{4}\b|\+\d{1,3}[\s.-]\d{2,4}[\s.-]\d{3,4}[\s.-]\d{3,4}\b/;
    // Addresses that identify nobody: no-reply, git remotes, example.com and image@2x.png names.
    const harmless = /noreply|^git@github\.com$|@example\.com$|@\dx\.(png|jpe?g|webp|svg)$/i;
    const scanned = textFiles.filter(
      (path) => !['package-lock.json', 'THIRD_PARTY_NOTICES.md'].includes(path),
    );
    const found = scanned.flatMap((path) => [
      ...read(path)
        .split('\n')
        .flatMap((line, index) =>
          (line.match(email) ?? [])
            .filter((address) => !harmless.test(address))
            .map((address) => `${path}:${index + 1}: ${address}`),
        ),
      ...matches(path, phone),
    ]);
    expect(
      found,
      'Public credit is the name and github.com/samalbanese only. Remove personal contact details.',
    ).toEqual([]);
  });

  it('credits commits to no-reply addresses', () => {
    const authors = execFileSync('git', ['log', '--format=%ae%n%ce'], {
      cwd: root,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);
    expect(
      [...new Set(authors.filter((address) => !/noreply/i.test(address)))],
      'Commit with the GitHub no-reply address: git config user.email <id>+<user>@users.noreply.github.com',
    ).toEqual([]);
  });
});

describe('generated examples are labeled as generated', () => {
  it.each(DEMOS.map((demo) => [demo.name, demo] as const))('%s', (_, demo) => {
    expect(demo.description).toMatch(/^Original generated example: /);
    expect(`${demo.name} ${demo.subtitle} ${demo.description}`).not.toMatch(
      /field recording|recorded (in|at|on|live)/i,
    );
  });
});

describe('documentation matches the code', () => {
  const word = [
    ...['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'],
    ...['eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen'],
  ];

  it('states every limit and setting with its current value', () => {
    const kHz = (hz: number) => hz / 1000;
    const required: Record<string, string[]> = {
      'docs/customizing.md': [
        `| ${MAX_DURATION} seconds |`,
        `| ${MAX_FILE_MB} MB`,
        `| ${MAX_EDITS} `,
        `| ${MAX_ENGINE_EDITS} `,
        `| ${kHz(MIN_SAMPLE_RATE)}–${kHz(MAX_SAMPLE_RATE)} kHz`,
        `| ${FFT_SIZE.toLocaleString('en-US')} samples`,
        `| ${HOP_SIZE.toLocaleString('en-US')} samples`,
      ],
      'docs/methodology.md': [
        `**${FFT_SIZE.toLocaleString('en-US')}-sample transform**`,
        `**${HOP_SIZE.toLocaleString('en-US')}-sample hop**`,
        `from ${MIN_SAMPLE_RATE.toLocaleString('en-US')} to ${MAX_SAMPLE_RATE.toLocaleString('en-US')} Hz`,
        `up to ${MAX_FILE_MB} MB, between 0.1 and ${MAX_DURATION} seconds`,
        `up to ${word[MAX_EDITS] ?? MAX_EDITS} region edits`,
      ],
      'docs/guide.md': [
        `up to ${MAX_FILE_MB} MB and between 0.1 and ${MAX_DURATION} seconds`,
        `"${MAX_EDITS}-edit limit reached"`,
      ],
      'README.md': [`up to ${MAX_DURATION} seconds, ${MAX_FILE_MB} MB`],
    };
    const missing = Object.entries(required).flatMap(([path, phrases]) =>
      phrases
        .filter((phrase) => !read(path).includes(phrase))
        .map((phrase) => `${path}: "${phrase}"`),
    );
    expect(missing, 'Update these docs to the values in src/config.ts and src/audio/.').toEqual([]);
  });

  it('uses the current limits wherever the docs state one', () => {
    const stated: [RegExp, number, string][] = [
      [/between 0\.1 and (\d+(?:\.\d+)?) seconds/g, MAX_DURATION, 'MAX_DURATION'],
      [/up to (\d+(?:\.\d+)?) seconds, \d+ MB/g, MAX_DURATION, 'MAX_DURATION'],
      [/larger than (\d+(?:\.\d+)?) MB/g, MAX_FILE_MB, 'MAX_FILE_MB'],
    ];
    // verification.md is a dated record: its values describe the release they verified.
    const wrong = markdownFiles
      .filter((path) => path !== 'docs/verification.md')
      .flatMap((path) =>
        stated.flatMap(([pattern, value, name]) =>
          [...read(path).matchAll(pattern)]
            .filter((match) => Number(match[1]) !== value)
            .map((match) => `${path}: "${match[0]}" (${name} is ${value})`),
        ),
      );
    expect(wrong).toEqual([]);
  });

  it('states the strength settings with their current values', () => {
    const slider = read('src/App.tsx').match(
      /className="reduction-range"[\s\S]{0,300}?min="(-\d+)"\s+max="(-\d+)"/,
    );
    const isolate = read('src/App.tsx').match(/kind === 'isolate' \? (-\d+)/);
    const floor = read('src/audio/engine.ts').match(/edit\.gainDb < (-\d+)/);
    expect(
      slider && isolate && floor,
      'Could not find the reduction slider or the isolate depth in src/App.tsx, or the gain ' +
        'floor in validateEdits; point this check at where they moved.',
    ).toBeTruthy();
    const minus = (value: string) => `−${value.slice(1)}`;
    const [low, high, depth, engineFloor] = [slider![1], slider![2], isolate![1], floor![1]].map(
      minus,
    );
    const required: Record<string, string[]> = {
      'README.md': [`${high} dB is subtle, ${low} dB is nearly silent`],
      'docs/customizing.md': [
        `| ${high} to ${low} dB`,
        `| ${depth} dB `,
        `accepts 0 to ${engineFloor} dB`,
      ],
      'docs/methodology.md': [
        `accepts gains from 0 to ${engineFloor} dB`,
        `runs from ${high} to ${low} dB, and isolation uses ${depth} dB`,
      ],
    };
    const missing = Object.entries(required).flatMap(([path, phrases]) =>
      phrases
        .filter((phrase) => !read(path).includes(phrase))
        .map((phrase) => `${path}: "${phrase}"`),
    );
    expect(missing, 'Update these docs to the strength settings in the code.').toEqual([]);
  });

  it('counts the generated examples correctly everywhere', () => {
    const count =
      /\b(other\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:(?:original|generated|built-in|synthesized)\s+)+(?:audio\s+)?(?:examples?|sounds?)|examples)\b(?!\s+of\b)/gi;
    const value = (token: string) =>
      /^\d+$/.test(token) ? Number(token) : word.indexOf(token.toLowerCase());
    // verification.md is a dated record: its counts describe the release they verified.
    const scanned = [
      ...markdownFiles.filter((path) => path !== 'docs/verification.md'),
      ...sourceFiles,
    ];
    const wrong = scanned.flatMap((path) =>
      [...read(path).matchAll(count)].flatMap((match) => {
        const expected = DEMOS.length - (match[1] ? 1 : 0);
        return value(match[2]) === expected
          ? []
          : [`${path}: "${match[0]}" (there ${expected === 1 ? 'is' : 'are'} ${expected})`];
      }),
    );
    expect(wrong, `DEMOS in src/audio/demos.ts has ${DEMOS.length} examples.`).toEqual([]);
  });

  // In the instruction ablation (December 2026), six of nine agents that added an example left
  // it out of the guide.
  it('names every example in the README and the guide', () => {
    const missing = DEMOS.flatMap((demo) =>
      ['README.md', 'docs/guide.md']
        .filter((path) => !read(path).includes(demo.name))
        .map((path) => `${path}: ${demo.name}`),
    );
    expect(missing, 'Give each example a "try it" line in the README and docs/guide.md.').toEqual(
      [],
    );
  });

  it('has no broken links between files or to headings', () => {
    const slug = (heading: string) =>
      heading
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-');
    const headings = (path: string) =>
      new Set(
        read(path)
          .split('\n')
          .filter((line) => /^#{1,6}\s/.test(line))
          .map((line) => slug(line.replace(/^#+\s*/, ''))),
      );
    const broken = markdownFiles.flatMap((path) =>
      [...read(path).matchAll(/\]\(([^)\s]+)\)|<img\b[^>]*\bsrc="([^"]+)"/g)]
        .map((match) => match[1] ?? match[2])
        .filter((target) => !/^(https?:|mailto:)/.test(target))
        .flatMap((target) => {
          const [file, anchor] = target.split('#');
          const resolved = file ? posix.normalize(posix.join(posix.dirname(path), file)) : path;
          if (!existsSync(join(root, resolved))) return [`${path}: ${target} (no such file)`];
          if (anchor && resolved.endsWith('.md') && !headings(resolved).has(anchor))
            return [`${path}: ${target} (no such heading)`];
          return [];
        }),
    );
    expect(broken).toEqual([]);
  });

  it('points agents only at files that exist', () => {
    const mentioned = [...read('AGENTS.md').matchAll(/[\w./-]+\.(md|ts|tsx|css|json)\b/g)].map(
      (match) => match[0],
    );
    expect(mentioned.filter((path) => !existsSync(join(root, path)))).toEqual([]);
  });
});

/** Declarations (`property: value;`) in a CSS file, with line numbers for failure messages. */
function declarations(path: string) {
  const css = read(path).replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
  return [...css.matchAll(/([\w-]+)\s*:\s*([^;{}]+);/g)].map((match) => ({
    property: match[1],
    value: match[2].trim(),
    where: `${path}:${css.slice(0, match.index).split('\n').length}`,
  }));
}

/** Splits a CSS value on top-level commas (not the ones inside cubic-bezier() and friends). */
function topLevelItems(value: string) {
  const items = [''];
  let depth = 0;
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) items.push('');
    else items[items.length - 1] += char;
  }
  return items.map((item) => item.trim());
}

describe('design system rules that can be measured', () => {
  it('sets no text below the 9px floor', () => {
    // font-size values, including clamp() minimums, and the size in the `font` shorthand
    // (the number after a slash there is the line height). rem is taken at the 16px root.
    const px = (token: string) =>
      token.endsWith('rem') ? parseFloat(token) * 16 : parseFloat(token);
    const small = cssFiles.flatMap((path) =>
      declarations(path)
        .filter(({ property }) => property === 'font-size' || property === 'font')
        .flatMap(({ property, value, where }) =>
          [...value.matchAll(/(\/\s*)?\b([\d.]+(?:px|rem))\b/g)]
            .filter((match) => property === 'font-size' || !match[1])
            .map((match) => px(match[2]))
            .filter((size) => size > 0 && size < 9)
            .map((size) => `${where}: ${property}: ${value} (${size}px)`),
        ),
    );
    expect(small, 'docs/design-system.md: nothing on screen is set below 9px.').toEqual([]);
  });

  it('animates state changes in 150–220 ms', () => {
    // In the shorthand the first time is the duration and the second the delay.
    const ms = (time: string) => parseFloat(time) * (time.endsWith('ms') ? 1 : 1000);
    const times = (item: string) => item.match(/(?<![\w.-])[\d.]+m?s\b/g) ?? [];
    const slow = cssFiles.flatMap((path) =>
      declarations(path).flatMap(({ property, value, where }) => {
        const durations =
          property === 'transition'
            ? topLevelItems(value).map((item) => times(item)[0])
            : property === 'transition-duration'
              ? topLevelItems(value)
              : [];
        return durations
          .filter((time): time is string => Boolean(time))
          .map(ms)
          .filter((duration) => duration !== 0 && (duration < 150 || duration > 220))
          .map((duration) => `${where}: ${property}: ${value} (${duration} ms)`);
      }),
    );
    expect(slow, 'docs/design-system.md: state changes take 150–220 ms.').toEqual([]);
  });

  it('uses no purple accents', () => {
    const named: Record<string, string> = {
      purple: '#800080',
      violet: '#ee82ee',
      magenta: '#ff00ff',
      fuchsia: '#ff00ff',
      orchid: '#da70d6',
      plum: '#dda0dd',
      indigo: '#4b0082',
      mediumpurple: '#9370db',
      blueviolet: '#8a2be2',
      darkviolet: '#9400d3',
      darkorchid: '#9932cc',
      rebeccapurple: '#663399',
      mediumorchid: '#ba55d3',
      darkmagenta: '#8b008b',
    };
    const fromRgb = (r: number, g: number, b: number) => {
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const l = (max + min) / 2;
      const delta = max - min;
      if (delta === 0) return { h: 0, s: 0, l };
      const s = delta / (1 - Math.abs(2 * l - 1));
      const h =
        max === r
          ? ((g - b) / delta + 6) % 6
          : max === g
            ? (b - r) / delta + 2
            : (r - g) / delta + 4;
      return { h: h * 60, s, l };
    };
    const fromHex = (hex: string) => {
      const digits = hex.slice(1);
      const full = digits.length <= 4 ? digits.replace(/\w/g, (c) => c + c) : digits;
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
      return fromRgb(r, g, b);
    };
    const channel = (token: string) =>
      token.endsWith('%') ? parseFloat(token) / 100 : parseFloat(token) / 255;
    const hsl = (color: string) => {
      const lower = color.toLowerCase();
      if (lower.startsWith('#')) return fromHex(lower);
      if (named[lower]) return fromHex(named[lower]);
      const parts = lower.match(/-?[\d.]+(deg|turn|%)?/g) ?? [];
      if (parts.length < 3) return { h: 0, s: 0, l: 0 }; // var() or other non-literal colors
      if (lower.startsWith('rgb'))
        return fromRgb(...(parts.slice(0, 3).map(channel) as [number, number, number]));
      const hue = parseFloat(parts[0]) * (parts[0]?.endsWith('turn') ? 360 : 1);
      return {
        h: ((hue % 360) + 360) % 360,
        s: parseFloat(parts[1]) / 100,
        l: parseFloat(parts[2]) / 100,
      };
    };
    const color = new RegExp(
      `#[0-9a-f]{8}\\b|#[0-9a-f]{6}\\b|#[0-9a-f]{3,4}\\b|\\b(?:rgba?|hsla?)\\([^)]*\\)|\\b(?:${Object.keys(named).join('|')})\\b`,
      'gi',
    );
    const isPurple = (value: string) => {
      const { h, s, l } = hsl(value);
      return h >= 250 && h <= 330 && s >= 0.25 && l >= 0.2;
    };
    const purple = [
      ...cssFiles.flatMap((path) =>
        declarations(path).flatMap(({ property, value, where }) =>
          (value.match(color) ?? [])
            .filter(isPurple)
            .map((found) => `${where}: ${property}: ${found}`),
        ),
      ),
      ...sourceFiles.flatMap((path) =>
        read(path)
          .split('\n')
          .flatMap((line, index) =>
            (line.match(/["'`](#[0-9a-f]{3,8}|(?:rgba?|hsla?)\([^)]*\))["'`]/gi) ?? [])
              .map((quoted) => quoted.slice(1, -1))
              .filter(isPurple)
              .map((found) => `${path}:${index + 1}: ${found}`),
          ),
      ),
    ];
    expect(purple, 'docs/design-system.md: amber and green accents only, no purple.').toEqual([]);
    // Colors this check cannot read would pass it unseen, so they are refused outright.
    const unreadable = /\b(?:hwb|lab|lch|oklab|oklch|color|color-mix)\(/i;
    const unread = [
      ...cssFiles.flatMap((path) =>
        declarations(path)
          .filter(({ value }) => unreadable.test(value))
          .map(({ property, value, where }) => `${where}: ${property}: ${value}`),
      ),
      ...sourceFiles.flatMap((path) =>
        matches(path, /["'`](?:hwb|lab|lch|oklab|oklch|color|color-mix)\(/i),
      ),
    ];
    expect(
      unread,
      'The purple check reads hex, rgb(), hsl() and named colors. Use one of those, or teach ' +
        'the check this syntax.',
    ).toEqual([]);
  });
});
