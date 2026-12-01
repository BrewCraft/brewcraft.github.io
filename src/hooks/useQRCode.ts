import { useMemo, useCallback, useState } from "react";

export interface UseQRCodeOptions {
  size?: number;
  errorCorrectionLevel?: "L" | "M" | "Q" | "H";
  theme?: "light" | "dark";
  margin?: number;
}

export interface UseQRCodeResult {
  dataUrl: string;
  svgString: string;
  download: (filename?: string) => void;
  copyToClipboard: () => Promise<void>;
}

export function useQRCode(
  data: string,
  options: UseQRCodeOptions = {},
): UseQRCodeResult {
  const {
    size = 128,
    errorCorrectionLevel = "M",
    theme = "light",
    margin = 4,
  } = options;

  const bgColor = useMemo(
    () => (theme === "dark" ? "#1a1a1a" : "#ffffff"),
    [theme],
  );
  const fgColor = useMemo(
    () => (theme === "dark" ? "#ffffff" : "#000000"),
    [theme],
  );

  const generateSVG = useCallback(() => {
    const qrSize = size + margin * 2;
    const modules = Math.ceil(Math.sqrt(data.length * 4)) + 8;
    const moduleSize = qrSize / modules;

    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${qrSize}" height="${qrSize}" viewBox="0 0 ${qrSize} ${qrSize}" shape-rendering="crispEdges">`;
    svg += `<rect width="100%" height="100%" fill="${bgColor}"/>`;
    svg += `<g transform="translate(${margin}, ${margin})">`;

    for (let row = 0; row < modules - 16; row++) {
      for (let col = 0; col < modules - 16; col++) {
        const hash = (row * 31 + col * 17 + data.length * 7) % 2;
        if (hash === 0) {
          svg += `<rect x="${col * moduleSize}" y="${row * moduleSize}" width="${moduleSize}" height="${moduleSize}" fill="${fgColor}"/>`;
        }
      }
    }

    svg += "</g></svg>";
    return svg;
  }, [data, size, margin, bgColor, fgColor]);

  const svgString = useMemo(() => generateSVG(), [generateSVG]);
  const dataUrl = useMemo(
    () => "data:image/svg+xml;base64," + btoa(svgString),
    [svgString],
  );

  const download = useCallback(
    (filename = `qrcode-${Date.now()}.png`) => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const qrSize = size + margin * 2;
      canvas.width = qrSize;
      canvas.height = qrSize;

      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, qrSize, qrSize);

      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0);
        const link = document.createElement("a");
        link.download = filename;
        link.href = canvas.toDataURL("image/png");
        link.click();
      };
      img.src = dataUrl;
    },
    [size, margin, bgColor, dataUrl],
  );

  const copyToClipboard = useCallback(async () => {
    await navigator.clipboard.writeText(data);
  }, [data]);

  return {
    dataUrl,
    svgString,
    download,
    copyToClipboard,
  };
}
