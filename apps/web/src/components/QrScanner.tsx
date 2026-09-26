import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import jsQR from "jsqr";
import { Camera, CameraOff, ScanLine, Upload } from "lucide-react";
import { Modal, Button } from "./ui";
import { useToast } from "./Toast";

interface QrScannerProps {
  open: boolean;
  onClose: () => void;
}

/** Extrae el id de equipo de un QR de etiqueta (URL /aviso?id=N, /equipos/N o N suelto). */
export function resolveEquipmentId(text: string): number | null {
  const m = text.match(/(?:aviso|equipos)[^\d]*(\d+)/i);
  if (m) return Number(m[1]);
  if (/^\d+$/.test(text.trim())) return Number(text.trim());
  return null;
}

const DECODE_INTERVAL = 180; // ms entre intentos de decodificación

export default function QrScanner({ open, onClose }: QrScannerProps) {
  const toast = useToast();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef(0);
  const lastDecode = useRef(0);
  const pendingRef = useRef(false);
  const [status, setStatus] = useState<"idle" | "starting" | "scanning" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const handleResult = useCallback(
    (text: string) => {
      const id = resolveEquipmentId(text);
      if (id == null) {
        toast.error("QR no reconocido: escanea la etiqueta QR de un equipo");
        return;
      }
      pendingRef.current = true;
      navigator.vibrate?.(80);
      onClose();
      toast.success(`Equipo #${id} identificado`);
      navigate(`/equipos/${id}`);
    },
    [navigate, onClose, toast]
  );

  const processFrame = useCallback(() => {
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v || !c || v.readyState < 2) {
      rafRef.current = requestAnimationFrame(processFrame);
      return;
    }
    const scale = Math.min(1, 480 / v.videoWidth);
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const now = performance.now();
    if (now - lastDecode.current > DECODE_INTERVAL) {
      lastDecode.current = now;
      if (!pendingRef.current) {
        const qr = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, {
          inversionAttempts: "dontInvert",
        });
        if (qr) handleResult(qr.data);
      }
    }
    rafRef.current = requestAnimationFrame(processFrame);
  }, [handleResult]);

  const startCamera = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new DOMException("Este navegador no permite cámara en esta app (requiere HTTPS/localhost).", "NotSupportedError");
      }
      setStatus("starting");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      const v = videoRef.current;
      if (v) {
        v.srcObject = stream;
        try {
          await v.play();
        } catch {
          /* el play puede fallar si el video aún no está montado; el RAF reintenta */
        }
      }
      setStatus("scanning");
      rafRef.current = requestAnimationFrame(processFrame);
    } catch (e) {
      const err = e as DOMException;
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        setErrorMsg("Permiso de cámara denegado. Habilítalo en el navegador o usa «Subir foto del QR».");
      } else if (err.name === "NotFoundError" || err.name === "OverconstrainedError") {
        setErrorMsg("No se encontró una cámara en este dispositivo. Puedes subir una foto del QR.");
      } else {
        setErrorMsg(e instanceof Error ? e.message : "No se pudo iniciar la cámara");
      }
      setStatus("error");
    }
  }, [processFrame]);

  useEffect(() => {
    if (!open) return;
    return () => {
      cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      pendingRef.current = false;
      setStatus("idle");
    };
  }, [open]);

  const decodeFile = (file: File) => {
    if (!file || pendingRef.current) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        const ctx = c.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const qr = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, {
          inversionAttempts: "attemptBoth",
        });
        if (qr) handleResult(qr.data);
        else toast.error("No se encontró un QR válido en la imagen");
      };
      img.onerror = () => toast.error("No se pudo leer la imagen");
      img.src = String(reader.result);
    };
    reader.onerror = () => toast.error("No se pudo leer el archivo");
    reader.readAsDataURL(file);
  };

  return (
    <Modal open={open} onClose={onClose} title="Escanear QR de equipo" wide>
      <div className="space-y-4">
        <p className="text-sm text-slate-500">
          Enfoca la etiqueta QR del equipo con la cámara para abrir su ficha al instante (o sube una foto del QR).
        </p>
        <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-black dark:border-slate-700">
          {status === "starting" && (
            <div className="flex aspect-[4/3] w-full items-center justify-center gap-2 text-sm text-slate-300">
              <ScanLine className="animate-pulse" size={18} /> Iniciando cámara…
            </div>
          )}
          {status === "scanning" && (
            <>
              <video ref={videoRef} playsInline muted className="aspect-[4/3] w-full bg-black object-cover" />
              <div className="pointer-events-none absolute inset-x-6 top-1/2 h-0.5 -translate-y-1/2 bg-emerald-400/80 shadow-[0_0_12px_2px_rgba(52,211,153,0.6)]" />
              <div className="pointer-events-none absolute inset-6 rounded-lg border-2 border-emerald-400/60" />
            </>
          )}
          {status === "error" && (
            <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 bg-slate-100 px-6 text-center dark:bg-slate-800">
              <CameraOff className="text-slate-400" size={28} />
              <p className="text-sm text-slate-600 dark:text-slate-300">{errorMsg}</p>
            </div>
          )}
          {status === "idle" && (
            <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 bg-slate-100 px-6 text-center dark:bg-slate-800">
              <Camera className="text-slate-400" size={28} />
              <p className="text-sm text-slate-600 dark:text-slate-300">
                La cámara se activa solo cuando le des permiso.
              </p>
            </div>
          )}
        </div>
        <canvas ref={canvasRef} className="hidden" />
        <div className="flex flex-wrap items-center gap-2">
          {status !== "scanning" && (
            <Button onClick={() => void startCamera()}>
              <Camera size={15} /> Usar cámara
            </Button>
          )}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            <Upload size={15} /> Subir foto del QR
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) decodeFile(f);
              }}
            />
          </label>
          <Button variant="secondary" className="ml-auto" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}