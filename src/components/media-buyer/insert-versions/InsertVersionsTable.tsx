"use client";

import { useState, useMemo } from "react";
import {
  type InsertVersion,
  type InsertFormat,
  normalizeArtworkStatus,
} from "@/api/mediaBuyer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { cn } from "@/lib/utils";
import {
  Pencil,
  Upload,
  CheckCircle2,
  Search,
  Plus,
  Layers,
  Eye,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  Clock,
  Loader2,
  FileCheck2,
  X,
  Filter,
} from "lucide-react";

interface InsertVersionsTableProps {
  versions: InsertVersion[];
  formats?: InsertFormat[];
  loading: boolean;
  isRefreshing?: boolean;
  lastRefreshedAt?: Date | null;
  validatingCount?: number;
  isRealtimeActive?: boolean;
  onManualRefresh?: () => void;
  onOpenCreate: () => void;
  onEditVersion: (version: InsertVersion) => void;
  onPrimaryAction: (
    version: InsertVersion,
    action: "upload" | "progress" | "issues" | "review" | "view_approved" | "view_error"
  ) => void;
}

export function InsertVersionsTable({
  versions,
  formats = [],
  loading,
  isRefreshing = false,
  lastRefreshedAt = null,
  validatingCount = 0,
  isRealtimeActive = false,
  onManualRefresh,
  onOpenCreate,
  onEditVersion,
  onPrimaryAction,
}: InsertVersionsTableProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [formatFilter, setFormatFilter] = useState<string>("ALL");

  // Derive unique format names for filter dropdown
  const formatOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    const seenNames = new Set<string>();

    const addFormat = (id?: string, name?: string) => {
      const cleanName = (name || "").trim();
      if (!cleanName) return;
      const nameKey = cleanName.toLowerCase();
      if (seenNames.has(nameKey)) return;
      seenNames.add(nameKey);
      const optionId = id || cleanName;
      map.set(optionId, { id: optionId, name: cleanName });
    };

    formats.forEach((f) => {
      addFormat(f.id, f.format_name);
    });

    versions.forEach((v) => {
      addFormat(v?.insert_format_id || v?.format?.id, v?.format_name);
    });

    return Array.from(map.values());
  }, [formats, versions]);

  const filteredVersions = useMemo(() => {
    return versions.filter((item) => {
      // 1. Search by Version Name
      const term = searchTerm.toLowerCase().trim();
      if (term) {
        const matchesName = item.version_name.toLowerCase().includes(term);
        if (!matchesName) return false;
      }

      // 2. Filter by Artwork Status
      if (statusFilter !== "ALL") {
        const statusInfo = normalizeArtworkStatus(item);
        if (statusInfo.key !== statusFilter) return false;
      }

      // 3. Filter by Insert Format
      if (formatFilter !== "ALL") {
        const formatId = item.insert_format_id || item.format?.id;
        const formatName = item?.format_name;
        if (formatId !== formatFilter && formatName !== formatFilter) return false;
      }

      return true;
    });
  }, [versions, searchTerm, statusFilter, formatFilter]);

  const formatDate = (isoString?: string) => {
    if (!isoString) return "—";
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
    } catch {
      return isoString;
    }
  };

  const formatLastRefreshed = (date: Date | null) => {
    if (!date) return null;
    return date.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const hasActiveFilters = searchTerm !== "" || statusFilter !== "ALL" || formatFilter !== "ALL";

  const handleResetFilters = () => {
    setSearchTerm("");
    setStatusFilter("ALL");
    setFormatFilter("ALL");
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-xs overflow-hidden">
      {/* Active Validation Polling Banner */}
      {validatingCount > 0 && (
        <div className="bg-amber-50/80 border-b border-amber-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500" />
            </span>
            <span className="font-semibold">
              {validatingCount} {validatingCount === 1 ? "artwork" : "artworks"} currently validating
            </span>
            <span className="text-amber-700">•</span>
            <span className="text-amber-700">
              {isRealtimeActive ? "Live updates active" : "Auto-refreshing every 10 seconds"}
            </span>
          </div>
          {lastRefreshedAt && (
            <div className="text-amber-700 font-medium text-[11px]">
              Last updated: {formatLastRefreshed(lastRefreshedAt)}
            </div>
          )}
        </div>
      )}

      {/* Table Toolbar */}
      <div className="p-4 border-b border-gray-100 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-gray-900">Your Insert Versions</h3>
            <span className="text-xs font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
              {versions.length}
            </span>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            {/* Reset Filters Button */}
            {hasActiveFilters && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
                className="h-8 px-2.5 text-xs font-medium text-gray-600 hover:text-gray-900 border-gray-300"
              >
                <X className="h-3.5 w-3.5 mr-1 text-gray-500" />
                Reset Filters
              </Button>
            )}

            {/* Manual Refresh Button */}
            {onManualRefresh && (
              <Button
                variant="outline"
                size="sm"
                onClick={onManualRefresh}
                disabled={isRefreshing || loading}
                className="h-8 px-2.5 text-xs font-medium text-gray-700 hover:text-gray-900 border-gray-300"
                title={lastRefreshedAt ? `Last refreshed: ${formatLastRefreshed(lastRefreshedAt)}` : "Refresh records"}
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5 mr-1.5 text-gray-500", isRefreshing && "animate-spin text-primary")}
                />
                <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
              </Button>
            )}

            {/* Create Version Button */}
            <Button
              onClick={onOpenCreate}
              size="sm"
              className="h-8 bg-blue-gradient text-white hover:bg-blue-gradient/90 shadow-sm text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Create Version
            </Button>
          </div>
        </div>

        {/* Filters and Search Bar */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5 pt-1">
          {/* Search by Version Name */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by version name..."
              className="pl-8 h-8 text-xs bg-white border-gray-300"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Filter by Artwork Status */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-gray-500 font-medium whitespace-nowrap">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 text-xs rounded-md border border-gray-300 bg-white px-2 py-1 text-gray-700 focus:border-primary focus:outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value="not_uploaded">Not Uploaded</option>
              <option value="validating">Validating</option>
              <option value="failed">Validation Failed</option>
              <option value="awaiting_approval">Awaiting Approval</option>
              <option value="approved">Approved</option>
              <option value="error">Processing Error</option>
            </select>
          </div>

          {/* Filter by Insert Format */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-gray-500 font-medium whitespace-nowrap">Format:</span>
            <select
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value)}
              className="h-8 text-xs rounded-md border border-gray-300 bg-white px-2 py-1 text-gray-700 focus:border-primary focus:outline-none max-w-[180px] truncate"
            >
              <option value="ALL">All Formats</option>
              {formatOptions.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Table Body */}
      <div className="w-full overflow-auto max-h-[65vh]">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-3.5 py-3 whitespace-nowrap">Version Name</th>
              <th className="px-3.5 py-3 whitespace-nowrap">Format Name</th>
              <th className="px-3.5 py-3 whitespace-nowrap">Inkjet</th>
              <th className="px-3.5 py-3 whitespace-nowrap">Artwork Status</th>
              <th className="px-3.5 py-3 whitespace-nowrap">Created At</th>
              <th className="px-3.5 py-3 whitespace-nowrap text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && versions.length === 0 && (
              <tr>
                <td colSpan={6} className="py-12 text-center text-sm text-gray-500">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <LoadingSpinner size="lg" />
                    <span>Loading insert versions...</span>
                  </div>
                </td>
              </tr>
            )}

            {!loading && filteredVersions.length === 0 && (
              <tr>
                <td colSpan={6} className="py-12 text-center text-sm text-gray-500">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <Layers className="h-8 w-8 text-gray-400" />
                    <p className="font-medium text-gray-700">
                      {hasActiveFilters ? "No matching versions found" : "No insert versions created yet"}
                    </p>
                    <p className="text-xs text-gray-400">
                      {hasActiveFilters
                        ? "Try clearing search or filters to see more records."
                        : "Click 'Create Version' to set up your first insert version."}
                    </p>
                  </div>
                </td>
              </tr>
            )}

            {filteredVersions.map((item) => {
              const isInkjet = Boolean(item.inkjet_enabled);
              const statusInfo = normalizeArtworkStatus(item);

              return (
                <tr
                  key={item.id}
                  className="border-t border-gray-100 hover:bg-gray-50/60 transition-colors"
                >
                  {/* Version Name */}
                  <td
                    className="px-3.5 py-3 align-middle font-semibold text-gray-900 max-w-[220px] truncate"
                    title={item.version_name}
                  >
                    {item.version_name}
                  </td>

                  {/* Format Name */}
                  <td
                    className="px-3.5 py-3 align-middle text-gray-700 max-w-[160px] truncate"
                    title={item?.format_name || "-"}
                  >
                    {item?.format_name || "-"}
                  </td>

                  {/* Inkjet Enabled */}
                  <td className="px-3.5 py-3 align-middle whitespace-nowrap">
                    {isInkjet ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        Yes
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600 border border-gray-200">
                        No
                      </span>
                    )}
                  </td>

                  {/* Artwork Status */}
                  <td className="px-3.5 py-3 align-middle whitespace-nowrap">
                    <ArtworkStatusBadge statusInfo={statusInfo} />
                  </td>

                  {/* Created At */}
                  <td className="px-3.5 py-3 align-middle text-xs text-gray-500 whitespace-nowrap">
                    {formatDate(item.created_at)}
                  </td>

                  {/* Actions */}
                  <td className="px-3.5 py-3 align-middle text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2 justify-end flex-nowrap">
                      {/* Primary Dynamic Artwork Action */}
                      <PrimaryArtworkActionButton
                        statusKey={statusInfo.key}
                        version={item}
                        onAction={onPrimaryAction}
                      />

                      {/* Edit Version Action (Section D) */}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onEditVersion(item)}
                        className="h-8 px-2.5 text-xs font-medium text-gray-700 hover:text-primary hover:bg-gray-50 border-gray-300 whitespace-nowrap transition-colors"
                        title="Edit version name & inkjet setting"
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1 text-gray-500" />
                        Edit
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Subcomponent: Artwork Status Badge
function ArtworkStatusBadge({
  statusInfo,
}: {
  statusInfo: ReturnType<typeof normalizeArtworkStatus>;
}) {
  switch (statusInfo.key) {
    case "validating":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
          <Loader2 className="h-3 w-3 animate-spin text-amber-600" />
          Validating
        </span>
      );

    case "failed":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">
          <AlertCircle className="h-3 w-3 text-rose-600" />
          Validation Failed
        </span>
      );

    case "awaiting_approval":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200">
          <Clock className="h-3 w-3 text-blue-600" />
          Awaiting Approval
        </span>
      );

    case "approved":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
          <CheckCircle2 className="h-3 w-3 text-emerald-600" />
          Approved
        </span>
      );

    case "error":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-800 border border-red-200">
          <AlertTriangle className="h-3 w-3 text-red-600" />
          Processing Error
        </span>
      );

    case "not_uploaded":
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-700 border border-gray-200">
          Not Uploaded
        </span>
      );
  }
}

// Subcomponent: Primary Artwork Action Button
function PrimaryArtworkActionButton({
  statusKey,
  version,
  onAction,
}: {
  statusKey: string;
  version: InsertVersion;
  onAction: (
    v: InsertVersion,
    a: "upload" | "progress" | "issues" | "review" | "view_approved" | "view_error"
  ) => void;
}) {
  switch (statusKey) {
    case "not_uploaded":
      return (
        <Button
          size="sm"
          variant="outline"
          onClick={() => onAction(version, "upload")}
          className="h-8 px-2.5 text-xs font-semibold text-primary hover:text-primary hover:bg-primary/5 border-primary/30 whitespace-nowrap transition-colors"
        >
          <Upload className="h-3.5 w-3.5 mr-1" />
          Upload Artwork
        </Button>
      );

    case "validating":
      return (
        <Button
          size="sm"
          variant="outline"
          onClick={() => onAction(version, "progress")}
          className="h-8 px-2.5 text-xs font-semibold text-amber-700 hover:text-amber-800 hover:bg-amber-50 border-amber-300 whitespace-nowrap transition-colors"
        >
          <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin text-amber-600" />
          View Progress
        </Button>
      );

    case "failed":
      return (
        <Button
          size="sm"
          variant="outline"
          onClick={() => onAction(version, "issues")}
          className="h-8 px-2.5 text-xs font-semibold text-rose-700 hover:text-rose-800 hover:bg-rose-50 border-rose-300 whitespace-nowrap transition-colors"
        >
          <AlertCircle className="h-3.5 w-3.5 mr-1 text-rose-600" />
          View Issues
        </Button>
      );

    case "awaiting_approval":
      return (
        <Button
          size="sm"
          variant="outline"
          onClick={() => onAction(version, "review")}
          className="h-8 px-2.5 text-xs font-semibold text-blue-700 hover:text-blue-800 hover:bg-blue-50 border-blue-300 whitespace-nowrap transition-colors"
        >
          <FileCheck2 className="h-3.5 w-3.5 mr-1 text-blue-600" />
          Review Artwork
        </Button>
      );

    case "approved":
      return (
        <Button
          size="sm"
          variant="outline"
          onClick={() => onAction(version, "view_approved")}
          className="h-8 px-2.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border-emerald-300 whitespace-nowrap transition-colors"
        >
          <Eye className="h-3.5 w-3.5 mr-1 text-emerald-600" />
          View Artwork
        </Button>
      );

    case "error":
      return (
        <Button
          size="sm"
          variant="outline"
          onClick={() => onAction(version, "view_error")}
          className="h-8 px-2.5 text-xs font-semibold text-red-700 hover:text-red-800 hover:bg-red-50 border-red-300 whitespace-nowrap transition-colors"
        >
          <AlertTriangle className="h-3.5 w-3.5 mr-1 text-red-600" />
          View Error
        </Button>
      );

    default:
      return null;
  }
}
