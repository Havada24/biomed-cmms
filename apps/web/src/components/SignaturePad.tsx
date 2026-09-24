import { useRef } from "react";

export interface SignatureResult {
  /** PNG dataURL de la firma, o null si está vacía. */
  dataUrl: string | null;
  /** Número de trazos dibujados (para exigir firma mínima). */
  strokes: number;
}

/**
 * Pad de firma digital con canvas nativo (sin dependencias).
 * Emite { dataUrl, strokes } en cada trazo. Un trazo = cada pen-down.
 */
export default function SignaturePad({
  onChange,
  height = 110,
}: {
  onChange: (result: SignatureResult) => void;
  height?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const strokesRef = useRef(0);

  const setup = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#334155";
  };

  const pos = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const drawTo = (p: { x: number; y: number }) => {
    const c = canvasRef.current!;
    const ctx = c.getContext("2d")!;
    ctx.beginPath();
    if (last.current) {
      ctx.moveTo(last.current.x, last.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    } else {
      ctx.arc(p.x, p.y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    last.current = p;
  };

  const emit = () => {
    onChange({ dataUrl: canvasRef.current!.toDataURL("image/png"), strokes: strokesRef.current });
  };

  const clear = () => {
    const c = canvasRef.current!;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    last.current = null;
    strokesRef.current = 0;
    onChange({ dataUrl: null, strokes: 0 });
  };

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={560}
        height={height}
        className="w-full touch-none rounded-lg border border-slate-300 bg-white"
        style={{ minHeight: height }}
        onPointerEnter={() => setup()}
        onPointerDown={(e) => {
          drawing.current = true;
          last.current = null;
          strokesRef.current += 1;
          drawTo(pos(e));
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drawing.current) drawTo(pos(e));
        }}
        onPointerUp={() => {
          if (drawing.current) {
            drawing.current = false;
            emit();
          }
        }}
        onPointerLeave={() => {
          if (drawing.current) {
            drawing.current = false;
            emit();
          }
        }}
      />
      <div className="mt-1 flex items-center justify-between text-xs">
        <span className="text-slate-400">Firme aquí con el ratón o el dedo (mínimo 2 trazos)</span>
        <button type="button" onClick={clear} className="text-slate-500 hover:text-slate-700">
          Borrar
        </button>
      </div>
    </div>
  );
}