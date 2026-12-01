import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const PDF_URL_KEYS = [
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

function extractPdfUrlFromPayload(payload: any): string | null {
  if (!payload || typeof payload !== "object") return null;

  const candidates: any[] = [];
  const base = payload?.data ?? payload;
  if (Array.isArray(base)) {
    if (base[0]) candidates.push(base[0]);
  } else if (base && typeof base === "object") {
    candidates.push(base);
    if (base.job) candidates.push(base.job);
    if (base.preflight_job) candidates.push(base.preflight_job);
    if (base.result) candidates.push(base.result);
  }
  if (payload !== base) candidates.push(payload);

  for (const src of candidates) {
    if (!src || typeof src !== "object") continue;
    for (const key of PDF_URL_KEYS) {
      const val = src[key];
      if (typeof val === "string" && val.trim().length > 0) {
        return val.trim();
      }
    }
  }
  return null;
}

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url");
  const jobId = request.nextUrl.searchParams.get("job_id");
  const isDownload = request.nextUrl.searchParams.get("download") === "1";
  const rawFilename = request.nextUrl.searchParams.get("filename") || "artwork.pdf";

  if (!rawUrl && !jobId) {
    return NextResponse.json(
      { error: "Missing url or job_id parameter" },
      { status: 400 }
    );
  }

  const safeFilename =
    rawFilename.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.pdf$/i, "") + ".pdf";

  const apiBase = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
  const token = request.cookies.get("access_token")?.value;

  try {
    let resolvedPdfUrl: string | null = rawUrl;

    // If job_id is provided, resolve the PDF URL from the backend preflight job API server-side
    if (jobId) {
      if (!apiBase) {
        return NextResponse.json(
          { error: "NEXT_PUBLIC_API_URL is not configured" },
          { status: 500 }
        );
      }

      const authHeaders: Record<string, string> = {};
      if (token) {
        authHeaders["Authorization"] = `Bearer ${token}`;
      }

      const jobEndpoint = `${apiBase}/media-buyer/artwork-preflight-jobs?job_id=${encodeURIComponent(jobId)}`;
      const jobRes = await fetch(jobEndpoint, {
        headers: authHeaders,
        cache: "no-store",
      });

      if (!jobRes.ok) {
        return NextResponse.json(
          { error: `Failed to fetch preflight job (HTTP ${jobRes.status})` },
          { status: jobRes.status }
        );
      }

      const contentType = jobRes.headers.get("content-type") || "";
      if (contentType.includes("application/pdf")) {
        const directPdfBuffer = await jobRes.arrayBuffer();
        return new NextResponse(directPdfBuffer, {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": isDownload
              ? `attachment; filename="${safeFilename}"`
              : `inline; filename="${safeFilename}"`,
            "Cache-Control": "private, max-age=300",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }

      const jobJson = await jobRes.json();
      resolvedPdfUrl = extractPdfUrlFromPayload(jobJson);

      // Fallback to fixed-pdf-url endpoint if not present in job response
      if (!resolvedPdfUrl) {
        const fixedEndpoint = `${apiBase}/media-buyer/artwork-preflight-jobs/fixed-pdf-url?job_id=${encodeURIComponent(jobId)}`;
        const fixedRes = await fetch(fixedEndpoint, {
          headers: authHeaders,
          cache: "no-store",
        });
        if (fixedRes.ok) {
          const fixedJson = await fixedRes.json();
          resolvedPdfUrl = extractPdfUrlFromPayload(fixedJson);
        }
      }

      if (!resolvedPdfUrl) {
        return NextResponse.json(
          { error: "No PDF URL found for this preflight job" },
          { status: 404 }
        );
      }
    }

    if (!resolvedPdfUrl) {
      return NextResponse.json({ error: "Invalid PDF URL" }, { status: 400 });
    }

    // Resolve relative URLs against apiBase
    if (resolvedPdfUrl.startsWith("/")) {
      resolvedPdfUrl = `${apiBase}${resolvedPdfUrl}`;
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(resolvedPdfUrl);
      if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
        return NextResponse.json({ error: "Invalid URL protocol" }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
    }

    const headers: Record<string, string> = {};
    if (apiBase && targetUrl.toString().startsWith(apiBase) && token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const upstream = await fetch(targetUrl.toString(), {
      headers,
      cache: "no-store",
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Failed to fetch PDF (HTTP ${upstream.status})` },
        { status: upstream.status }
      );
    }

    const pdfBuffer = await upstream.arrayBuffer();

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": isDownload
          ? `attachment; filename="${safeFilename}"`
          : `inline; filename="${safeFilename}"`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err: any) {
    console.error("PDF preview proxy error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to load PDF preview" },
      { status: 500 }
    );
  }
}
