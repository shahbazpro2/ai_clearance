"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  Maximize2,
  ExternalLink,
  Download,
  AlertCircle,
  FileText,
  RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface PdfPreviewProps {
  file?: File | null;
  url?: string | null;
  jobId?: string | null;
  refreshKey?: number;
  title?: string;
  className?: string;
  height?: number | string;
  onExpand?: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  showToolbar?: boolean;
}

// Helper to resolve relative API URLs
export const resolvePdfUrl = (url?: string | null): string | null => {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }
  const apiBase = process.env.NEXT_PUBLIC_API_URL || "";
  return `${apiBase}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
};

export function PdfPreview({
  file,
  url,
  jobId,
  refreshKey = 0,
  title = "Artwork PDF",
  className,
  height = 450,
  onExpand,
  onRefresh,
  isRefreshing = false,
  showToolbar = true,
}: PdfPreviewProps) {
  const [iframeSrc, setIframeSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let isCancelled = false;

    // Revoke previous blob if any
    if (activeBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(activeBlobUrlRef.current);
      } catch {}
      activeBlobUrlRef.current = null;
    }

    if (!file && !jobId && !url) {
      setIframeSrc(null);
      setLoading(false);
      setError("No PDF document available.");
      return;
    }

    setLoading(true);
    setError(null);

    // Case 1: Local file provided (Step 1 Upload)
    if (file) {
      try {
        const localBlob = URL.createObjectURL(file);
        activeBlobUrlRef.current = localBlob;
        if (!isCancelled) {
          setIframeSrc(localBlob);
          setLoading(false);
        }
      } catch (err) {
        if (!isCancelled) {
          setError("Failed to generate preview for the selected file.");
          setLoading(false);
        }
      }
      return () => {
        isCancelled = true;
      };
    }

    const cacheBust = refreshKey ? `&_t=${refreshKey}` : "";

    // Case 2: Preflight Job ID provided — resolve and stream PDF server-side in one request
    if (jobId) {
      const proxyUrl = `/api/pdf-preview?job_id=${encodeURIComponent(jobId)}&filename=${encodeURIComponent(title)}${cacheBust}`;
      setIframeSrc(proxyUrl);

      const safetyTimer = setTimeout(() => {
        if (!isCancelled) setLoading(false);
      }, 20000);

      return () => {
        isCancelled = true;
        clearTimeout(safetyTimer);
      };
    }

    // Case 3: Remote/Relative URL provided
    const resolved = resolvePdfUrl(url);
    if (!resolved) {
      setLoading(false);
      setError("Invalid PDF URL.");
      return;
    }

    // If already blob: or data:
    if (resolved.startsWith("blob:") || resolved.startsWith("data:")) {
      setIframeSrc(resolved);
      setLoading(false);
      return;
    }

    // Route remote http/https PDFs through the Next.js server-side proxy
    // to avoid CORS restrictions and force Content-Disposition: inline
    const proxyUrl = `/api/pdf-preview?url=${encodeURIComponent(resolved)}&filename=${encodeURIComponent(title)}${cacheBust}`;
    setIframeSrc(proxyUrl);

    // Safety timeout in case the browser PDF viewer suppresses iframe onLoad
    const safetyTimer = setTimeout(() => {
      if (!isCancelled) {
        setLoading(false);
      }
    }, 20000);

    return () => {
      isCancelled = true;
      clearTimeout(safetyTimer);
    };
  }, [file, url, jobId, refreshKey, title]);

  // Clean up blob URL on component unmount
  useEffect(() => {
    return () => {
      if (activeBlobUrlRef.current) {
        try {
          URL.revokeObjectURL(activeBlobUrlRef.current);
        } catch {}
      }
    };
  }, []);

  const handleOpenNewTab = () => {
    const targetUrl = iframeSrc || resolvePdfUrl(url);
    if (targetUrl) {
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleDownload = () => {
    if (file) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = file.name || `${title}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } else if (jobId) {
      const a = document.createElement("a");
      a.href = `/api/pdf-preview?job_id=${encodeURIComponent(jobId)}&filename=${encodeURIComponent(title)}&download=1`;
      a.download = `${title.replace(/\s+/g, "_")}.pdf`;
      a.target = "_blank";
      a.click();
    } else {
      const resolved = resolvePdfUrl(url);
      const targetUrl =
        resolved && (resolved.startsWith("http://") || resolved.startsWith("https://"))
          ? `/api/pdf-preview?url=${encodeURIComponent(resolved)}&filename=${encodeURIComponent(title)}&download=1`
          : iframeSrc || resolved;
      if (targetUrl) {
        const a = document.createElement("a");
        a.href = targetUrl;
        a.download = `${title.replace(/\s+/g, "_")}.pdf`;
        a.target = "_blank";
        a.click();
      }
    }
  };

  return (
    <div
      className={cn(
        "rounded-xl border border-gray-200 overflow-hidden bg-white shadow-xs flex flex-col",
        className
      )}
    >
      {/* Viewer Toolbar */}
      {showToolbar && (
        <div className="px-3 py-2 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-xs text-gray-600 font-medium">
            <FileText className="w-3.5 h-3.5 text-primary" />
            <span className="truncate max-w-[260px]">{file?.name || title}</span>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-1.5 ml-auto">
            {onExpand && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onExpand}
                className="h-7 px-2.5 text-xs text-gray-700 hover:text-primary"
                title="Expand in enlarged modal"
              >
                <Maximize2 className="w-3 h-3 mr-1" />
                Expand
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenNewTab}
              className="h-7 px-2.5 text-xs text-gray-700 hover:text-primary"
              title="Open PDF in a new browser tab"
            >
              <ExternalLink className="w-3 h-3 mr-1" />
              Open Tab
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownload}
              className="h-7 px-2.5 text-xs text-gray-700 hover:text-primary"
              title="Download PDF file"
            >
              <Download className="w-3 h-3 mr-1" />
              Download
            </Button>

            {onRefresh && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="h-7 px-2 text-xs text-gray-500 hover:text-gray-900"
                title="Refresh PDF URL"
              >
                <RefreshCw className={cn("w-3 h-3", isRefreshing && "animate-spin")} />
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Main Preview Container */}
      <div
        className="flex-1 overflow-hidden bg-neutral-100 flex items-center justify-center relative"
        style={{ minHeight: typeof height === "number" ? `${height}px` : height }}
      >
        {loading && (
          <div className="absolute inset-0 z-10 bg-neutral-100/95 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2.5 text-gray-500">
            <LoadingSpinner size="lg" />
            <div className="text-center space-y-0.5">
              <p className="text-xs font-semibold text-gray-700">Loading PDF preview...</p>
              <p className="text-[11px] text-gray-400">Rendering document, please wait</p>
            </div>
          </div>
        )}

        {error && !loading && (
          <div className="flex flex-col items-center justify-center gap-3 text-center py-12 px-4 max-w-sm">
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center border border-red-200">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-semibold text-gray-900">PDF Preview Unavailable</p>
              <p className="text-xs text-gray-500 mt-1">{error}</p>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleOpenNewTab}
                className="text-xs"
              >
                <ExternalLink className="w-3 h-3 mr-1" />
                Try Opening in New Tab
              </Button>
            </div>
          </div>
        )}

        {/* Embedded PDF iframe (kept mounted so onLoad fires) */}
        {iframeSrc && !error && (
          <iframe
            key={iframeSrc}
            src={`${iframeSrc}#toolbar=1&navpanes=0&scrollbar=1`}
            title={title}
            onLoad={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setError("Failed to load PDF preview.");
            }}
            className={cn(
              "w-full h-full border-none bg-white transition-opacity duration-200",
              loading ? "opacity-0" : "opacity-100"
            )}
            style={{ minHeight: typeof height === "number" ? `${height}px` : height }}
          />
        )}
      </div>

      {/* Preview Footer Info Bar */}
      {!loading && iframeSrc && (
        <div className="px-4 py-2 bg-gray-50 border-t border-gray-200 flex items-center justify-between text-[11px] text-gray-500">
          <span className="flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-primary" />
            <span>{file?.name || title}</span>
          </span>
          <button
            type="button"
            onClick={handleOpenNewTab}
            className="text-primary hover:underline font-semibold flex items-center gap-1"
          >
            Open in new tab <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}
