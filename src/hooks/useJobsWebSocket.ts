"use client";

import { useEffect, useRef, useState } from "react";
import { getAccessToken } from "@/lib/auth";

export interface JobsWebSocketEvent {
  type: string;
  version_id?: string;
  job_id?: string;
  ready?: boolean;
  [key: string]: any;
}

export interface UseJobsWebSocketOptions {
  /** WebSocket endpoint path, defaults to "/media-buyer/jobs/ws" */
  path?: string;
  /** Enable or disable the connection, defaults to true */
  enabled?: boolean;
  /** Reconnect delay in ms on unexpected close, defaults to 5000 */
  reconnectDelayMs?: number;
  /** Called when the server sends "ready" */
  onReady?: () => void;
  /** Called when the server sends "resync" */
  onResync?: () => void;
  /** Called for domain events such as "artwork.preflight.updated" */
  onEvent?: (event: JobsWebSocketEvent) => void;
}

export interface UseJobsWebSocketReturn {
  wsConnected: boolean;
  wsReady: boolean;
  isRealtimeActive: boolean;
}

/**
 * Builds a WebSocket URL for the given path using NEXT_PUBLIC_WS_URL or NEXT_PUBLIC_API_URL,
 * automatically selecting ws:// for HTTP and wss:// for HTTPS environments.
 */
export function buildWebSocketUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const isHttpsPage =
    typeof window !== "undefined" && window.location.protocol === "https:";

  const explicitWs = process.env.NEXT_PUBLIC_WS_URL;
  if (explicitWs) {
    const base = explicitWs.replace(/\/$/, "");
    return `${base}${normalizedPath}`;
  }

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://35.238.171.88:9090";
  const wsBase = apiBase
    .replace(/^https:\/\//i, "wss://")
    .replace(/^http:\/\//i, isHttpsPage ? "wss://" : "ws://")
    .replace(/\/$/, "");

  return `${wsBase}${normalizedPath}`;
}

/**
 * Reusable WebSocket hook for Media Buyer background job updates.
 * Handles Bearer token authentication, ready/resync/heartbeat/unavailable lifecycle,
 * and automatic reconnection when the connection drops.
 */
export function useJobsWebSocket(
  options: UseJobsWebSocketOptions = {}
): UseJobsWebSocketReturn {
  const {
    path = "/media-buyer/jobs/ws",
    enabled = true,
    reconnectDelayMs = 5000,
    onReady,
    onResync,
    onEvent,
  } = options;

  const [wsConnected, setWsConnected] = useState(false);
  const [wsReady, setWsReady] = useState(false);

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const onResyncRef = useRef(onResync);
  onResyncRef.current = onResync;

  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      setWsConnected(false);
      setWsReady(false);
      return;
    }

    let socket: WebSocket | null = null;
    let reconnectTimer: NodeJS.Timeout | null = null;
    let reconnectAttempts = 0;
    const maxReconnectAttempts = 5;
    let isUnmounted = false;

    const connect = () => {
      if (isUnmounted) return;
      const token = getAccessToken();
      if (!token) {
        setWsConnected(false);
        setWsReady(false);
        return;
      }

      try {
        socket = new WebSocket(buildWebSocketUrl(path));
      } catch (err) {
        console.warn("Failed to create WebSocket connection:", err);
        setWsConnected(false);
        setWsReady(false);
        return;
      }

      socket.addEventListener("open", () => {
        if (isUnmounted || !socket) return;
        const currentToken = getAccessToken();
        if (!currentToken) {
          socket.close();
          return;
        }
        reconnectAttempts = 0;
        setWsConnected(true);
        // Send plain-text Bearer token within 5 seconds
        socket.send(`Bearer ${currentToken}`);
      });

      socket.addEventListener("message", (event) => {
        if (isUnmounted) return;
        let msg: JobsWebSocketEvent;
        try {
          msg =
            typeof event.data === "string"
              ? JSON.parse(event.data)
              : event.data;
        } catch {
          msg = { type: String(event.data || "").trim() };
        }

        const msgType = msg?.type;
        if (msgType === "ready") {
          setWsReady(true);
          onReadyRef.current?.();
        } else if (msgType === "resync") {
          setWsReady(true);
          onResyncRef.current?.();
        } else if (msgType === "heartbeat") {
          if (msg.ready === true) {
            setWsReady(true);
          } else if (msg.ready === false) {
            setWsReady(false);
          }
        } else if (msgType === "unavailable") {
          // Keep socket open for recovery while signaling fallback polling
          setWsReady(false);
        } else if (msgType) {
          setWsReady(true);
          onEventRef.current?.(msg);
        }
      });

      socket.addEventListener("close", (event) => {
        setWsConnected(false);
        setWsReady(false);

        // 1008 Policy Violation indicates authentication failed
        if (event.code === 1008) {
          console.warn(
            "Jobs WebSocket closed: 1008 Policy Violation. Reconnection halted."
          );
          return;
        }

        if (!isUnmounted && getAccessToken() && reconnectAttempts < maxReconnectAttempts) {
          reconnectAttempts += 1;
          const delay = Math.min(reconnectDelayMs * Math.pow(2, reconnectAttempts - 1), 30000);
          reconnectTimer = setTimeout(connect, delay);
        }
      });

      socket.addEventListener("error", () => {
        setWsReady(false);
      });
    };

    connect();

    return () => {
      isUnmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (
        socket &&
        (socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING)
      ) {
        socket.close(1000, "Page unmount");
      }
      setWsConnected(false);
      setWsReady(false);
    };
  }, [path, enabled, reconnectDelayMs]);

  return {
    wsConnected,
    wsReady,
    isRealtimeActive: wsConnected && wsReady,
  };
}
