import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url");
  const isDownload = request.nextUrl.searchParams.get("download") === "1";
  const rawFilename = request.nextUrl.searchParams.get("filename") || "artwork.pdf";

  if (!rawUrl) {
    return NextResponse.json({ error: "Missing url parameter" }, { status: 400 });
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(rawUrl);
    if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
      return NextResponse.json({ error: "Invalid URL protocol" }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
  }

  const safeFilename =
    rawFilename.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.pdf$/i, "") + ".pdf";

  try {
    const headers: Record<string, string> = {};
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "";

    // Forward auth token only when requesting from our own backend API
    if (apiBase && targetUrl.toString().startsWith(apiBase)) {
      const token = request.cookies.get("access_token")?.value;
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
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
