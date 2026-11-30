"use client";

import { useMemo } from "react";
import { type InsertVersion, normalizeArtworkStatus } from "@/api/mediaBuyer";
import { Layers, Loader2, FileCheck, CheckCircle2 } from "lucide-react";

interface InsertVersionSummaryCardsProps {
  versions: InsertVersion[];
  loading?: boolean;
}

export function InsertVersionSummaryCards({
  versions,
  loading = false,
}: InsertVersionSummaryCardsProps) {
  const summary = useMemo(() => {
    let validatingCount = 0;
    let awaitingApprovalCount = 0;
    let approvedCount = 0;

    versions.forEach((v) => {
      const statusInfo = normalizeArtworkStatus(v);
      if (statusInfo.key === "validating") {
        validatingCount++;
      } else if (statusInfo.key === "awaiting_approval") {
        awaitingApprovalCount++;
      } else if (statusInfo.key === "approved") {
        approvedCount++;
      }
    });

    return {
      total: versions.length,
      validating: validatingCount,
      awaitingApproval: awaitingApprovalCount,
      approved: approvedCount,
    };
  }, [versions]);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* 1. Total Versions */}
      <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-xs flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Total Versions
          </p>
          <h3 className="text-2xl font-bold text-gray-900 mt-1">
            {loading ? "—" : summary.total}
          </h3>
        </div>
        <div className="w-11 h-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
          <Layers className="w-6 h-6" />
        </div>
      </div>

      {/* 2. Validating */}
      <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-xs flex items-center justify-between">
        <div>
          <div className="flex items-center gap-1.5">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Validating
            </p>
            {summary.validating > 0 && (
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
              </span>
            )}
          </div>
          <h3 className="text-2xl font-bold text-gray-900 mt-1">
            {loading ? "—" : summary.validating}
          </h3>
        </div>
        <div className="w-11 h-11 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
          <Loader2 className={`w-6 h-6 ${summary.validating > 0 ? "animate-spin" : ""}`} />
        </div>
      </div>

      {/* 3. Awaiting Approval */}
      <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-xs flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Awaiting Approval
          </p>
          <h3 className="text-2xl font-bold text-gray-900 mt-1">
            {loading ? "—" : summary.awaitingApproval}
          </h3>
        </div>
        <div className="w-11 h-11 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
          <FileCheck className="w-6 h-6" />
        </div>
      </div>

      {/* 4. Approved */}
      <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-xs flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Approved
          </p>
          <h3 className="text-2xl font-bold text-gray-900 mt-1">
            {loading ? "—" : summary.approved}
          </h3>
        </div>
        <div className="w-11 h-11 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
          <CheckCircle2 className="w-6 h-6" />
        </div>
      </div>
    </div>
  );
}
