import { useEffect, useRef, useState } from 'react';
import type { CaptionBox } from '../types';

interface MemeCanvasProps {
  imageUrl: string;
  alt: string;
  boxes: CaptionBox[];
  captions: string[];
  editable?: boolean;
  activeBoxIndex?: number | null;
  onSelectBox?: (index: number) => void;
  showPlaceholders?: boolean;
  className?: string;
}

function estimateFontSize(
  text: string,
  boxWidthPx: number,
  boxHeightPx: number
): number {
  const safeW = Math.max(24, boxWidthPx * 0.9);
  const safeH = Math.max(18, boxHeightPx * 0.86);
  const len = Math.max(1, text.trim().length);
  const maxByHeight = safeH * 0.68;
  const maxByWidth = safeW / Math.min(8, Math.max(3, len * 0.42));
  let size = Math.min(maxByHeight, Math.max(12, maxByWidth), safeH * 0.72);
  // Fit line-count heuristically using average Anton character width (~0.52em)
  const charsPerLine = () => Math.max(1, Math.floor(safeW / (size * 0.52)));
  const estimateLines = () => {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return 1;
    const cpl = charsPerLine();
    let lines = 1;
    let cur = 0;
    for (const w of words) {
      if (w.length > cpl) {
        lines += Math.ceil(w.length / cpl) - (cur === 0 ? 1 : 0);
        cur = w.length % cpl;
      } else if (cur === 0) {
        cur = w.length;
      } else if (cur + 1 + w.length <= cpl) {
        cur += 1 + w.length;
      } else {
        lines += 1;
        cur = w.length;
      }
    }
    return lines;
  };

  while (size > 9 && estimateLines() * size * 1.12 > safeH) {
    size -= 1;
  }
  return Math.max(9, Math.round(size));
}

export function MemeCanvas({
  imageUrl,
  alt,
  boxes,
  captions,
  editable = false,
  activeBoxIndex = null,
  onSelectBox,
  showPlaceholders = false,
  className = '',
}: MemeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 360, height: 360 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [imageUrl]);

  return (
    <div ref={containerRef} className={`meme-canvas ${className}`}>
      <img
        src={imageUrl}
        alt={alt}
        className="meme-canvas__img"
        onLoad={() => {
          const el = containerRef.current;
          if (!el) return;
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            setSize({ width: rect.width, height: rect.height });
          }
        }}
      />
      {boxes.map((box, index) => {
        const rawText = captions[index] ?? '';
        const hasText = rawText.trim().length > 0;
        const displayRaw = hasText
          ? rawText
          : showPlaceholders || editable
            ? box.placeholder || `Text ${index + 1}`
            : '';
        const displayText = box.uppercase ? displayRaw.toUpperCase() : displayRaw;

        const boxWidthPx = box.width * size.width;
        const boxHeightPx = box.height * size.height;
        const fontSize = estimateFontSize(displayText || 'A', boxWidthPx, boxHeightPx);
        const strokeWidth = Math.max(1, Math.min(4, fontSize * 0.11));

        const style: React.CSSProperties = {
          left: `${box.x * 100}%`,
          top: `${box.y * 100}%`,
          width: `${box.width * 100}%`,
          height: `${box.height * 100}%`,
          justifyContent:
            box.align === 'left' ? 'flex-start' : box.align === 'right' ? 'flex-end' : 'center',
        };

        const textStyle: React.CSSProperties = {
          color: box.color || '#ffffff',
          textAlign: box.align,
          fontSize: `${fontSize}px`,
          WebkitTextStroke:
            box.strokeColor && box.strokeColor !== 'transparent'
              ? `${strokeWidth}px ${box.strokeColor}`
              : undefined,
        };

        const classes = [
          'meme-canvas__box',
          editable ? 'meme-canvas__box--editable' : '',
          editable && activeBoxIndex === index ? 'meme-canvas__box--active' : '',
          hasText ? 'meme-canvas__box--filled' : '',
        ]
          .filter(Boolean)
          .join(' ');

        if (editable) {
          return (
            <button
              key={box.id || index}
              type="button"
              className={classes}
              style={style}
              onClick={() => onSelectBox?.(index)}
              aria-label={`Edit caption box ${index + 1}${box.placeholder ? `: ${box.placeholder}` : ''}`}
            >
              <span
                className={`meme-canvas__text ${hasText ? '' : 'meme-canvas__text--placeholder'}`}
                style={textStyle}
              >
                {displayText}
              </span>
            </button>
          );
        }

        return (
          <div key={box.id || index} className={classes} style={style}>
            {displayText ? (
              <span className="meme-canvas__text" style={textStyle}>
                {displayText}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
