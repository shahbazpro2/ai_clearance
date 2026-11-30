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

  const loadFormats = useCallback(() => {
    callGetFormatsRef.current(
      fetchInsertFormatsApi(),
      (res: any) => {
        const list: InsertFormat[] = res?.data ?? res ?? [];
        if (Array.isArray(list)) {
          setFormats(list);
        }
      },
      (err: any) => {
        const msg = extractErrorMessage(err, "Failed to load insert formats.");
        toast.error(msg);
      }
    );
  }, []);

  // Fetch versions (supports silent background / manual refresh)
  const loadVersions = useCallback((isBackground = false) => {
    if (isBackground) {
      setIsRefreshing(true);
    }

    callGetVersionsRef.current(
      fetchInsertVersionsApi(),
      (res: any) => {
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
        setIsRefreshing(false);
        if (!isBackground) {
          const msg = extractErrorMessage(err, "Failed to load insert versions.");
          toast.error(msg);
        }
      }
    );
  }, []);

  // Initial load
  useEffect(() => {
    loadFormats();
    loadVersions(false);
  }, [loadFormats, loadVersions]);

  // Count validating artworks for polling logic (Section F.1)
  const validatingCount = useMemo(() => {
    return versions.filter((v) => normalizeArtworkStatus(v).key === "validating").length;
  }, [versions]);

  // Section F.1: Automatic Status Refresh when at least 1 version is "Validating"
  // Interval: 10 seconds. Paused when document is hidden.
  useEffect(() => {
    if (validatingCount === 0) return;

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
  }, [validatingCount, loadVersions]);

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
        />
      </main>
    </ProtectedRoute>
  );
}
