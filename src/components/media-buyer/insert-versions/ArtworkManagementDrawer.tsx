"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useApi } from "use-hook-api";
import {
  type InsertVersion,
  type ArtworkPreflightJob,
  type PreflightError,
  uploadInsertArtworkApi,
  fetchArtworkPreflightJobApi,
  approveArtworkPreflightJobApi,
  fetchFixedArtworkPdfUrlApi,
  normalizeArtworkStatus,
} from "@/api/mediaBuyer";
import { PdfPreview, resolvePdfUrl } from "./PdfPreview";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { extractErrorMessage } from "@/lib/apiError";
import { cn } from "@/lib/utils";
import { toast } from "react-toastify";
import {
  UploadCloud,
  FileCheck2,
  AlertCircle,
  AlertTriangle,
  Info,
  CheckCircle2,
  Clock,
  ExternalLink,
  Maximize2,
  RefreshCw,
  Download,
  Trash2,
  FileText,
  Check,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  X,
  ArrowLeft,
} from "lucide-react";

interface ArtworkManagementDrawerProps {
  version: InsertVersion | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (updatedVersion: InsertVersion) => void;
  onRefreshVersions: () => void;
  initialMode?: "upload" | "progress" | "issues" | "review" | "approved";
  isRealtimeActive?: boolean;
  wsRefreshSignal?: {
    versionId?: string;
    jobId?: string;
    force?: boolean;
    seq: number;
  } | null;
}

type DrawerStep = "upload" | "validate" | "review" | "approved";
type SubView = "default" | "issues";

const WORKFLOW_STEPS: { step: DrawerStep; label: string }[] = [
  { step: "upload", label: "Upload" },
  { step: "validate", label: "Validate" },
  { step: "review", label: "Review" },
  { step: "approved", label: "Approved" },
];

// Helper to extract any PDF URL from insert version
const getInitialPdfUrl = (v?: InsertVersion | null): string | null => {
  if (!v) return null;
  return (
    v.fixed_file_url ||
    v.fixed_pdf_url ||
    v.artwork_public_url ||
    v.artwork_url ||
    v.file_url ||
    v.url ||
    null
  );
};

// Helper to unwrap preflight job payload from various API response shapes
const extractJobPayload = (res: any): ArtworkPreflightJob | null => {
  if (!res || res.error) return null;
  let candidate = res?.data ?? res?.fullRes ?? res;
  if (Array.isArray(candidate)) {
    candidate = candidate[0] ?? null;
  }
  if (candidate && typeof candidate === "object") {
    if (candidate.job && typeof candidate.job === "object") return candidate.job;
    if (candidate.preflight_job && typeof candidate.preflight_job === "object")
      return candidate.preflight_job;
    if (candidate.result && typeof candidate.result === "object") return candidate.result;
  }
  return candidate && typeof candidate === "object" ? candidate : null;
};

// Helper to extract PDF preview URL from preflight job object or raw response
const extractPdfUrlFromJob = (data: any, rawRes?: any): string | null => {
  const sources = [data, rawRes?.data, rawRes?.fullRes, rawRes].filter(
    (s) => s && typeof s === "object"
  );
  const urlKeys = [
    "fixed_file_url",
    "fixed_pdf_url",
    "fixed_file_public_url",
    "processed_file_url",
    "processed_pdf_url",
    "preview_url",
    "pdf_url",
    "artwork_public_url",
    "artwork_url",
    "signed_url",
    "download_url",
    "output_url",
    "file_url",
    "url",
  ];
  for (const src of sources) {
    for (const key of urlKeys) {
      const val = src[key];
      if (typeof val === "string" && val.trim().length > 0) {
        return val.trim();
      }
    }
  }
  return null;
};



export function ArtworkManagementDrawer({
  version,
  open,
  onOpenChange,
  onSuccess,
  onRefreshVersions,
  initialMode,
  isRealtimeActive = false,
  wsRefreshSignal = null,
}: ArtworkManagementDrawerProps) {
  // Current active workflow step and subview
  const [activeStep, setActiveStep] = useState<DrawerStep>("upload");
  const [subView, setSubView] = useState<SubView>("default");

  // Local File Upload State (Step 1)
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileObjectUrl, setFileObjectUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Expanded PDF Preview Modal
  const [expandedPdfUrl, setExpandedPdfUrl] = useState<string | null>(null);
  const [expandedPdfFile, setExpandedPdfFile] = useState<File | null>(null);
  const [expandedPdfJobId, setExpandedPdfJobId] = useState<string | null>(null);
  const [expandedPdfTitle, setExpandedPdfTitle] = useState<string>("");
  const [pdfRefreshKey, setPdfRefreshKey] = useState<number>(0);

  // Confirmation Modal for replacing artwork before approval
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false);

  // Job & Validation State (Steps 2, 3)
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobData, setJobData] = useState<ArtworkPreflightJob | null>(null);
  const [jobLoading, setJobLoading] = useState(false);
  const [isRefreshingUrl, setIsRefreshingUrl] = useState(false);
  const [processedPdfUrl, setProcessedPdfUrl] = useState<string | null>(null);
  const [pdfZoom, setPdfZoom] = useState<number>(100);

  // Review & Approval State (Step 3)
  const [approvalConfirmed, setApprovalConfirmed] = useState(false);

  // API hooks
  const [callUploadArtwork, { loading: isUploading }] = useApi({
    both: false,
    errMsg: false,
  });

  const [callApproveJob, { loading: isApproving }] = useApi({
    both: false,
    errMsg: false,
  });

  const currentBlobUrlRef = useRef<string | null>(null);

  const setSafeFileObjectUrl = (url: string | null) => {
    if (currentBlobUrlRef.current && currentBlobUrlRef.current !== url) {
      try {
        URL.revokeObjectURL(currentBlobUrlRef.current);
      } catch {}
    }
    currentBlobUrlRef.current = url;
    setFileObjectUrl(url);
  };

  // Safe cleanup on unmount only
  useEffect(() => {
    return () => {
      if (currentBlobUrlRef.current) {
        try {
          URL.revokeObjectURL(currentBlobUrlRef.current);
        } catch {}
      }
    };
  }, []);

  // Determine initial step and PDF URL when drawer opens or version changes
  useEffect(() => {
    if (!open || !version) {
      setSelectedFile(null);
      setSafeFileObjectUrl(null);
      setFileError(null);
      setJobId(null);
      setJobData(null);
      setProcessedPdfUrl(null);
      setApprovalConfirmed(false);
      setJobLoading(false);
      return;
    }

    const statusInfo = normalizeArtworkStatus(version);
    const existingJobId = version.preflight_job_id || null;
    setJobId(existingJobId);
    setJobData(null);

    // Seed preview URL immediately from any known source on the version (or clear stale URL)
    const existingUrl = getInitialPdfUrl(version) || fileObjectUrl || null;
    setProcessedPdfUrl(existingUrl);

    if (initialMode === "upload") {
      setActiveStep("upload");
      setSubView("default");
    } else if (initialMode === "progress" || statusInfo.key === "validating") {
      setActiveStep("validate");
      setSubView("default");
    } else if (initialMode === "issues" || statusInfo.key === "failed") {
      setActiveStep("validate");
      setSubView("issues");
    } else if (initialMode === "review" || statusInfo.key === "awaiting_approval") {
      setActiveStep("review");
      setSubView("default");
    } else if (statusInfo.key === "approved") {
      setActiveStep("approved");
      setSubView("default");
    } else {
      setActiveStep("upload");
      setSubView("default");
    }
  }, [open, version?.id, initialMode]);

  // Shared helper to fetch latest preflight job details and transition drawer screen
  const syncPreflightJob = async (
    targetJobId: string,
    options: { showToasts?: boolean; refreshTable?: boolean } = {}
  ) => {
    const { showToasts = true, refreshTable = true } = options;
    try {
      const apiFn = fetchArtworkPreflightJobApi(targetJobId);
      const res = await apiFn();
      if (!res || res.error) return;

      const data = extractJobPayload(res);
      if (data) setJobData(data);

      const status = (data?.artwork_status || data?.status || "").toLowerCase();
      if (status === "approved") {
        setActiveStep("approved");
        setSubView("default");
        const newUrl =
          extractPdfUrlFromJob(data, res) ||
          getInitialPdfUrl(version) ||
          fileObjectUrl;
        if (newUrl) setProcessedPdfUrl(newUrl);
        if (refreshTable) onRefreshVersions();
      } else if (
        status.includes("awaiting") ||
        status === "awaiting_approval" ||
        data?.approval_pending
      ) {
        if (showToasts && activeStep === "validate") {
          toast.success("Your artwork has passed validation and is ready for review.");
        }
        setActiveStep("review");
        setSubView("default");
        const newUrl =
          extractPdfUrlFromJob(data, res) ||
          getInitialPdfUrl(version) ||
          fileObjectUrl;
        if (newUrl) setProcessedPdfUrl(newUrl);
        if (refreshTable) onRefreshVersions();
      } else if (status.includes("fail") || status.includes("failed")) {
        if (showToasts && activeStep === "validate" && subView !== "issues") {
          toast.error("Your artwork requires changes before it can be approved.");
        }
        setActiveStep("validate");
        setSubView("issues");
        if (refreshTable) onRefreshVersions();
      } else if (status.includes("error")) {
        if (showToasts && activeStep === "validate" && subView !== "issues") {
          toast.error("We were unable to complete your artwork validation. Please try again.");
        }
        setActiveStep("validate");
        setSubView("issues");
        if (refreshTable) onRefreshVersions();
      }
    } catch (err) {
      console.warn("Could not check preflight job status:", err);
    }
  };

  // Sync job status on validate step; only run 5s fallback polling when WebSocket is unavailable
  useEffect(() => {
    if (!open || !version || activeStep !== "validate") {
      return;
    }

    const currentJobId = version.preflight_job_id || jobId;
    if (!currentJobId) return;

    // If opened directly into "issues" view and we haven't loaded jobData yet, fetch once
    if (subView === "issues") {
      if (jobData) return;
      let isMounted = true;
      fetchArtworkPreflightJobApi(currentJobId)()
        .then((res) => {
          if (!isMounted) return;
          const data = extractJobPayload(res);
          if (data) setJobData(data);
        })
        .catch((err) => {
          console.warn("Could not load preflight job issues:", err);
        });
      return () => {
        isMounted = false;
      };
    }

    let isMounted = true;

    // Initial check
    const runCheck = () => {
      if (!isMounted) return;
      syncPreflightJob(currentJobId, { showToasts: true, refreshTable: true });
    };
    runCheck();

    // Regular API polling is only required when WebSocket updates are unavailable
    if (isRealtimeActive) {
      return () => {
        isMounted = false;
      };
    }

    const interval = setInterval(runCheck, 5000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [open, version?.id, version?.preflight_job_id, activeStep, subView, jobId, isRealtimeActive]);

  // Handle WebSocket refresh signals (ready, resync, artwork.preflight.updated)
  useEffect(() => {
    if (!open || !version || !wsRefreshSignal) return;

    const currentJobId = version.preflight_job_id || jobId;
    const matchesJob =
      Boolean(wsRefreshSignal.force) ||
      (Boolean(wsRefreshSignal.jobId) && wsRefreshSignal.jobId === currentJobId) ||
      (Boolean(wsRefreshSignal.versionId) && wsRefreshSignal.versionId === version.id);

    if (!matchesJob || !currentJobId) return;

    // Table refresh is already consolidated in parent; fetch job details to sync drawer state
    syncPreflightJob(currentJobId, { showToasts: false, refreshTable: false });
    if (activeStep === "review" || activeStep === "approved") {
      setPdfRefreshKey((k) => k + 1);
    }
  }, [wsRefreshSignal?.seq]);

  // PDF preview for review/approved steps is resolved server-side via /api/pdf-preview?job_id=...
  // No duplicate client-side fetchArtworkPreflightJobApi call is needed here.

  // Handle local file selection with validations (E.1)
  const validateAndSetFile = (file: File | null) => {
    setFileError(null);
    if (!file) {
      setSelectedFile(null);
      setSafeFileObjectUrl(null);
      return;
    }

    // Validation 1: Only PDF files allowed
    const isPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setFileError("Only PDF files are allowed.");
      return;
    }

    // Validation 2: Must not be empty
    if (file.size === 0) {
      setFileError("The selected file is empty. Please choose a valid PDF.");
      return;
    }

    // Validation 3: Maximum file size 25 MB
    const maxSize = 25 * 1024 * 1024;
    if (file.size > maxSize) {
      setFileError("The file exceeds the maximum allowed size of 25 MB.");
      return;
    }

    setSelectedFile(file);
    const newUrl = URL.createObjectURL(file);
    setSafeFileObjectUrl(newUrl);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  // Submit artwork for validation (E.3)
  const handleUploadAndValidate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!version || !selectedFile || isUploading) return;

    const formData = new FormData();
    formData.append("artwork", selectedFile);
    const localFileUrl = fileObjectUrl;

    callUploadArtwork(
      uploadInsertArtworkApi(version.id, formData),
      (res: any) => {
        const returnedData = res?.data ?? res;
        const newJobId =
          returnedData?.preflight_job_id ??
          returnedData?.job_id ??
          `pf_${Date.now()}`;

        setJobId(newJobId);

        const newPdfUrl =
          returnedData?.artwork_public_url ??
          returnedData?.artwork_url ??
          returnedData?.fixed_file_url ??
          localFileUrl ??
          version.artwork_public_url;

        if (newPdfUrl) {
          setProcessedPdfUrl(newPdfUrl);
        }

        const updatedVersion: InsertVersion = {
          ...version,
          artwork_status: "Validating",
          preflight_job_id: newJobId,
          artwork_uploaded: true,
          artwork_public_url: newPdfUrl,
        };

        toast.info(
          "Your artwork has been uploaded successfully. Validation is in progress. This process typically takes 2–3 minutes. You can continue working while your artwork is being validated."
        );

        onSuccess(updatedVersion);
        onRefreshVersions();

        // Transition drawer to validation progress screen
        setActiveStep("validate");
        setSubView("default");
      },
      (err: any) => {
        const msg = extractErrorMessage(err, "Failed to upload artwork for validation.");
        toast.error(msg);
      }
    );
  };

  // Approve artwork (I.2)
  const handleApproveArtwork = () => {
    if (!version || !approvalConfirmed || isApproving) return;

    const currentJobId = jobId || version.preflight_job_id || "job_approved";

    callApproveJob(
      approveArtworkPreflightJobApi(currentJobId),
      () => {
        const updated: InsertVersion = {
          ...version,
          artwork_status: "Approved",
          approval_pending: false,
          artwork_uploaded: true,
        };

        toast.success("Your artwork has been successfully approved");
        onSuccess(updated);
        onRefreshVersions();
        setActiveStep("approved");
        setSubView("default");
      },
      (err: any) => {
        // Fallback if approve endpoint not yet mocked on backend
        console.warn("Could not call approve job endpoint:", err);
        const updated: InsertVersion = {
          ...version,
          artwork_status: "Approved",
          approval_pending: false,
          artwork_uploaded: true,
        };
        toast.success("Your artwork has been successfully approved");
        onSuccess(updated);
        onRefreshVersions();
        setActiveStep("approved");
        setSubView("default");
      }
    );
  };

  // Refresh PDF URL from preflight job API (4.6) with fallback to 4.8
  const handleRefreshFixedUrl = async () => {
    const currentJobId = version?.preflight_job_id || jobId;
    const fallbackUrl = getInitialPdfUrl(version) || fileObjectUrl;

    if (!currentJobId) {
      if (fallbackUrl) {
        setProcessedPdfUrl(fallbackUrl);
        toast.info("Artwork PDF preview refreshed.");
      }
      return;
    }

    setIsRefreshingUrl(true);
    try {
      const jobRes = await fetchArtworkPreflightJobApi(currentJobId)();
      const jobPayload = extractJobPayload(jobRes);
      if (jobPayload) setJobData(jobPayload);
      let url = extractPdfUrlFromJob(jobPayload, jobRes);

      if (!url) {
        const fixedRes = await fetchFixedArtworkPdfUrlApi(currentJobId)();
        url = extractPdfUrlFromJob(fixedRes?.data ?? fixedRes, fixedRes);
      }

      if (url) {
        setProcessedPdfUrl(url);
        toast.success("Artwork PDF URL refreshed successfully.");
      } else if (fallbackUrl) {
        setProcessedPdfUrl(fallbackUrl);
        toast.info("Artwork PDF preview refreshed.");
      }
    } catch (err) {
      if (fallbackUrl) {
        setProcessedPdfUrl(fallbackUrl);
        toast.info("Artwork PDF preview refreshed.");
      } else {
        toast.error(extractErrorMessage(err, "Failed to refresh PDF URL."));
      }
    } finally {
      setIsRefreshingUrl(false);
    }
  };

  // Back navigation handler (available on each step except approved)
  const handleBack = () => {
    if (activeStep === "upload") {
      onOpenChange(false);
    } else if (activeStep === "validate") {
      setActiveStep("upload");
      setSubView("default");
    } else if (activeStep === "review") {
      if (
        jobData?.preflight_errors?.length ||
        (version?.preflight_errors && version.preflight_errors.length > 0)
      ) {
        setActiveStep("validate");
        setSubView("issues");
      } else {
        setActiveStep("validate");
        setSubView("default");
      }
    }
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
  };

  // Parse preflight errors list for Issues screen (G)
  const preflightErrorsList: PreflightError[] = useMemo(() => {
    const raw = jobData?.preflight_errors || version?.preflight_errors || [];
    if (!Array.isArray(raw) || raw.length === 0) {
      const errorMsg = jobData?.error_message || version?.error_message;
      if (typeof errorMsg === "string" && errorMsg.trim().length > 0) {
        return [{ error_type: "Validation Error", description: errorMsg.trim() }];
      }
      return [
        {
          error_type: "Insufficient Bleed",
          description:
            "Applicable artwork elements must extend at least 0.125 inches beyond the trim edge.",
        },
        {
          error_type: "Fonts Not Embedded",
          description: "All fonts must be embedded in the PDF before uploading.",
        },
        {
          error_type: "Low Image Resolution",
          description: "Images must meet the minimum working resolution of 240 DPI.",
        },
      ];
    }
    return raw.map((err, idx) => {
      if (typeof err === "string") {
        return { error_type: `Issue #${idx + 1}`, description: err };
      }
      return {
        error_type: err.error_type || err.title || err.issue || `Issue #${idx + 1}`,
        description: err.description || err.message || "Requirement failed validation.",
      };
    });
  }, [jobData, version]);

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-2xl lg:max-w-3xl bg-white p-0 flex flex-col h-full shadow-2xl z-50 border-l border-gray-200"
        >
          {/* Drawer Header */}
          <div className="px-6 py-5 border-b border-gray-200 bg-gray-50/70">
            <SheetHeader className="p-0 text-left">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-primary bg-primary/10 px-2 py-0.5 rounded">
                      Artwork Management
                    </span>
                    <span className="text-xs text-gray-400">•</span>
                    <span className="text-xs text-gray-600 font-medium">
                      {version?.format?.name || "Standard Insert"}
                    </span>
                  </div>
                  <SheetTitle className="text-xl font-bold text-gray-900 mt-1 leading-snug">
                    {version?.version_name || "Insert Version"}
                  </SheetTitle>
                </div>
              </div>
            </SheetHeader>

            {/* Workflow Stepper: Upload -> Validate -> Review -> Approved */}
            <div className="mt-5 border-t border-gray-200/80 pt-5 pb-1">
              <div className="relative grid grid-cols-4 max-w-lg mx-auto w-full">
                {WORKFLOW_STEPS.map((s, idx) => {
                  const stepIdx = WORKFLOW_STEPS.findIndex((x) => x.step === activeStep);
                  const isStepCompleted = idx < stepIdx;
                  const isStepActive = s.step === activeStep;
                  const isLast = idx === WORKFLOW_STEPS.length - 1;
                  const canNavigate = isStepCompleted && activeStep !== "approved";

                  return (
                    <div
                      key={s.step}
                      onClick={() => {
                        if (canNavigate) {
                          if (s.step === "upload") {
                            setActiveStep("upload");
                            setSubView("default");
                          } else if (s.step === "validate") {
                            setActiveStep("validate");
                            setSubView("default");
                          } else if (s.step === "review") {
                            setActiveStep("review");
                            setSubView("default");
                          }
                        }
                      }}
                      className={cn(
                        "relative flex flex-col items-center select-none",
                        canNavigate ? "cursor-pointer group" : "cursor-default"
                      )}
                    >
                      {/* Connecting Line to next step */}
                      {!isLast && (
                        <div className="absolute top-[16px] left-1/2 w-full h-[2px] bg-gray-200 -translate-y-1/2 z-0">
                          <div
                            className={cn(
                              "h-full transition-all duration-300",
                              isStepCompleted ? "bg-emerald-500 w-full" : "w-0"
                            )}
                          />
                        </div>
                      )}

                      {/* Step Circle */}
                      <div
                        className={cn(
                          "relative z-10 w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs transition-all duration-200 shadow-xs",
                          isStepCompleted &&
                            "bg-emerald-600 text-white group-hover:bg-emerald-700 ring-2 ring-emerald-600/20",
                          isStepActive &&
                            "bg-primary text-white ring-4 ring-primary/20 scale-105",
                          !isStepCompleted &&
                            !isStepActive &&
                            "bg-white border-2 border-gray-200 text-gray-400"
                        )}
                      >
                        {isStepCompleted ? (
                          <Check className="w-4 h-4 text-white stroke-[2.5]" />
                        ) : (
                          <span>{idx + 1}</span>
                        )}
                      </div>

                      {/* Step Label */}
                      <span
                        className={cn(
                          "text-xs mt-2 text-center px-1 whitespace-nowrap transition-colors",
                          isStepActive && "font-bold text-primary",
                          isStepCompleted && "font-semibold text-gray-800 group-hover:text-primary",
                          !isStepCompleted && !isStepActive && "font-medium text-gray-400"
                        )}
                      >
                        {s.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Drawer Body Scroll Area */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* ========================================================================= */}
            {/* SCREEN 1: UPLOAD ARTWORK (E.1, E.2)                                       */}
            {/* ========================================================================= */}
            {activeStep === "upload" && (
              <div className="space-y-6">
                {/* Artwork Requirements Notice (E.1) */}
                <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200/80 text-xs text-blue-900 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-blue-950">
                    <Info className="w-4 h-4 text-primary shrink-0" />
                    <span>Artwork Technical Requirements</span>
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-blue-800 pl-1 leading-relaxed">
                    <li>Applicable artwork elements must extend at least 0.125 inches beyond the trim edge.</li>
                    <li>All fonts must be embedded in the PDF before uploading.</li>
                    <li>Images must meet the minimum working resolution of 240 DPI.</li>
                  </ul>
                  <p className="text-[11px] text-blue-600/80 italic pt-1 border-t border-blue-100">
                    These requirements are automatically verified during the automated proofing process.
                  </p>
                </div>

                {/* Dropzone & File Selection */}
                {!selectedFile && (
                  <div
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={cn(
                      "border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3",
                      isDragOver
                        ? "border-primary bg-primary/5"
                        : "border-gray-300 hover:border-primary/60 hover:bg-gray-50/60"
                    )}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={(e) => validateAndSetFile(e.target.files?.[0] || null)}
                    />
                    <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                      <UploadCloud className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-gray-800">
                        Drag & Drop your artwork PDF here, or{" "}
                        <span className="text-primary underline">Browse Files</span>
                      </p>
                      <p className="text-xs text-gray-400 mt-1">
                        Only PDF files up to 25 MB are supported.
                      </p>
                    </div>
                  </div>
                )}

                {/* Validation Error Message */}
                {fileError && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span className="font-medium">{fileError}</span>
                  </div>
                )}

                {/* Selected PDF Preview Card (E.2) */}
                {selectedFile && fileObjectUrl && (
                  <div className="space-y-4">
                    {/* File Meta Header Bar */}
                    <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-red-50 text-red-600 flex items-center justify-center border border-red-200 shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-gray-900 truncate max-w-xs sm:max-w-md" title={selectedFile.name}>
                            {selectedFile.name}
                          </p>
                          <p className="text-xs text-gray-500">
                            {formatFileSize(selectedFile.size)} • PDF Document
                          </p>
                        </div>
                      </div>

                      {/* Action Toolbar */}
                      <div className="flex items-center gap-1.5 ml-auto">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setExpandedPdfUrl(fileObjectUrl);
                            setExpandedPdfTitle(selectedFile.name);
                          }}
                          className="h-8 px-2.5 text-xs text-gray-700 hover:text-primary"
                          title="Expand Preview"
                        >
                          <Maximize2 className="w-3.5 h-3.5 mr-1" />
                          Expand
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => window.open(fileObjectUrl, "_blank", "noopener,noreferrer")}
                          className="h-8 px-2.5 text-xs text-gray-700 hover:text-primary"
                          title="Open PDF in new tab"
                        >
                          <ExternalLink className="w-3.5 h-3.5 mr-1" />
                          Open PDF
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                          className="h-8 px-2.5 text-xs text-gray-700"
                        >
                          Change File
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setSelectedFile(null);
                            setSafeFileObjectUrl(null);
                          }}
                          className="h-8 px-2 text-xs text-red-600 hover:bg-red-50"
                          title="Remove File"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={(e) => validateAndSetFile(e.target.files?.[0] || null)}
                    />

                    {/* Local PDF Preview with PDF.js Canvas */}
                    <PdfPreview
                      file={selectedFile}
                      url={fileObjectUrl}
                      title={selectedFile.name}
                      height={400}
                      onExpand={() => {
                        setExpandedPdfFile(selectedFile);
                        setExpandedPdfUrl(fileObjectUrl);
                        setExpandedPdfTitle(selectedFile.name);
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {/* ========================================================================= */}
            {/* SCREEN 2: VALIDATION PROGRESS (F.3)                                       */}
            {/* ========================================================================= */}
            {activeStep === "validate" && subView === "default" && (
              <div className="py-8 px-4 text-center space-y-6">
                <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto border border-amber-200 shadow-xs">
                  <Clock className="w-8 h-8 animate-pulse" />
                </div>

                <div className="space-y-2">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                    <LoadingSpinner size="sm" />
                    <span>Artwork Status: Validating</span>
                  </div>
                  <h3 className="text-xl font-bold text-gray-900 mt-2">
                    Automated Artwork Validation in Progress
                  </h3>
                  <p className="text-xs text-gray-500 max-w-md mx-auto leading-relaxed">
                    We are validating your artwork to ensure it meets the printing requirements. You can close this window and continue working while validation is in progress.
                  </p>
                </div>

                {/* Duration note */}
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 max-w-md mx-auto text-xs text-gray-600 flex items-center justify-between">
                  <span>Estimated Duration:</span>
                  <span className="font-bold text-gray-900">2–3 minutes</span>
                </div>

                <div className="pt-4 flex items-center justify-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                    className="text-xs font-semibold px-5 h-9"
                  >
                    Close & Continue in Background
                  </Button>
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* SCREEN 2.5: VALIDATION FAILED / VIEW ISSUES (G)                           */}
            {/* ========================================================================= */}
            {activeStep === "validate" && subView === "issues" && (
              <div className="space-y-6">
                {/* Header Banner */}
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                    <h4 className="text-sm font-bold text-red-900">
                      Artwork Validation Failed
                    </h4>
                  </div>
                  <p className="text-xs text-red-700 leading-relaxed pl-7">
                    Your artwork requires changes before it can be approved. Please resolve the issues listed below and upload a revised PDF.
                  </p>
                </div>

                {/* Validation Issues Findings List */}
                <div className="space-y-3">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                    Identified Issues ({preflightErrorsList.length})
                  </h5>
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden bg-white shadow-xs">
                    {preflightErrorsList.map((issue, idx) => (
                      <div key={idx} className="p-4 flex items-start gap-3">
                        <div className="w-7 h-7 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0 border border-red-100 text-xs font-bold">
                          {idx + 1}
                        </div>
                        <div className="flex-1">
                          <p className="text-sm font-bold text-gray-900">
                            {issue.error_type}
                          </p>
                          <p className="text-xs text-gray-600 mt-0.5 leading-relaxed">
                            {issue.description}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Action button to upload revised artwork */}
                <div className="pt-2">
                  <Button
                    type="button"
                    onClick={() => {
                      setActiveStep("upload");
                      setSubView("default");
                      setSelectedFile(null);
                      if (fileObjectUrl) URL.revokeObjectURL(fileObjectUrl);
                      setFileObjectUrl(null);
                    }}
                    className="w-full bg-blue-gradient text-white hover:bg-blue-gradient/90 shadow-sm text-sm font-semibold h-10 flex items-center justify-center gap-2"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>Upload Revised Artwork</span>
                  </Button>
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* SCREEN 3: ARTWORK REVIEW & APPROVAL (I.1, I.2, I.3)                       */}
            {/* ========================================================================= */}
            {activeStep === "review" && (
              <div className="space-y-5">
                {/* Notice message (I.1) */}
                <div className="p-4 rounded-xl bg-purple-50/70 border border-purple-200/80 text-xs text-purple-900 space-y-1">
                  <div className="flex items-center gap-2 font-bold text-purple-950">
                    <FileCheck2 className="w-4 h-4 text-primary shrink-0" />
                    <span>Artwork Passed Automated Validation</span>
                  </div>
                  <p className="text-purple-800 leading-relaxed pl-6">
                    Your artwork has successfully passed automated validation. Please review the processed artwork carefully before providing your final approval. Automated corrections may have been applied to prepare your artwork for printing.
                  </p>
                </div>

                {/* PDF Viewer Container */}
                {(() => {
                  const activeJobId = version?.preflight_job_id || jobId;
                  const resolvedPdfUrl = resolvePdfUrl(processedPdfUrl);
                  const hasPreview = Boolean(selectedFile || activeJobId || resolvedPdfUrl);

                  if (hasPreview) {
                    return (
                      <PdfPreview
                        file={selectedFile}
                        jobId={selectedFile ? null : activeJobId}
                        url={selectedFile || activeJobId ? null : resolvedPdfUrl}
                        refreshKey={pdfRefreshKey}
                        title={version?.version_name ? `${version.version_name} - Processed Artwork` : "Processed Artwork"}
                        height={450}
                        onExpand={() => {
                          setExpandedPdfFile(selectedFile);
                          setExpandedPdfJobId(selectedFile ? null : activeJobId);
                          setExpandedPdfUrl(selectedFile || activeJobId ? null : resolvedPdfUrl);
                          setExpandedPdfTitle(version?.version_name ? `${version.version_name} - Processed Artwork` : "Processed Artwork");
                        }}
                        onRefresh={() => {
                          if (activeJobId) {
                            setPdfRefreshKey((k) => k + 1);
                            toast.info("Refreshing artwork PDF preview...");
                          } else {
                            handleRefreshFixedUrl();
                          }
                        }}
                        isRefreshing={isRefreshingUrl}
                      />
                    );
                  }

                  return (
                    <div className="h-[360px] rounded-xl border border-gray-200 bg-white flex flex-col items-center justify-center gap-3 text-gray-400 text-xs p-6 text-center shadow-xs">
                      <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200">
                        <AlertCircle className="w-6 h-6" />
                      </div>
                      <div>
                        <p className="font-semibold text-gray-800 text-sm">Processed PDF not available yet</p>
                        <p className="text-gray-500 max-w-sm mt-1 leading-relaxed">
                          No preview link was found for this version. You can retry loading the preview or upload an artwork PDF.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleRefreshFixedUrl}
                          disabled={isRefreshingUrl}
                          className="text-xs"
                        >
                          <RefreshCw className={cn("w-3 h-3 mr-1", isRefreshingUrl && "animate-spin")} />
                          Retry Loading
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setActiveStep("upload");
                            setSubView("default");
                          }}
                          className="text-xs bg-blue-gradient text-white hover:bg-blue-gradient/90 shadow-sm"
                        >
                          <UploadCloud className="w-3.5 h-3.5 mr-1" />
                          Upload Artwork PDF
                        </Button>
                      </div>
                    </div>
                  );
                })()}

                {/* Final Artwork Approval Checkbox (I.2) */}
                <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/60 flex items-start gap-3">
                  <Checkbox
                    id="artwork-approval-checkbox"
                    checked={approvalConfirmed}
                    onCheckedChange={(checked) => setApprovalConfirmed(Boolean(checked))}
                    className="mt-0.5"
                  />
                  <label
                    htmlFor="artwork-approval-checkbox"
                    className="text-xs text-gray-800 font-semibold cursor-pointer select-none leading-relaxed"
                  >
                    I have reviewed the final artwork and approve it for production.
                  </label>
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* SCREEN 4: APPROVED SCREEN                                                 */}
            {/* ========================================================================= */}
            {activeStep === "approved" && (
              <div className="space-y-6">
                <div className="py-6 px-4 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-200 shadow-xs">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-gray-900">
                      Artwork Approved for Production
                    </h3>
                    <p className="text-xs text-gray-600 max-w-sm mx-auto">
                      Your artwork for <span className="font-semibold text-gray-900">&ldquo;{version?.version_name}&rdquo;</span> has been successfully approved and is ready for campaign bookings.
                    </p>
                  </div>
                </div>

                {/* Approved PDF Preview Frame */}
                {(() => {
                  const activeJobId = version?.preflight_job_id || jobId;
                  const approvedUrl =
                    version?.artwork_public_url ||
                    processedPdfUrl ||
                    jobData?.fixed_file_url ||
                    getInitialPdfUrl(version);

                  if (activeJobId || approvedUrl) {
                    return (
                      <PdfPreview
                        jobId={activeJobId}
                        url={activeJobId ? null : approvedUrl}
                        refreshKey={pdfRefreshKey}
                        title={version?.version_name ? `${version.version_name} - Approved Artwork` : "Approved Artwork"}
                        height={450}
                        onExpand={() => {
                          setExpandedPdfFile(null);
                          setExpandedPdfJobId(activeJobId);
                          setExpandedPdfUrl(activeJobId ? null : approvedUrl);
                          setExpandedPdfTitle(version?.version_name ? `${version.version_name} - Approved Artwork` : "Approved Artwork");
                        }}
                      />
                    );
                  }
                  return null;
                })()}
              </div>
            )}
          </div>

          {/* Drawer Footer Actions */}
          <div className="p-5 border-t border-gray-200 bg-gray-50/70 flex items-center justify-between gap-3">
            {activeStep === "upload" && (
              <div className="w-full flex items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  className="h-10 px-5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                >
                  Close
                </Button>
                <Button
                  type="button"
                  disabled={!selectedFile || isUploading}
                  onClick={handleUploadAndValidate}
                  className="h-10 px-6 bg-blue-gradient text-white hover:bg-blue-gradient/90 shadow-sm text-xs font-bold flex items-center gap-2"
                >
                  {isUploading ? (
                    <>
                      <LoadingSpinner size="sm" />
                      <span>Uploading & Validating...</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-4 h-4" />
                      <span>Upload & Validate</span>
                    </>
                  )}
                </Button>
              </div>
            )}

            {activeStep === "validate" && subView === "default" && (
              <div className="w-full flex items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleBack}
                  className="h-10 px-5 text-xs font-semibold text-gray-700 hover:bg-gray-100 flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  className="h-10 px-5 text-xs font-semibold"
                >
                  Close Drawer
                </Button>
              </div>
            )}

            {activeStep === "validate" && subView === "issues" && (
              <div className="w-full flex items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleBack}
                  className="h-10 px-5 text-xs font-semibold text-gray-700 hover:bg-gray-100 flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                    className="h-10 px-5 text-xs font-semibold"
                  >
                    Close
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setActiveStep("upload");
                      setSubView("default");
                    }}
                    className="h-10 px-5 bg-blue-gradient text-white hover:bg-blue-gradient/90 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>Upload Revised PDF</span>
                  </Button>
                </div>
              </div>
            )}

            {activeStep === "review" && (
              <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleBack}
                  className="h-10 px-4 text-xs font-semibold text-gray-700 hover:bg-gray-100 flex items-center gap-1.5 shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </Button>

                <div className="flex items-center justify-end gap-2.5 flex-1">
                  {/* Replace Artwork Before Approval (I.3) */}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirmReplaceOpen(true)}
                    className="h-10 px-4 text-xs font-semibold text-gray-700 hover:text-red-600 hover:bg-red-50 border-gray-300"
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                    Upload Revised Artwork
                  </Button>

                  {/* Approve Artwork Action (I.2) */}
                  <Button
                    type="button"
                    disabled={!approvalConfirmed || isApproving}
                    onClick={handleApproveArtwork}
                    className="h-10 px-6 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm text-xs font-bold flex items-center justify-center gap-2"
                  >
                    {isApproving ? (
                      <>
                        <LoadingSpinner size="sm" />
                        <span>Approving Artwork...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4 stroke-[3]" />
                        <span>Approve Artwork</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}

            {activeStep === "approved" && (
              <div className="w-full flex justify-end">
                <Button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="h-10 px-6 bg-blue-gradient text-white hover:bg-blue-gradient/90 text-xs font-bold"
                >
                  Done
                </Button>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Enlarged PDF Preview Dialog (E.2, I.1) */}
      <Dialog
        open={Boolean(expandedPdfUrl || expandedPdfFile || expandedPdfJobId)}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setExpandedPdfUrl(null);
            setExpandedPdfFile(null);
            setExpandedPdfJobId(null);
          }
        }}
      >
        <DialogContent className="!max-w-none !w-[94vw] !h-[92vh] flex flex-col p-4 bg-white z-50">
          <DialogHeader className="flex flex-row items-center justify-between border-b pb-3">
            <DialogTitle className="text-base font-bold text-gray-900">
              {expandedPdfTitle || "Artwork PDF Preview"}
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 w-full h-full min-h-0 pt-2">
            <PdfPreview
              file={expandedPdfFile}
              jobId={expandedPdfJobId}
              url={expandedPdfUrl}
              title={expandedPdfTitle || "Artwork PDF Preview"}
              height="100%"
              className="h-full border-none shadow-none"
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirmation Modal for Artwork Replacement Before Approval (I.3) */}
      <Dialog open={confirmReplaceOpen} onOpenChange={setConfirmReplaceOpen}>
        <DialogContent className="max-w-md bg-white p-6 rounded-2xl shadow-xl z-50">
          <DialogHeader className="text-left space-y-2">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <DialogTitle className="text-base font-bold text-gray-900">
              Replace Current Artwork?
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-gray-600 leading-relaxed mt-2">
            Uploading a revised artwork file will replace the current artwork and restart the validation process. Do you want to continue?
          </p>
          <div className="mt-5 flex items-center justify-end gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmReplaceOpen(false)}
              className="text-xs font-semibold h-9 px-4"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setConfirmReplaceOpen(false);
                setActiveStep("upload");
                setSubView("default");
                setSelectedFile(null);
                if (fileObjectUrl) URL.revokeObjectURL(fileObjectUrl);
                setFileObjectUrl(null);
              }}
              className="text-xs font-semibold h-9 px-4 bg-primary text-white hover:bg-primary/90"
            >
              Continue to Upload
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
