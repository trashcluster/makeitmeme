import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from '@napi-rs/canvas';
import { config } from '../config.js';
import type { CaptionBox } from '../types.js';

const MAX_DIMENSION = 1280;
const REGISTERED_FONT_NAME = 'Anton';
const FALLBACK_FONT_STACK = 'Impact, "Arial Black", sans-serif';

let fontInitDone = false;
let activeFontFamily = FALLBACK_FONT_STACK;

function ensureFontRegistered(fontsDir: string = config.fontsDir): string {
  if (fontInitDone) {
    return activeFontFamily;
  }
  fontInitDone = true;

  const antonPath = path.join(fontsDir, 'Anton-Regular.ttf');
  if (fs.existsSync(antonPath)) {
    try {
      const ok = GlobalFonts.registerFromPath(antonPath, REGISTERED_FONT_NAME);
      if (ok) {
        activeFontFamily = `"${REGISTERED_FONT_NAME}", ${FALLBACK_FONT_STACK}`;
      }
    } catch {
      activeFontFamily = FALLBACK_FONT_STACK;
    }
  }
  return activeFontFamily;
}

function parseHexLuminance(hex: string): number {
  const cleaned = (hex || '').trim().replace(/^#/, '');
  let r = 255;
  let g = 255;
  let b = 255;

  if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    r = parseInt(cleaned[0] + cleaned[0], 16);
    g = parseInt(cleaned[1] + cleaned[1], 16);
    b = parseInt(cleaned[2] + cleaned[2], 16);
  } else if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    r = parseInt(cleaned.slice(0, 2), 16);
    g = parseInt(cleaned.slice(2, 4), 16);
    b = parseInt(cleaned.slice(4, 6), 16);
  } else if (cleaned.toLowerCase() === 'black') {
    return 0;
  } else if (cleaned.toLowerCase() === 'white') {
    return 1;
  }

  // Relative perceived luminance (sRGB approximation)
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function breakLongWord(ctx: SKRSContext2D, word: string, maxWidth: number): string[] {
  if (ctx.measureText(word).width <= maxWidth) {
    return [word];
  }
  const chunks: string[] = [];
  let current = '';
  for (const ch of word) {
    const candidate = current + ch;
    if (current.length > 0 && ctx.measureText(candidate).width > maxWidth) {
      chunks.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function wrapText(ctx: SKRSContext2D, text: string, maxWidth: number): { lines: string[]; maxLineWidth: number } {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  let maxLineWidth = 0;

  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentLine = '';

    for (const rawWord of words) {
      const pieces = breakLongWord(ctx, rawWord, maxWidth);
      for (let i = 0; i < pieces.length; i += 1) {
        const word = pieces[i];
        if (!currentLine) {
          currentLine = word;
        } else {
          const candidate = `${currentLine} ${word}`;
          if (ctx.measureText(candidate).width <= maxWidth) {
            currentLine = candidate;
          } else {
            lines.push(currentLine);
            maxLineWidth = Math.max(maxLineWidth, ctx.measureText(currentLine).width);
            currentLine = word;
          }
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
      maxLineWidth = Math.max(maxLineWidth, ctx.measureText(currentLine).width);
    }
  }

  return { lines, maxLineWidth };
}

function fitFont(
  ctx: SKRSContext2D,
  text: string,
  fontFamily: string,
  maxWidth: number,
  maxHeight: number,
): { fontSize: number; lines: string[]; lineHeight: number } {
  const upperBound = Math.max(14, Math.min(Math.floor(maxHeight * 0.48), 72));
  const lowerBound = 14;

  let low = lowerBound;
  let high = upperBound;
  let bestSize = lowerBound;
  let bestLines: string[] = [];

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    ctx.font = `900 ${mid}px ${fontFamily}`;
    const lineHeight = mid * 1.12;
    const { lines, maxLineWidth } = wrapText(ctx, text, maxWidth);
    const totalHeight = lines.length * lineHeight;

    if (totalHeight <= maxHeight && maxLineWidth <= maxWidth + 1) {
      bestSize = mid;
      bestLines = lines;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (bestLines.length === 0) {
    ctx.font = `900 ${lowerBound}px ${fontFamily}`;
    bestLines = wrapText(ctx, text, maxWidth).lines;
  }

  return {
    fontSize: bestSize,
    lines: bestLines,
    lineHeight: bestSize * 1.12,
  };
}

export interface RenderMemeOptions {
  templateImagePath: string;
  boxes: CaptionBox[];
  captions: string[];
  outputPath: string;
  quality?: number;
  fontsDir?: string;
}

export interface RenderMemeResult {
  width: number;
  height: number;
  outputPath: string;
}

export async function renderMemeToJpeg(options: RenderMemeOptions): Promise<RenderMemeResult> {
  const fontFamily = ensureFontRegistered(options.fontsDir);
  const image = await loadImage(options.templateImagePath);

  const naturalWidth = Math.max(1, image.width);
  const naturalHeight = Math.max(1, image.height);
  const scale = Math.min(1, MAX_DIMENSION / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // Fill white background in case template has alpha transparency
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);

  for (let i = 0; i < options.boxes.length; i += 1) {
    const box = options.boxes[i];
    const rawCaption = options.captions[i] ?? '';
    const trimmed = rawCaption.trim();
    if (!trimmed) {
      continue;
    }

    const displayText = box.uppercase ? trimmed.toUpperCase() : trimmed;
    const boxX = box.x * width;
    const boxY = box.y * height;
    const boxW = Math.max(10, box.width * width);
    const boxH = Math.max(10, box.height * height);

    const padX = Math.max(4, boxW * 0.03);
    const padY = Math.max(3, boxH * 0.04);
    const innerW = Math.max(10, boxW - padX * 2);
    const innerH = Math.max(10, boxH - padY * 2);

    const { fontSize, lines, lineHeight } = fitFont(ctx, displayText, fontFamily, innerW, innerH);

    ctx.font = `900 ${fontSize}px ${fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = box.align || 'center';

    const drawX =
      box.align === 'left'
        ? boxX + padX
        : box.align === 'right'
          ? boxX + boxW - padX
          : boxX + boxW / 2;

    const totalTextHeight = lines.length * lineHeight;
    let currentY = boxY + (boxH - totalTextHeight) / 2 + lineHeight / 2;

    const fillColor = (box.color || '#ffffff').trim();
    const strokeColor = (box.strokeColor || '').trim();
    const hasDistinctStroke =
      strokeColor.length > 0 &&
      strokeColor.toLowerCase() !== 'none' &&
      strokeColor.toLowerCase() !== fillColor.toLowerCase();

    const textLuminance = parseHexLuminance(fillColor);

    ctx.fillStyle = fillColor;
    if (hasDistinctStroke) {
      ctx.strokeStyle = strokeColor;
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth =
        textLuminance < 0.4
          ? Math.max(2, fontSize * 0.08)
          : Math.max(3, fontSize * 0.16);
    }

    for (const line of lines) {
      if (line.length > 0) {
        if (hasDistinctStroke) {
          ctx.strokeText(line, drawX, currentY);
        }
        ctx.fillText(line, drawX, currentY);
      }
      currentY += lineHeight;
    }
  }

  const quality = Math.max(10, Math.min(100, options.quality ?? 85));
  const buffer = canvas.toBuffer('image/jpeg', quality);

  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
  fs.writeFileSync(options.outputPath, buffer);

  return {
    width,
    height,
    outputPath: options.outputPath,
  };
}
