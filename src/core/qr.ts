import jsQR from "jsqr";
import QRCode from "qrcode";

/**
 * Decode a QR code from an uploaded image File using an offscreen Canvas + jsQR.
 */
export async function decodeQrFromImageFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("无法创建 2D Canvas 上下文");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);
    const result = jsQR(imageData.data, width, height, { inversionAttempts: "attemptBoth" });
    if (!result?.data) {
      throw new Error("未能在图片中识别到有效二维码，请尝试更清晰或裁剪后的截图");
    }
    return result.data.trim();
  } finally {
    bitmap.close();
  }
}

export interface CameraScannerHandle {
  stop: () => void;
}

/**
 * Start a live webcam QR scanner attached to a <video> element.
 */
export async function startCameraQrScanner(
  video: HTMLVideoElement,
  onDetected: (code: string) => void,
  onError: (message: string) => void,
): Promise<CameraScannerHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("当前浏览器不支持摄像头访问（需 HTTPS 或 localhost 环境）");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "environment" },
    audio: false,
  });

  let active = true;
  let rafId = 0;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  const stop = () => {
    active = false;
    if (rafId) cancelAnimationFrame(rafId);
    for (const track of stream.getTracks()) {
      track.stop();
    }
    video.srcObject = null;
  };

  video.srcObject = stream;
  video.setAttribute("playsinline", "true");
  try {
    await video.play();
  } catch (err) {
    stop();
    onError(err instanceof Error ? err.message : "摄像头启动失败");
    return { stop };
  }

  let lastScanAt = 0;
  const tick = (now: number) => {
    if (!active) return;
    if (now - lastScanAt >= 180 && video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA && ctx) {
      lastScanAt = now;
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (w > 0 && h > 0) {
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(video, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const found = jsQR(imageData.data, w, h, { inversionAttempts: "dontInvert" });
        if (found?.data) {
          stop();
          onDetected(found.data.trim());
          return;
        }
      }
    }
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
  return { stop };
}

/**
 * Render a crisp inline SVG QR code suitable for exporting otpauth:// URIs.
 */
export async function renderQrSvg(uri: string): Promise<string> {
  return QRCode.toString(uri, {
    type: "svg",
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#181816",
      light: "#F6F5F1",
    },
  });
}
