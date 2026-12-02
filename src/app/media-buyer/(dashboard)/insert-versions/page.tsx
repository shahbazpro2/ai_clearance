"use client";

import { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { useApi } from "use-hook-api";
import { toast } from "react-toastify";
import {
  fetchInsertFormatsApi,
  fetchInsertVersionsApi,
  normalizeArtworkStatus,
  type InsertFormat,
  type InsertVersion,
} from "@/api/mediaBuyer";
import { ProtectedRoute } from "@/components/common/ProtectedRoute";
import { InsertFormatCards } from "@/components/media-buyer/insert-versions/InsertFormatCards";
import { InsertVersionSummaryCards } from "@/components/media-buyer/insert-versions/InsertVersionSummaryCards";
import { InsertVersionsTable } from "@/components/media-buyer/insert-versions/InsertVersionsTable";
import { CreateInsertVersionModal } from "@/components/media-buyer/insert-versions/CreateInsertVersionModal";
import { EditInsertVersionModal } from "@/components/media-buyer/insert-versions/EditInsertVersionModal";
import { ArtworkManagementDrawer } from "@/components/media-buyer/insert-versions/ArtworkManagementDrawer";
import { extractErrorMessage } from "@/lib/apiError";
import { useJobsWebSocket } from "@/hooks/useJobsWebSocket";
import { useInitialEffect } from "@/hooks/useInitialEffect";

export default function MediaBuyerInsertVersionsPage() {
  const [formats, setFormats] = useState<InsertFormat[]>([]);
  const [versions, setVersions] = useState<InsertVersion[]>([]);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Modals & Drawers state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<InsertFormat | null>(null);
  const [editingVersion, setEditingVersion] = useState<InsertVersion | null>(null);

  // Artwork Management Drawer state
  const [artworkDrawerOpen, setArtworkDrawerOpen] = useState(false);
  const [artworkDrawerVersion, setArtworkDrawerVersion] = useState<InsertVersion | null>(null);
  const [artworkDrawerMode, setArtworkDrawerMode] = useState<
    "upload" | "progress" | "issues" | "review" | "approved"
  >("upload");

  // WebSocket coalesced refresh signal for Artwork Management Drawer
  const [wsRefreshSignal, setWsRefreshSignal] = useState<{
    versionId?: string;
    jobId?: string;
    force?: boolean;
    seq: number;
  } | null>(null);

  const artworkDrawerOpenRef = useRef(artworkDrawerOpen);
  artworkDrawerOpenRef.current = artworkDrawerOpen;
  const refreshDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const pendingRefreshRef = useRef<{
    versionId?: string;
    jobId?: string;
    force?: boolean;
    refreshDrawer?: boolean;
  }>({});
  const seqCounterRef = useRef(0);

  // Track previous statuses for validation completion notifications (Section F.4)
  const prevStatusesRef = useRef<Map<string, string>>(new Map());
  const isInitialLoadRef = useRef(true);

  // APIs
  const [callGetFormats, { loading: loadingFormats }] = useApi({
    both: false,
    errMsg: false,
  });

  const [callGetVersions, { loading: loadingVersions }] = useApi({
    both: false,
    errMsg: false,
  });

  const callGetFormatsRef = useRef(callGetFormats);
  callGetFormatsRef.current = callGetFormats;

  const callGetVersionsRef = useRef(callGetVersions);
  callGetVersionsRef.current = callGetVersions;

  const isFetchingFormatsRef = useRef(false);
  const isFetchingVersionsRef = useRef(false);
  const lastVersionsFetchAtRef = useRef<number>(0);

  const loadFormats = useCallback(() => {
    if (isFetchingFormatsRef.current) return;
    isFetchingFormatsRef.current = true;

    callGetFormatsRef.current(
      fetchInsertFormatsApi(),
      (res: any) => {
        isFetchingFormatsRef.current = false;
        const list: InsertFormat[] = res?.data ?? res ?? [];
        if (Array.isArray(list)) {
          setFormats(list);
        }
      },
      (err: any) => {
        isFetchingFormatsRef.current = false;
        const msg = extractErrorMessage(err, "Failed to load insert formats.");
        toast.error(msg);
      }
    );
  }, []);

  // Fetch versions (supports silent background / manual refresh with deduplication)
  const loadVersions = useCallback((isBackground = false) => {
    if (isFetchingVersionsRef.current) return;
    const now = Date.now();
    if (isBackground && now - lastVersionsFetchAtRef.current < 1000) {
      return;
    }

    isFetchingVersionsRef.current = true;
    lastVersionsFetchAtRef.current = now;
    if (isBackground) {
      setIsRefreshing(true);
    }

    callGetVersionsRef.current(
      fetchInsertVersionsApi(),
      (res: any) => {
        isFetchingVersionsRef.current = false;
        lastVersionsFetchAtRef.current = Date.now();
        const list: InsertVersion[] = res?.data ?? res ?? [];
        if (Array.isArray(list)) {
          setVersions(list);

          // Check for validation status transitions (Section F.4)
          if (!isInitialLoadRef.current) {
            list.forEach((v) => {
              const currentStatus = normalizeArtworkStatus(v).key;
              const prevStatus = prevStatusesRef.current.get(v.id);

              if (prevStatus === "validating" && currentStatus !== "validating") {
                if (currentStatus === "awaiting_approval") {
                  toast.success(
                    `Your artwork for "${v.version_name}" has passed validation and is ready for review.`
                  );
                } else if (currentStatus === "failed") {
                  toast.warn(
                    `Your artwork for "${v.version_name}" requires changes before it can be approved.`
                  );
                } else if (currentStatus === "error") {
                  toast.error(
                    `We were unable to complete your artwork validation for "${v.version_name}". Please try again.`
                  );
                }
              }
            });
          }

          // Update tracking map
          list.forEach((v) => {
            prevStatusesRef.current.set(v.id, normalizeArtworkStatus(v).key);
          });
          isInitialLoadRef.current = false;

          // Keep drawer version synced if open
          setArtworkDrawerVersion((curr) => {
            if (!curr) return null;
            const updated = list.find((item) => item.id === curr.id);
            return updated || curr;
          });
        }
        setLastRefreshedAt(new Date());
        setIsRefreshing(false);
      },
      (err: any) => {
        isFetchingVersionsRef.current = false;
        setIsRefreshing(false);
        if (!isBackground) {
          const msg = extractErrorMessage(err, "Failed to load insert versions.");
          toast.error(msg);
        }
      }
    );
  }, []);

  // Consolidate multiple WebSocket events received within a short window
  const scheduleConsolidatedRefresh = useCallback(
    (opts: {
      versionId?: string;
      jobId?: string;
      force?: boolean;
      refreshDrawer?: boolean;
    }) => {
      const prev = pendingRefreshRef.current;
      pendingRefreshRef.current = {
        versionId: opts.versionId || prev.versionId,
        jobId: opts.jobId || prev.jobId,
        force: Boolean(prev.force || opts.force),
        refreshDrawer: Boolean(prev.refreshDrawer || opts.refreshDrawer),
      };

      if (refreshDebounceRef.current) {
        clearTimeout(refreshDebounceRef.current);
      }

      refreshDebounceRef.current = setTimeout(() => {
        const pending = pendingRefreshRef.current;
        pendingRefreshRef.current = {};
        refreshDebounceRef.current = null;

        loadVersions(true);

        if (artworkDrawerOpenRef.current && pending.refreshDrawer) {
          seqCounterRef.current += 1;
          setWsRefreshSignal({
            versionId: pending.versionId,
            jobId: pending.jobId,
            force: pending.force,
            seq: seqCounterRef.current,
          });
        }
      }, 250);
    },
    [loadVersions]
  );

  // Initial load (runs once even under Strict Mode)
  useInitialEffect(() => {
    loadFormats();
    loadVersions(false);
  });

  // Clear pending debounce timer on unmount
  useEffect(() => {
    return () => {
      if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
    };
  }, []);

  // Single reusable WebSocket connection for Insert Version table and Artwork Management Drawer
  const { isRealtimeActive } = useJobsWebSocket({
    path: "/media-buyer/jobs/ws",
    onReady: () => {
      scheduleConsolidatedRefresh({ force: true, refreshDrawer: true });
    },
    onResync: () => {
      scheduleConsolidatedRefresh({ force: true, refreshDrawer: true });
    },
    onEvent: (msg) => {
      if (msg.type === "artwork.preflight.updated") {
        scheduleConsolidatedRefresh({
          versionId: msg.version_id,
          jobId: msg.job_id,
          refreshDrawer: true,
        });
      }
    },
  });

  // Count validating artworks for fallback polling logic
  const validatingCount = useMemo(() => {
    return versions.filter((v) => normalizeArtworkStatus(v).key === "validating").length;
  }, [versions]);

  // Fallback Polling: Only runs when WebSocket updates are unavailable and >=1 version is Validating
  useEffect(() => {
    if (validatingCount === 0 || isRealtimeActive) return;

    let intervalId: NodeJS.Timeout | null = null;

    const startPolling = () => {
      if (!intervalId) {
        intervalId = setInterval(() => {
          if (document.visibilityState === "visible") {
            loadVersions(true);
          }
        }, 10000);
      }
    };

    const stopPolling = () => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        loadVersions(true);
        startPolling();
      } else {
        stopPolling();
      }
    };

    startPolling();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [validatingCount, isRealtimeActive, loadVersions]);

  // Manual refresh handler (Section F.2)
  const handleManualRefresh = () => {
    if (isRefreshing || loadingVersions) return;
    loadVersions(true);
  };

  // Create Version callbacks
  const handleOpenCreate = (format: InsertFormat | null) => {
    setSelectedFormat(format);
    setCreateModalOpen(true);
  };

  const handleVersionCreated = (newVersion: InsertVersion) => {
    setVersions((prev) => [newVersion, ...prev.filter((v) => v.id !== newVersion.id)]);
    prevStatusesRef.current.set(newVersion.id, normalizeArtworkStatus(newVersion).key);
    loadVersions(true);
  };

  // Edit Version callback (Section D)
  const handleVersionUpdated = (updated: InsertVersion) => {
    setVersions((prev) =>
      prev.map((v) => (v.id === updated.id ? { ...v, ...updated } : v))
    );
    prevStatusesRef.current.set(updated.id, normalizeArtworkStatus(updated).key);
    loadVersions(true);
  };

  // Primary action button handler from table (Section C.1)
  const handlePrimaryAction = (
    version: InsertVersion,
    action: "upload" | "progress" | "issues" | "review" | "view_approved" | "view_error"
  ) => {
    setArtworkDrawerVersion(version);

    if (action === "upload") {
      setArtworkDrawerMode("upload");
      setArtworkDrawerOpen(true);
    } else if (action === "progress") {
      setArtworkDrawerMode("progress");
      setArtworkDrawerOpen(true);
    } else if (action === "issues" || action === "view_error") {
      setArtworkDrawerMode("issues");
      setArtworkDrawerOpen(true);
    } else if (action === "review") {
      setArtworkDrawerMode("review");
      setArtworkDrawerOpen(true);
    } else if (action === "view_approved") {
      setArtworkDrawerMode("approved");
      setArtworkDrawerOpen(true);
    }
  };

  // Artwork Drawer success callback
  const handleArtworkSuccess = (updatedVersion: InsertVersion) => {
    setVersions((prev) =>
      prev.map((v) => (v.id === updatedVersion.id ? { ...v, ...updatedVersion } : v))
    );
    prevStatusesRef.current.set(updatedVersion.id, normalizeArtworkStatus(updatedVersion).key);
    loadVersions(true);
  };

  return (
    <ProtectedRoute requiredRole={["media_buyer_admin", "media_buyer_standard"]}>
      <main className="container mx-auto px-4 py-8 space-y-6">
        {/* Page Header */}
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">
            Insert Version Setup
          </h1>
          <p className="text-xs sm:text-sm text-gray-600 mt-1.5 leading-relaxed max-w-4xl">
            Create insert versions for campaign estimates and bookings. Multiple versions can be used in each campaign. The price range referenced below is based on the total quantity produced for each version.
          </p>
        </div>

        {/* Section C: Summary Cards */}
        <InsertVersionSummaryCards
          versions={versions}
          loading={loadingVersions && versions.length === 0}
        />

        {/* Insert Formats Cards Grid */}
        <InsertFormatCards
          formats={formats}
          loading={loadingFormats}
          onCreateVersion={handleOpenCreate}
        />

        {/* Section C & C.1: Insert Versions Table */}
        <InsertVersionsTable
          versions={versions}
          formats={formats}
          loading={loadingVersions}
          isRefreshing={isRefreshing}
          lastRefreshedAt={lastRefreshedAt}
          validatingCount={validatingCount}
          isRealtimeActive={isRealtimeActive}
          onManualRefresh={handleManualRefresh}
          onOpenCreate={() => handleOpenCreate(null)}
          onEditVersion={(v) => setEditingVersion(v)}
          onPrimaryAction={handlePrimaryAction}
        />

        {/* Create Modal */}
        <CreateInsertVersionModal
          formats={formats}
          initialFormat={selectedFormat}
          open={createModalOpen}
          onOpenChange={setCreateModalOpen}
          onSuccess={handleVersionCreated}
        />

        {/* Section D: Edit Modal */}
        <EditInsertVersionModal
          version={editingVersion}
          open={!!editingVersion}
          onOpenChange={(open) => !open && setEditingVersion(null)}
          onSuccess={handleVersionUpdated}
        />

        {/* Section E, F, G, I: Artwork Management Drawer */}
        <ArtworkManagementDrawer
          version={artworkDrawerVersion}
          open={artworkDrawerOpen}
          onOpenChange={setArtworkDrawerOpen}
          onSuccess={handleArtworkSuccess}
          onRefreshVersions={() => loadVersions(true)}
          initialMode={artworkDrawerMode}
          isRealtimeActive={isRealtimeActive}
          wsRefreshSignal={wsRefreshSignal}
        />
      </main>
    </ProtectedRoute>
  );
}
