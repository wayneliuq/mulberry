import {
  SCOREBOARD_WIDTH,
  drawScoreboard,
  loadScoreboardFonts,
  scoreboardCanvasHeight,
} from "./drawScoreboard";
import type { Scoreboard } from "./scoreboard";

export async function renderScoreboardPng(
  scoreboard: Scoreboard,
  exportedAt: string,
): Promise<Blob> {
  await loadScoreboardFonts();
  const canvas = document.createElement("canvas");
  canvas.width = SCOREBOARD_WIDTH;
  canvas.height = scoreboardCanvasHeight(scoreboard.rows.length);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("This browser cannot draw images.");
  }
  drawScoreboard(ctx, scoreboard, exportedAt);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not create the image."))),
      "image/png",
    );
  });
}

export type DeliveryResult = "shared" | "downloaded" | "cancelled";

type DeliveryEnv = {
  navigator?: Pick<Navigator, "share" | "canShare">;
  isTouchDevice?: boolean;
  download?: (blob: Blob, fileName: string) => void;
};

/**
 * One destination: the native share sheet on phones and tablets (so the image
 * can go to Photos, Messages, WeChat...), and a PNG download everywhere else
 * or whenever sharing files is unsupported.
 */
export async function deliverImage(
  blob: Blob,
  fileName: string,
  title: string,
  env: DeliveryEnv = {},
): Promise<DeliveryResult> {
  const nav = env.navigator ?? (typeof navigator === "undefined" ? undefined : navigator);
  const isTouchDevice = env.isTouchDevice ?? detectTouchDevice();
  const download = env.download ?? downloadBlob;

  if (isTouchDevice && nav?.share && typeof File !== "undefined") {
    const file = new File([blob], fileName, { type: "image/png" });
    const data: ShareData = { files: [file], title };
    if (nav.canShare?.(data)) {
      try {
        await nav.share(data);
        return "shared";
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return "cancelled";
        }
        // Lost user activation or a share target failure: fall back to a download.
      }
    }
  }

  download(blob, fileName);
  return "downloaded";
}

function detectTouchDevice() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(pointer: coarse)").matches;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
