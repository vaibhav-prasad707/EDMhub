import { type KeyboardEvent, type PointerEvent, useRef } from 'react';

type KnobProps = {
  label: string;
  value: number; // -1..1, 0 is the detent
  onChange: (value: number) => void;
  testId: string;
  accent?: string;
};

const clamp = (v: number) => Math.min(Math.max(v, -1), 1);

/** Rotary control: drag up/down, arrow keys to nudge, double-click or Home to centre. */
export function Knob({ label, value, onChange, testId, accent = '#c7ff23' }: KnobProps) {
  const drag = useRef<{ y: number; start: number } | null>(null);
  const angle = value * 135;
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, start: value };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    onChange(clamp(drag.current.start + (drag.current.y - e.clientY) / 80));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.2 : 0.05;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(clamp(value + step));
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(clamp(value - step));
    else if (e.key === 'Home') onChange(0);
    else return;
    e.preventDefault();
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={-1}
        aria-valuemax={1}
        aria-valuenow={Number(value.toFixed(2))}
        className="relative h-11 w-11 cursor-ns-resize touch-none select-none rounded-full border-2 border-foreground bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onDoubleClick={() => onChange(0)}
        onKeyDown={onKeyDown}
        data-testid={testId}
      >
        <span className="absolute left-1/2 top-1/2 h-[42%] w-[3px] origin-bottom -translate-x-1/2 -translate-y-full bg-foreground" style={{ transform: `translate(-50%, -100%) rotate(${angle}deg)` }} />
        <span className="absolute inset-[5px] rounded-full border-2" style={{ borderColor: value === 0 ? 'transparent' : accent }} />
      </div>
      <span className="zine-label">{label}</span>
    </div>
  );
}
