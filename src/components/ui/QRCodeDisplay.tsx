import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "./button";
import { Tooltip, TooltipTrigger, TooltipContent } from "./tooltip";
import { Download, Copy, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface QRCodeDisplayProps {
  data: string;
  size?: number;
  label?: string;
  errorCorrectionLevel?: "L" | "M" | "Q" | "H";
  theme?: "light" | "dark";
  className?: string;
}

export const QRCodeDisplay = React.forwardRef<HTMLDivElement, QRCodeDisplayProps>(
  (
    {
      data,
      size = 128,
      label,
      errorCorrectionLevel = "M",
      theme = "light",
      className,
    },
    ref,
  ) => {
    const [copied, setCopied] = React.useState(false);
    const [downloaded, setDownloaded] = React.useState(false);

    const handleCopy = async () => {
      await navigator.clipboard.writeText(data);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    };

    const handleDownload = () => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      canvas.width = size;
      canvas.height = size;

      const bgColor = theme === "dark" ? "#1a1a1a" : "#ffffff";
      const fgColor = theme === "dark" ? "#ffffff" : "#000000";

      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, size, size);

      const qrCanvas = document.createElement("canvas");
      const qrCtx = qrCanvas.getContext("2d");
      if (!qrCtx) return;

      qrCanvas.width = size;
      qrCanvas.height = size;

      const qrSvg = document.querySelector(`[data-qr-${data.slice(0, 10)}] svg`);
      if (qrSvg) {
        const svgData = new XMLSerializer().serializeToString(qrSvg);
        const img = new Image();
        img.onload = () => {
          qrCtx.drawImage(img, 0, 0, size, size);
          ctx.drawImage(qrCanvas, 0, 0);
          const link = document.createElement("a");
          link.download = `qrcode-${Date.now()}.png`;
          link.href = canvas.toDataURL("image/png");
          link.click();
          setDownloaded(true);
          setTimeout(() => setDownloaded(false), 2000);
        };
        img.src = "data:image/svg+xml;base64," + btoa(svgData);
      }
    };

    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            ref={ref}
            className={cn(
              "inline-flex flex-col items-center gap-2",
              className,
            )}
            data-qr={data.slice(0, 10)}
          >
            <div
              className={cn(
                "rounded-lg p-4",
                theme === "dark" ? "bg-neutral-900" : "bg-white",
              )}
              style={{ width: size, height: size }}
            >
              <QRCodeSVG
                value={data}
                size={size}
                level={errorCorrectionLevel}
                bgColor={theme === "dark" ? "#1a1a1a" : "#ffffff"}
                fgColor={theme === "dark" ? "#ffffff" : "#000000"}
                includeMargin={true}
              />
            </div>

            {label && (
              <span className="text-sm text-muted-foreground text-center max-w-xs">
                {label}
              </span>
            )}

            <div className="flex items-center gap-2 mt-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleCopy}
                    className="h-8 w-8"
                    aria-label="Copy QR code data"
                  >
                    {copied ? (
                      <Check className="h-4 w-4 text-green-500" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {copied ? "Copied!" : "Copy to clipboard"}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleDownload}
                    className="h-8 w-8"
                    aria-label="Download QR code image"
                  >
                    {downloaded ? (
                      <Check className="h-4 w-4 text-green-500" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {downloaded ? "Downloaded!" : "Download image"}
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="center">
          <div className="max-w-xs text-xs break-all">{data}</div>
        </TooltipContent>
      </Tooltip>
    );
  },
);
QRCodeDisplay.displayName = "QRCodeDisplay";
