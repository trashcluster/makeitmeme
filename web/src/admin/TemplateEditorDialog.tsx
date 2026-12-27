import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { CaptionBox, MemeTemplate, TextAlign } from '../types';

interface TemplateEditorDialogProps {
  open: boolean;
  template: MemeTemplate | null;
  onClose: () => void;
  onSaved: (saved: MemeTemplate) => void;
}

function makeDefaultBox(index: number): CaptionBox {
  const presets: Array<Partial<CaptionBox>> = [
    { x: 0.08, y: 0.05, width: 0.84, height: 0.18, placeholder: 'Top text' },
    { x: 0.08, y: 0.77, width: 0.84, height: 0.18, placeholder: 'Bottom text' },
    { x: 0.1, y: 0.41, width: 0.8, height: 0.18, placeholder: 'Middle text' },
  ];
  const p = presets[index] ?? { x: 0.15, y: 0.35, width: 0.7, height: 0.2, placeholder: `Box ${index + 1}` };
  return {
    id: `box-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    x: p.x ?? 0.1,
    y: p.y ?? 0.1,
    width: p.width ?? 0.8,
    height: p.height ?? 0.18,
    align: 'center',
    color: '#ffffff',
    strokeColor: '#000000',
    uppercase: true,
    placeholder: p.placeholder ?? `Box ${index + 1}`,
  };
}

interface DragState {
  mode: 'move' | 'resize';
  index: number;
  startX: number;
  startY: number;
  origBox: CaptionBox;
  stageWidth: number;
  stageHeight: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function TemplateEditorDialog({
  open,
  template,
  onClose,
  onSaved,
}: TemplateEditorDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const [name, setName] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [boxes, setBoxes] = useState<CaptionBox[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [showSample, setShowSample] = useState(true);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) {
      setError(null);
      setImageFile(null);
      if (template) {
        setName(template.name);
        setTagsText(template.tags.join(', '));
        setEnabled(template.enabled);
        setBoxes(template.boxes.map((b) => ({ ...b })));
        setPreviewUrl(`/api/assets/templates/${template.filename}`);
      } else {
        setName('');
        setTagsText('');
        setEnabled(true);
        setBoxes([makeDefaultBox(0), makeDefaultBox(1)]);
        setPreviewUrl(null);
      }
      setSelectedIndex(0);
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open, template]);

  useEffect(() => {
    if (!imageFile) return;
    const url = URL.createObjectURL(imageFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const updateBox = (index: number, patch: Partial<CaptionBox>) => {
    setBoxes((prev) => prev.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  };

  const handlePointerDown = (
    e: ReactPointerEvent,
    index: number,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    setSelectedIndex(index);
    dragRef.current = {
      mode,
      index,
      startX: e.clientX,
      startY: e.clientY,
      origBox: { ...boxes[index] },
      stageWidth: rect.width,
      stageHeight: rect.height,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / drag.stageWidth;
    const dy = (e.clientY - drag.startY) / drag.stageHeight;

    if (drag.mode === 'move') {
      const x = clamp(drag.origBox.x + dx, 0, Math.max(0, 1 - drag.origBox.width));
      const y = clamp(drag.origBox.y + dy, 0, Math.max(0, 1 - drag.origBox.height));
      updateBox(drag.index, {
        x: Math.round(x * 1000) / 1000,
        y: Math.round(y * 1000) / 1000,
      });
    } else {
      const width = clamp(drag.origBox.width + dx, 0.08, 1 - drag.origBox.x);
      const height = clamp(drag.origBox.height + dy, 0.08, 1 - drag.origBox.y);
      updateBox(drag.index, {
        width: Math.round(width * 1000) / 1000,
        height: Math.round(height * 1000) / 1000,
      });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const addBox = () => {
    setBoxes((prev) => {
      const next = [...prev, makeDefaultBox(prev.length)];
      setSelectedIndex(next.length - 1);
      return next;
    });
  };

  const removeBox = (index: number) => {
    if (boxes.length <= 1) return;
    setBoxes((prev) => prev.filter((_, i) => i !== index));
    setSelectedIndex((cur) => Math.max(0, Math.min(cur, boxes.length - 2)));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Template name is required.');
      return;
    }
    if (!template && !imageFile) {
      setError('Choose an image file to upload.');
      return;
    }
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      let res: Response;
      if (template) {
        res = await fetch(`/api/admin/templates/${template.id}`, {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name.trim(),
            enabled,
            tags,
            boxes,
          }),
        });
      } else {
        const fd = new FormData();
        fd.append('image', imageFile!);
        fd.append('name', name.trim());
        fd.append('tags', JSON.stringify(tags));
        fd.append('boxes', JSON.stringify(boxes));
        res = await fetch('/api/admin/templates', {
          method: 'POST',
          credentials: 'include',
          body: fd,
        });
      }

      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error || `Failed to save template (${res.status}).`);
        return;
      }

      const saved = (await res.json()) as MemeTemplate;
      onSaved(saved);
    } catch {
      setError('Network error while saving template.');
    } finally {
      setSaving(false);
    }
  };

  const activeBox = boxes[selectedIndex] ?? null;

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      aria-labelledby="template-editor-title"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
    >
      <div className="dialog-header">
        <h1 id="template-editor-title">
          {template ? `Edit Template: ${template.name}` : 'Upload Meme Template'}
        </h1>
        <form method="dialog">
          <button className="btn btn-sm btn-ghost">Close</button>
        </form>
      </div>

      <form onSubmit={handleSubmit} className="dialog-body stack">
        {error && (
          <div className="alert alert-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div className="editor-layout">
          <div className="stack-sm">
            <div className="row-between">
              <span className="field-label">Visual Caption Box Editor</span>
              <div className="row-wrap">
                <label className="row" style={{ gap: 6, fontSize: '0.82rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showSample}
                    onChange={(e) => setShowSample(e.target.checked)}
                  />
                  Sample text
                </label>
                <button type="button" className="btn btn-sm btn-ghost" onClick={addBox}>
                  + Add Box
                </button>
              </div>
            </div>

            {previewUrl ? (
              <div
                ref={stageRef}
                className="box-editor-stage"
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              >
                <img src={previewUrl} alt="Meme template preview" />
                {boxes.map((box, index) => {
                  const selected = index === selectedIndex;
                  const sampleText = box.placeholder || `Box ${index + 1}`;
                  const label = box.uppercase ? sampleText.toUpperCase() : sampleText;
                  return (
                    <div
                      key={box.id || index}
                      className={`editor-box ${selected ? 'editor-box--selected' : ''}`}
                      style={{
                        left: `${box.x * 100}%`,
                        top: `${box.y * 100}%`,
                        width: `${box.width * 100}%`,
                        height: `${box.height * 100}%`,
                        justifyContent:
                          box.align === 'left'
                            ? 'flex-start'
                            : box.align === 'right'
                              ? 'flex-end'
                              : 'center',
                      }}
                      onPointerDown={(e) => handlePointerDown(e, index, 'move')}
                    >
                      <span className="editor-box__tag">Box {index + 1}</span>
                      {showSample && (
                        <span
                          className="editor-box__preview"
                          style={{
                            color: box.color || '#ffffff',
                            textAlign: box.align,
                            fontSize: 'clamp(10px, 2.2vw, 20px)',
                            WebkitTextStroke:
                              box.strokeColor && box.strokeColor !== 'transparent'
                                ? `1.5px ${box.strokeColor}`
                                : undefined,
                          }}
                        >
                          {label}
                        </span>
                      )}
                      <div
                        className="editor-box__handle"
                        title="Drag to resize"
                        onPointerDown={(e) => handlePointerDown(e, index, 'resize')}
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className="card"
                style={{
                  textAlign: 'center',
                  padding: '44px 20px',
                  borderStyle: 'dashed',
                }}
              >
                <p className="muted" style={{ margin: '0 0 12px' }}>
                  Select a meme image (PNG, JPG, WebP) to start placing caption boxes.
                </p>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
                />
              </div>
            )}

            <p className="muted" style={{ margin: 0, fontSize: '0.78rem' }}>
              Drag any box to move it. Drag its golden bottom-right handle to resize.
            </p>
          </div>

          <div className="stack">
            <div className="field">
              <label htmlFor="tpl-name">Template Name</label>
              <input
                id="tpl-name"
                className="input"
                autoFocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Distracted Boyfriend"
              />
            </div>

            {!template && (
              <div className="field">
                <label htmlFor="tpl-image">Image File</label>
                <input
                  id="tpl-image"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="input"
                  onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="tpl-tags">Tags (comma separated)</label>
              <input
                id="tpl-tags"
                className="input"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="classic, reaction, two-panel"
              />
            </div>

            {template && (
              <label className="switch-row">
                <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>Enabled in games</span>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
              </label>
            )}

            <div className="stack-sm">
              <span className="field-label">Boxes ({boxes.length})</span>
              <div className="row-wrap">
                {boxes.map((b, i) => (
                  <button
                    key={b.id || i}
                    type="button"
                    className={`btn btn-sm ${i === selectedIndex ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setSelectedIndex(i)}
                  >
                    Box {i + 1}
                  </button>
                ))}
              </div>
            </div>

            {activeBox && (
              <div className="card stack-sm" style={{ background: 'var(--surface-muted)' }}>
                <div className="row-between">
                  <strong style={{ fontSize: '0.9rem' }}>Box {selectedIndex + 1} Settings</strong>
                  {boxes.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-outline"
                      onClick={() => removeBox(selectedIndex)}
                    >
                      Delete Box
                    </button>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="box-placeholder">Placeholder</label>
                  <input
                    id="box-placeholder"
                    className="input"
                    value={activeBox.placeholder}
                    onChange={(e) => updateBox(selectedIndex, { placeholder: e.target.value })}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                  <div className="field">
                    <label htmlFor="box-align">Align</label>
                    <select
                      id="box-align"
                      className="select"
                      value={activeBox.align}
                      onChange={(e) =>
                        updateBox(selectedIndex, { align: e.target.value as TextAlign })
                      }
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="box-color">Text</label>
                    <input
                      id="box-color"
                      type="color"
                      className="input"
                      style={{ padding: 4, height: 39 }}
                      value={activeBox.color || '#ffffff'}
                      onChange={(e) => updateBox(selectedIndex, { color: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="box-stroke">Stroke</label>
                    <input
                      id="box-stroke"
                      type="color"
                      className="input"
                      style={{ padding: 4, height: 39 }}
                      value={activeBox.strokeColor || '#000000'}
                      onChange={(e) => updateBox(selectedIndex, { strokeColor: e.target.value })}
                    />
                  </div>
                </div>

                <label className="switch-row">
                  <span style={{ fontWeight: 700, fontSize: '0.86rem' }}>UPPERCASE</span>
                  <input
                    type="checkbox"
                    checked={activeBox.uppercase}
                    onChange={(e) => updateBox(selectedIndex, { uppercase: e.target.checked })}
                  />
                </label>

                <div className="muted mono" style={{ fontSize: '0.72rem' }}>
                  x:{activeBox.x.toFixed(2)} y:{activeBox.y.toFixed(2)} w:{activeBox.width.toFixed(2)} h:{activeBox.height.toFixed(2)}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="dialog-footer" style={{ padding: '14px 0 0', marginTop: 6 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : template ? 'Save Changes' : 'Upload Template'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
