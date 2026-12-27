#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const IMAGES_DIR = path.join(ROOT, 'seed', 'templates', 'images');
const MANIFEST_PATH = path.join(ROOT, 'seed', 'templates', 'manifest.json');
const IMGFLIP_API = 'https://api.imgflip.com/get_memes';
const MIN_IMAGE_BYTES = 5 * 1024;

function darkTextBox(id, x, y, width, height, placeholder, opts = {}) {
  return {
    id,
    x,
    y,
    width,
    height,
    align: opts.align ?? 'center',
    color: opts.color ?? '#111111',
    strokeColor: opts.strokeColor ?? '#ffffff',
    uppercase: opts.uppercase ?? false,
    placeholder,
  };
}

function classicOverlayBox(id, x, y, width, height, placeholder, opts = {}) {
  return {
    id,
    x,
    y,
    width,
    height,
    align: opts.align ?? 'center',
    color: opts.color ?? '#ffffff',
    strokeColor: opts.strokeColor ?? '#000000',
    uppercase: opts.uppercase ?? true,
    placeholder,
  };
}

function topBottomBoxes(topPlaceholder = 'Top text', bottomPlaceholder = 'Bottom text') {
  return [
    classicOverlayBox('b1', 0.04, 0.02, 0.92, 0.22, topPlaceholder),
    classicOverlayBox('b2', 0.04, 0.76, 0.92, 0.22, bottomPlaceholder),
  ];
}

// Strictly family-friendly (SFW) curated allowlist matched by Imgflip meme name (case-insensitive)
const CURATED_TEMPLATES = [
  {
    match: 'Drake Hotline Bling',
    slug: 'drake-hotline-bling',
    name: 'Drake Hotline Bling',
    tags: ['classic', 'choice', 'reaction'],
    boxes: [
      darkTextBox('b1', 0.51, 0.03, 0.46, 0.44, 'Panel 1 (no)'),
      darkTextBox('b2', 0.51, 0.53, 0.46, 0.44, 'Panel 2 (yes)'),
    ],
  },
  {
    match: 'Two Buttons',
    slug: 'two-buttons',
    name: 'Two Buttons',
    tags: ['choice', 'dilemma', 'comic'],
    boxes: [
      darkTextBox('b1', 0.08, 0.07, 0.34, 0.15, 'Option 1'),
      darkTextBox('b2', 0.39, 0.04, 0.34, 0.15, 'Option 2'),
      classicOverlayBox('b3', 0.06, 0.80, 0.88, 0.13, 'Me sweating'),
    ],
  },
  {
    match: 'Distracted Boyfriend',
    slug: 'distracted-boyfriend',
    name: 'Distracted Boyfriend',
    tags: ['classic', 'choice', 'comparison'],
    boxes: [
      classicOverlayBox('b1', 0.06, 0.54, 0.32, 0.24, 'New shiny thing'),
      classicOverlayBox('b2', 0.44, 0.44, 0.26, 0.22, 'Me'),
      classicOverlayBox('b3', 0.70, 0.52, 0.27, 0.24, 'Responsibilities'),
    ],
  },
  {
    match: 'UNO Draw 25 Cards',
    slug: 'uno-draw-25-cards',
    name: 'UNO Draw 25 Cards',
    tags: ['choice', 'games', 'reaction'],
    boxes: [
      darkTextBox('b1', 0.10, 0.28, 0.35, 0.24, 'Do something simple'),
      classicOverlayBox('b2', 0.54, 0.64, 0.42, 0.20, 'Me'),
    ],
  },
  {
    match: 'Always Has Been',
    slug: 'always-has-been',
    name: 'Always Has Been',
    tags: ['space', 'twist', 'classic'],
    boxes: [
      classicOverlayBox('b1', 0.34, 0.36, 0.28, 0.13, 'Wait, it is all...?'),
      classicOverlayBox('b2', 0.56, 0.04, 0.38, 0.13, 'Always has been'),
    ],
  },
  {
    match: 'Anakin Padme 4 Panel',
    slug: 'anakin-padme-4-panel',
    name: 'Anakin Padme 4 Panel',
    tags: ['comic', 'twist', 'classic'],
    boxes: [
      classicOverlayBox('b1', 0.02, 0.34, 0.46, 0.14, 'Statement'),
      classicOverlayBox('b2', 0.52, 0.34, 0.46, 0.14, 'Right?'),
      classicOverlayBox('b3', 0.52, 0.83, 0.46, 0.14, '...Right?'),
    ],
  },
  {
    match: "Gru's Plan",
    slug: 'grus-plan',
    name: "Gru's Plan",
    tags: ['plan', 'comic', 'twist'],
    boxes: [
      darkTextBox('b1', 0.28, 0.11, 0.21, 0.36, 'Step 1'),
      darkTextBox('b2', 0.78, 0.11, 0.21, 0.36, 'Step 2'),
      darkTextBox('b3', 0.28, 0.60, 0.21, 0.36, 'Plot twist'),
      darkTextBox('b4', 0.78, 0.60, 0.21, 0.36, 'Plot twist'),
    ],
  },
  {
    match: 'Disaster Girl',
    slug: 'disaster-girl',
    name: 'Disaster Girl',
    tags: ['classic', 'chaos', 'reaction'],
    boxes: topBottomBoxes('Me leaving quietly', 'After causing mild chaos'),
  },
  {
    match: 'Left Exit 12 Off Ramp',
    slug: 'left-exit-12-off-ramp',
    name: 'Left Exit 12 Off Ramp',
    tags: ['choice', 'driving', 'classic'],
    boxes: [
      classicOverlayBox('b1', 0.24, 0.12, 0.20, 0.14, 'Sensible option'),
      classicOverlayBox('b2', 0.48, 0.13, 0.24, 0.16, 'Questionable detour'),
      classicOverlayBox('b3', 0.36, 0.72, 0.30, 0.14, 'Me'),
    ],
  },
  {
    match: 'Epic Handshake',
    slug: 'epic-handshake',
    name: 'Epic Handshake',
    tags: ['agreement', 'classic', 'friends'],
    boxes: [
      classicOverlayBox('b1', 0.03, 0.56, 0.28, 0.18, 'Side A'),
      classicOverlayBox('b2', 0.68, 0.52, 0.29, 0.18, 'Side B'),
      classicOverlayBox('b3', 0.31, 0.18, 0.38, 0.18, 'Shared opinion'),
    ],
  },
  {
    match: 'Running Away Balloon',
    slug: 'running-away-balloon',
    name: 'Running Away Balloon',
    tags: ['comic', 'choice', 'distraction'],
    boxes: [
      darkTextBox('b1', 0.61, 0.12, 0.35, 0.20, 'Goal / dream'),
      classicOverlayBox('b2', 0.02, 0.72, 0.26, 0.18, 'Distraction'),
      classicOverlayBox('b3', 0.35, 0.65, 0.22, 0.16, 'Me'),
    ],
  },
  {
    match: 'Waiting Skeleton',
    slug: 'waiting-skeleton',
    name: 'Waiting Skeleton',
    tags: ['classic', 'waiting', 'patience'],
    boxes: topBottomBoxes('Still waiting for', 'That reply from last Tuesday'),
  },
  {
    match: 'X, X Everywhere',
    slug: 'x-x-everywhere',
    name: 'X, X Everywhere',
    tags: ['classic', 'movies', 'reaction'],
    boxes: topBottomBoxes('Things', 'Things everywhere'),
  },
  {
    match: 'Change My Mind',
    slug: 'change-my-mind',
    name: 'Change My Mind',
    tags: ['debate', 'opinion', 'classic'],
    boxes: [
      darkTextBox('b1', 0.42, 0.57, 0.46, 0.26, 'Unpopular harmless opinion'),
    ],
  },
  {
    match: 'Woman Yelling At Cat',
    slug: 'woman-yelling-at-cat',
    name: 'Woman Yelling At Cat',
    tags: ['classic', 'animals', 'reaction'],
    boxes: [
      classicOverlayBox('b1', 0.02, 0.03, 0.46, 0.22, 'Person explaining passionately'),
      classicOverlayBox('b2', 0.52, 0.03, 0.46, 0.22, 'Cat unbothered'),
    ],
  },
  {
    match: 'Trade Offer',
    slug: 'trade-offer',
    name: 'Trade Offer',
    tags: ['deal', 'comparison', 'reaction'],
    boxes: [
      classicOverlayBox('b1', 0.03, 0.21, 0.42, 0.24, 'What I receive'),
      classicOverlayBox('b2', 0.55, 0.21, 0.42, 0.24, 'What you receive'),
    ],
  },
  {
    match: 'One Does Not Simply',
    slug: 'one-does-not-simply',
    name: 'One Does Not Simply',
    tags: ['classic', 'movies', 'advice'],
    boxes: topBottomBoxes('One does not simply', 'Do the thing on the first try'),
  },
  {
    match: 'Mocking Spongebob',
    slug: 'mocking-spongebob',
    name: 'Mocking Spongebob',
    tags: ['classic', 'sarcasm', 'reaction'],
    boxes: topBottomBoxes('Normal sentence', 'sArCaStIc rEpLy'),
  },
  {
    match: 'You Guys are Getting Paid',
    slug: 'you-guys-are-getting-paid',
    name: 'You Guys are Getting Paid',
    tags: ['reaction', 'comparison', 'movies'],
    boxes: [
      classicOverlayBox('b1', 0.03, 0.02, 0.94, 0.20, 'When everyone else gets rewards'),
      classicOverlayBox('b2', 0.03, 0.78, 0.94, 0.20, 'Wait, you guys are getting paid?'),
    ],
  },
  {
    match: 'Is This A Pigeon',
    slug: 'is-this-a-pigeon',
    name: 'Is This A Pigeon',
    tags: ['classic', 'anime', 'confusion'],
    boxes: [
      classicOverlayBox('b1', 0.05, 0.52, 0.34, 0.16, 'Me'),
      classicOverlayBox('b2', 0.68, 0.14, 0.28, 0.18, 'Normal thing'),
      classicOverlayBox('b3', 0.06, 0.80, 0.88, 0.16, 'Is this a totally wrong conclusion?'),
    ],
  },
  {
    match: 'Bike Fall',
    slug: 'bike-fall',
    name: 'Bike Fall',
    tags: ['comic', 'self-own', 'classic'],
    boxes: [
      darkTextBox('b1', 0.56, 0.07, 0.34, 0.16, 'Doing fine'),
      darkTextBox('b2', 0.58, 0.42, 0.32, 0.16, 'Sabotaging myself'),
      darkTextBox('b3', 0.56, 0.74, 0.34, 0.16, 'Blaming something else'),
    ],
  },
  {
    match: 'Ancient Aliens',
    slug: 'ancient-aliens',
    name: 'Ancient Aliens',
    tags: ['classic', 'reaction', 'theory'],
    boxes: topBottomBoxes("I'm not saying it was...", 'One suspiciously simple explanation'),
  },
  {
    match: 'Squidward window',
    slug: 'squidward-window',
    name: 'Squidward Window',
    tags: ['reaction', 'fomo', 'classic'],
    boxes: [
      classicOverlayBox('b1', 0.04, 0.03, 0.92, 0.20, 'Everyone outside having fun'),
      classicOverlayBox('b2', 0.04, 0.76, 0.92, 0.20, 'Me watching from indoors'),
    ],
  },
  {
    match: 'Oprah You Get A',
    slug: 'oprah-you-get-a',
    name: 'Oprah You Get A',
    tags: ['classic', 'celebration', 'reaction'],
    boxes: topBottomBoxes('You get a thing!', 'Everybody gets a thing!'),
  },
  {
    match: 'Tuxedo Winnie The Pooh',
    slug: 'tuxedo-winnie-the-pooh',
    name: 'Tuxedo Winnie The Pooh',
    tags: ['comparison', 'upgrade', 'classic'],
    boxes: [
      darkTextBox('b1', 0.42, 0.04, 0.55, 0.42, 'Regular version'),
      darkTextBox('b2', 0.42, 0.54, 0.55, 0.42, 'Fancy version'),
    ],
  },
  {
    match: "They're The Same Picture",
    slug: 'theyre-the-same-picture',
    name: "They're The Same Picture",
    tags: ['comparison', 'office', 'classic'],
    boxes: [
      darkTextBox('b1', 0.08, 0.09, 0.39, 0.26, 'Picture A'),
      darkTextBox('b2', 0.53, 0.12, 0.42, 0.27, 'Picture B'),
    ],
  },
  {
    match: 'Buff Doge vs. Cheems',
    slug: 'buff-doge-vs-cheems',
    name: 'Buff Doge vs. Cheems',
    tags: ['animals', 'comparison', 'classic'],
    boxes: [
      darkTextBox('b1', 0.04, 0.03, 0.42, 0.10, 'Then'),
      darkTextBox('b2', 0.54, 0.03, 0.42, 0.10, 'Now'),
      darkTextBox('b3', 0.04, 0.74, 0.42, 0.22, 'How it used to be'),
      darkTextBox('b4', 0.54, 0.74, 0.42, 0.22, 'How it is today'),
    ],
  },
  {
    match: 'Expanding Brain',
    slug: 'expanding-brain',
    name: 'Expanding Brain',
    tags: ['levels', 'escalation', 'classic'],
    boxes: [
      darkTextBox('b1', 0.02, 0.02, 0.47, 0.21, 'Level 1: Normal'),
      darkTextBox('b2', 0.02, 0.27, 0.47, 0.21, 'Level 2: Clever'),
      darkTextBox('b3', 0.02, 0.52, 0.47, 0.21, 'Level 3: Bold'),
      darkTextBox('b4', 0.02, 0.77, 0.47, 0.21, 'Level 4: Galaxy brain'),
    ],
  },
  {
    match: 'This Is Fine',
    slug: 'this-is-fine',
    name: 'This Is Fine',
    tags: ['animals', 'chaos', 'classic'],
    boxes: topBottomBoxes('Everything happening at once', 'Me: this is fine'),
  },
  {
    match: "They don't know",
    slug: 'they-dont-know',
    name: "They don't know",
    tags: ['party', 'comic', 'introvert'],
    boxes: [
      darkTextBox('b1', 0.33, 0.03, 0.64, 0.22, "They don't know..."),
    ],
  },
  {
    match: 'Hide the Pain Harold',
    slug: 'hide-the-pain-harold',
    name: 'Hide the Pain Harold',
    tags: ['classic', 'reaction', 'awkward'],
    boxes: topBottomBoxes('Smiling through it', 'Everything is totally under control'),
  },
  {
    match: 'Roll Safe Think About It',
    slug: 'roll-safe-think-about-it',
    name: 'Roll Safe Think About It',
    tags: ['classic', 'logic', 'reaction'],
    boxes: topBottomBoxes("Can't mess up", 'If you never start'),
  },
  {
    match: 'Monkey Puppet',
    slug: 'monkey-puppet',
    name: 'Monkey Puppet',
    tags: ['classic', 'awkward', 'reaction'],
    boxes: topBottomBoxes('When someone asks who did it', 'Slowly looking away'),
  },
  {
    match: 'Clown Applying Makeup',
    slug: 'clown-applying-makeup',
    name: 'Clown Applying Makeup',
    tags: ['levels', 'self-own', 'escalation'],
    boxes: [
      darkTextBox('b1', 0.02, 0.02, 0.48, 0.21, 'Step 1: Optimism'),
      darkTextBox('b2', 0.02, 0.27, 0.48, 0.21, 'Step 2: Excuse'),
      darkTextBox('b3', 0.02, 0.52, 0.48, 0.21, 'Step 3: Denial'),
      darkTextBox('b4', 0.02, 0.77, 0.48, 0.21, 'Step 4: Regret'),
    ],
  },
  {
    match: 'Boardroom Meeting Suggestion',
    slug: 'boardroom-meeting-suggestion',
    name: 'Boardroom Meeting Suggestion',
    tags: ['work', 'comic', 'classic'],
    boxes: [
      darkTextBox('b1', 0.30, 0.02, 0.62, 0.09, 'Boss question'),
      darkTextBox('b2', 0.03, 0.37, 0.23, 0.07, 'Idea 1'),
      darkTextBox('b3', 0.32, 0.38, 0.22, 0.07, 'Idea 2'),
      darkTextBox('b4', 0.59, 0.38, 0.34, 0.08, 'Reasonable idea'),
    ],
  },
  {
    match: 'Panik Kalm Panik',
    slug: 'panik-kalm-panik',
    name: 'Panik Kalm Panik',
    tags: ['reaction', 'escalation', 'classic'],
    boxes: [
      darkTextBox('b1', 0.03, 0.03, 0.45, 0.27, 'Panik'),
      darkTextBox('b2', 0.03, 0.36, 0.45, 0.27, 'Kalm'),
      darkTextBox('b3', 0.03, 0.70, 0.45, 0.27, 'Panik!'),
    ],
  },
  {
    match: 'Surprised Pikachu',
    slug: 'surprised-pikachu',
    name: 'Surprised Pikachu',
    tags: ['classic', 'reaction', 'surprise'],
    boxes: [
      darkTextBox('b1', 0.04, 0.03, 0.92, 0.14, 'Predictable choice'),
      darkTextBox('b2', 0.04, 0.18, 0.92, 0.14, 'Obvious consequence'),
    ],
  },
  {
    match: 'Futurama Fry',
    slug: 'futurama-fry',
    name: 'Futurama Fry',
    tags: ['classic', 'suspicion', 'reaction'],
    boxes: topBottomBoxes('Not sure if...', 'Or just really...'),
  },
  {
    match: 'Bad Luck Brian',
    slug: 'bad-luck-brian',
    name: 'Bad Luck Brian',
    tags: ['classic', 'relatable', 'reaction'],
    boxes: topBottomBoxes('Tries something nice', 'Instant hilarious setback'),
  },
  {
    match: 'spiderman pointing at spiderman',
    slug: 'spiderman-pointing',
    name: 'Spider-Man Pointing',
    tags: ['classic', 'comparison', 'movies'],
    boxes: [
      classicOverlayBox('b1', 0.10, 0.50, 0.30, 0.16, 'Person A'),
      classicOverlayBox('b2', 0.58, 0.50, 0.30, 0.16, 'Also Person A'),
    ],
  },
  {
    match: 'Grandma Finds The Internet',
    slug: 'grandma-finds-the-internet',
    name: 'Grandma Finds The Internet',
    tags: ['classic', 'tech', 'reaction'],
    boxes: topBottomBoxes('Opening a new app', 'Where did all the buttons go?'),
  },
  {
    match: 'Three-headed Dragon',
    slug: 'three-headed-dragon',
    name: 'Three-headed Dragon',
    tags: ['comparison', 'comic', 'friends'],
    boxes: [
      classicOverlayBox('b1', 0.04, 0.72, 0.28, 0.20, 'Serious #1'),
      classicOverlayBox('b2', 0.36, 0.72, 0.28, 0.20, 'Serious #2'),
      classicOverlayBox('b3', 0.68, 0.72, 0.28, 0.20, 'Goofy #3'),
    ],
  },
];

function inferExtension(url, contentType) {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('image/png')) return '.png';
  if (ct.includes('image/webp')) return '.webp';
  if (ct.includes('image/jpeg') || ct.includes('image/jpg')) return '.jpg';

  const ext = path.extname(new URL(url).pathname).toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    return ext === '.jpeg' ? '.jpg' : ext;
  }
  return '.jpg';
}

async function main() {
  await fs.mkdir(IMAGES_DIR, { recursive: true });

  console.log(`Fetching meme list from ${IMGFLIP_API}...`);
  const res = await fetch(IMGFLIP_API);
  if (!res.ok) {
    throw new Error(`Imgflip API returned HTTP ${res.status}`);
  }
  const payload = await res.json();
  if (!payload?.success || !Array.isArray(payload?.data?.memes)) {
    throw new Error('Unexpected Imgflip API response format');
  }

  const byName = new Map(
    payload.data.memes.map((m) => [m.name.trim().toLowerCase(), m])
  );

  const manifest = [];
  const skipped = [];

  for (const spec of CURATED_TEMPLATES) {
    const meme = byName.get(spec.match.trim().toLowerCase());
    if (!meme) {
      skipped.push({ slug: spec.slug, reason: `Not found in Imgflip API: "${spec.match}"` });
      continue;
    }

    try {
      const imgRes = await fetch(meme.url);
      if (!imgRes.ok) {
        skipped.push({ slug: spec.slug, reason: `HTTP ${imgRes.status} for ${meme.url}` });
        continue;
      }

      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.length < MIN_IMAGE_BYTES) {
        skipped.push({ slug: spec.slug, reason: `Image too small (${buf.length} bytes)` });
        continue;
      }

      const ext = inferExtension(meme.url, imgRes.headers.get('content-type'));
      const filename = `${spec.slug}${ext}`;
      const filePath = path.join(IMAGES_DIR, filename);

      // Clean up any stale file with a different extension for the same slug
      for (const oldExt of ['.jpg', '.png', '.webp']) {
        if (oldExt !== ext) {
          await fs.unlink(path.join(IMAGES_DIR, `${spec.slug}${oldExt}`)).catch(() => {});
        }
      }

      await fs.writeFile(filePath, buf);

      manifest.push({
        slug: spec.slug,
        name: spec.name,
        filename,
        width: Number(meme.width),
        height: Number(meme.height),
        tags: spec.tags,
        boxes: spec.boxes,
      });

      console.log(`  OK  ${filename} (${meme.width}x${meme.height}, ${(buf.length / 1024).toFixed(1)} KB)`);
    } catch (err) {
      skipped.push({ slug: spec.slug, reason: err.message });
    }
  }

  await fs.writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  console.log(`\nDone: downloaded ${manifest.length}/${CURATED_TEMPLATES.length} templates.`);
  console.log(`Manifest written to ${MANIFEST_PATH}`);
  if (skipped.length > 0) {
    console.warn(`Skipped ${skipped.length}:`);
    for (const s of skipped) {
      console.warn(`  - ${s.slug}: ${s.reason}`);
    }
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
