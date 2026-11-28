'use client';
// app/scan/CameraScanner.tsx
import { useEffect, useRef, useState, useCallback } from 'react';

interface Props {
  onDetect: (code: string) => void;
  paused: boolean;
}

export function CameraScanner({ onDetect, paused }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCamera, setSelectedCamera] = useState<string | undefined>(undefined);
  const animRef = useRef<number>(0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const detectorRef = useRef<any>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);

  const onDetectRef = useRef(onDetect);
  onDetectRef.current = onDetect;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(animRef.current);
    controlsRef.current?.stop();
    controlsRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  }, []);

  const startScanner = useCallback(async (deviceId?: string) => {
    stopCamera();
    setError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera API unavailable. Ensure HTTPS is enabled or use manual verification.');
      return;
    }

    try {
      // 1. Check native BarcodeDetector support for BOTH code_128 and qr_code
      let useNative = false;
      if (typeof BarcodeDetector !== 'undefined') {
        try {
          const formats = await BarcodeDetector.getSupportedFormats();
          if (formats.includes('code_128') && formats.includes('qr_code')) {
            detectorRef.current = new BarcodeDetector({ formats: ['code_128', 'qr_code'] });
            useNative = true;
          }
        } catch {}
      }

      // 2. Open camera stream (rear camera by default)
      const constraints: MediaStreamConstraints = {
        video: deviceId
          ? { deviceId: { exact: deviceId } }
          : { facingMode: 'environment' },
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      // Populate available cameras
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter(d => d.kind === 'videoinput');
      setCameras(videoInputs);

      // 3. Start decoding loop
      if (useNative && detectorRef.current) {
        const tick = async () => {
          if (!streamRef.current) return;
          if (!pausedRef.current && videoRef.current && videoRef.current.readyState >= 2) {
            try {
              const results = await detectorRef.current.detect(videoRef.current);
              if (results.length > 0 && results[0].rawValue) {
                onDetectRef.current(results[0].rawValue);
              }
            } catch {}
          }
          animRef.current = requestAnimationFrame(tick);
        };
        animRef.current = requestAnimationFrame(tick);
      } else if (videoRef.current) {
        // Fallback: @zxing/browser with CODE_128 + QR_CODE + TRY_HARDER
        const [{ BrowserMultiFormatReader }, { DecodeHintType, BarcodeFormat }] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ]);
        if (!streamRef.current || !videoRef.current) return;
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.QR_CODE]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints);
        const controls = await reader.decodeFromStream(streamRef.current, videoRef.current, (result) => {
          if (result && !pausedRef.current) {
            onDetectRef.current(result.getText());
          }
        });
        controlsRef.current = controls;
      }
    } catch (e) {
      const msg = e instanceof DOMException
        ? e.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access in browser settings.'
          : e.name === 'NotFoundError'
            ? 'No camera found on this device. Use manual verification.'
            : 'Camera not available. Ensure HTTPS is enabled and permission is allowed.'
        : 'Camera error. Use manual verification.';
      setError(msg);
    }
  }, [stopCamera]);

  useEffect(() => {
    startScanner();
    return () => stopCamera();
  }, [startScanner, stopCamera]);

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <span className="text-lg">📷</span>
          <span>{error}</span>
        </div>
        <button
          onClick={() => startScanner(selectedCamera)}
          className="py-2.5 px-4 rounded-xl bg-[#243B42] text-white text-xs font-semibold w-fit cursor-pointer hover:bg-[#1a2b30] transition-colors"
        >
          Enable Camera / Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <video
        ref={videoRef}
        className="w-full rounded-xl"
        style={{ maxHeight: 300, background: '#000', objectFit: 'cover' }}
        playsInline
        muted
      />

      {/* Scan frame overlay */}
      <div
        className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden"
        style={{ borderRadius: '12px' }}
      >
        <div
          style={{
            width: '68%',
            height: '45%',
            border: '2px solid rgba(255,255,255,0.85)',
            borderRadius: 10,
            boxShadow: '0 0 0 999px rgba(0,0,0,0.35)',
          }}
        />
      </div>

      {cameras.length > 1 && (
        <select
          className="absolute bottom-2 right-2 text-xs bg-black/65 text-white rounded-lg px-2 py-1 min-h-[36px]"
          value={selectedCamera ?? ''}
          onChange={e => {
            setSelectedCamera(e.target.value);
            startScanner(e.target.value);
          }}
          aria-label="Select camera"
        >
          {cameras.map((c, i) => (
            <option key={c.deviceId} value={c.deviceId}>
              {c.label || `Camera ${i + 1}`}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
