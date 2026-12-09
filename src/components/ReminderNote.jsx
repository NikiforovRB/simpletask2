import { useRef, useState } from 'react';
import { ColorPalette } from './KanbanPopover';
import { useAutoGrow } from '../hooks/useAutoGrow';
import './ReminderNote.css';

/**
 * The line a comment on a reminder is written on, growing with its text. The
 * dot before it picks its colour from those of the cards; null is grey.
 * Whatever is done with the text is up to the one holding it.
 */
export function ReminderNoteLine({
  value, color, onChange, onColor, onFocus, onBlur, onKeyDown,
  placeholder = 'Комментарий к напоминанию', className = '',
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const colorRef = useRef(null);
  const inputRef = useAutoGrow(value);
  return (
    <div className={`remind-note ${className}`} style={color ? { '--note-color': color } : undefined}>
      <button
        type="button"
        ref={colorRef}
        className="remind-note__color"
        onClick={() => setPaletteOpen((v) => !v)}
        aria-label="Цвет комментария"
        title="Цвет комментария"
      />
      {paletteOpen && (
        <ColorPalette
          anchor={colorRef}
          value={color}
          allowNone
          noneLabel="Обычный серый"
          align="left"
          onPick={(c) => {
            onColor(c);
            setPaletteOpen(false);
          }}
          onClose={() => setPaletteOpen(false)}
        />
      )}
      <textarea
        ref={inputRef}
        className="remind-note__input"
        rows={1}
        maxLength={2000}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
