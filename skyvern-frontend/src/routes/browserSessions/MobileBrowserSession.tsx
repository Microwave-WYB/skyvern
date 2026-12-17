/**
 * A browser session on a phone: one thin bar (which session, the page's host,
 * take or hand back control, and a menu for everything else), and the live
 * page in all the space left. The session list and the secondary tabs
 * (recordings, downloads, timeline, runs) open as solid full-screen panels
 * over the stream, which stays connected underneath.
 */
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  DotsHorizontalIcon,
} from "@radix-ui/react-icons";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getClient } from "@/api/AxiosClient";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Toaster } from "@/components/ui/toaster";
import { useCredentialGetter } from "@/hooks/useCredentialGetter";
import { type BrowserSession } from "@/routes/workflows/types/browserSessionTypes";
import { cn } from "@/util/utils";
import { BrowserSessionDownloads } from "./BrowserSessionDownloads";
import {
  BrowserSessionStream,
  type MobileControl,
} from "./BrowserSessionStream";
import { BrowserSessionTimeline } from "./BrowserSessionTimeline";
import { BrowserSessionVideo } from "./BrowserSessionVideo";
import { BrowserSessionWorkflowRuns } from "./BrowserSessionWorkflowRuns";
import { useCloseBrowserSessionMutation } from "./hooks/useCloseBrowserSessionMutation";

type Panel = "sessions" | "recordings" | "downloads" | "timeline" | "runs";

const PANEL_TITLES: Record<Panel, string> = {
  sessions: "Sessions",
  recordings: "Recordings",
  downloads: "Downloads",
  timeline: "Timeline",
  runs: "Runs",
};

/**
 * The on-screen keyboard should shrink the page, not push it up out of view
 * (from amuse's main.tsx): follow the visible area and keep the document from
 * scrolling under it.
 */
function useVisibleHeight(): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const visible = window.visualViewport;
    if (!visible) return;
    const fit = () => {
      if (visible.scale > 1) return; // pinch zoom, not the keyboard
      setHeight(visible.height);
      window.scrollTo(0, 0);
    };
    visible.addEventListener("resize", fit);
    fit();
    return () => visible.removeEventListener("resize", fit);
  }, []);
  return height;
}

function useActiveSessions() {
  const credentialGetter = useCredentialGetter();
  return useQuery<BrowserSession[]>({
    queryKey: ["browser_sessions", "active"],
    queryFn: async () => {
      const client = await getClient(credentialGetter, "sans-api-v1");
      return (await client.get("/browser_sessions")).data;
    },
    refetchInterval: 10_000,
  });
}

const shortId = (id: string) => `…${id.slice(-6)}`;

const hostOf = (url: string) => {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
};

function StatusDot({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "size-2 shrink-0 rounded-full",
        status === "running" ? "bg-emerald-400" : "bg-slate-500",
      )}
    />
  );
}

function MobileBrowserSession({
  browserSession,
}: {
  browserSession: BrowserSession;
}) {
  const navigate = useNavigate();
  const height = useVisibleHeight();
  const [panel, setPanel] = useState<Panel | null>(null);
  const sessionId = browserSession.browser_session_id;
  const closeSession = useCloseBrowserSessionMutation({
    browserSessionId: sessionId,
  });

  useEffect(() => setPanel(null), [sessionId]);

  const header = (control: MobileControl) => (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-800 bg-slate-900 px-2">
      <button
        type="button"
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-slate-800 pl-2.5 pr-2 font-mono text-xs text-slate-200"
        aria-label="Switch session"
        onClick={() => setPanel("sessions")}
      >
        <StatusDot status={browserSession.status} />
        {shortId(sessionId)}
        <ChevronDownIcon className="size-3.5 text-slate-400" />
      </button>
      <div className="min-w-0 flex-1 truncate text-xs text-slate-400">
        {hostOf(control.currentUrl)}
      </div>
      {control.live && (
        <button
          type="button"
          className={cn(
            "h-8 shrink-0 rounded-full px-3 text-xs font-medium",
            control.userIsControlling
              ? "bg-slate-700 text-slate-100"
              : "bg-sky-500 text-white",
          )}
          onClick={() =>
            control.setUserIsControlling(!control.userIsControlling)
          }
        >
          {control.userIsControlling ? "Release" : "Take control"}
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="More"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-slate-200"
          >
            <DotsHorizontalIcon className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40 shadow-sm">
          {(["recordings", "downloads", "timeline", "runs"] as const).map(
            (name) => (
              <DropdownMenuItem key={name} onSelect={() => setPanel(name)}>
                {PANEL_TITLES[name]}
              </DropdownMenuItem>
            ),
          )}
          {browserSession.status === "running" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-red-400"
                onSelect={() => {
                  if (window.confirm("Stop this browser session?")) {
                    closeSession.mutate();
                  }
                }}
              >
                Stop session
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <div
      className="fixed inset-x-0 top-0 flex flex-col overflow-hidden bg-slate-950"
      style={{ height: height ?? "100dvh" }}
    >
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0 flex flex-col">
          {browserSession.browser_address &&
          !browserSession.browser_address_redacted ? (
            <BrowserSessionStream
              key={sessionId}
              browserSessionId={sessionId}
              showControlButtons={true}
              mobileHeader={header}
            />
          ) : (
            <>
              {header({
                live: false,
                userIsControlling: false,
                setUserIsControlling: () => {},
                currentUrl: "",
              })}
              <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-slate-400">
                {browserSession.browser_address_redacted
                  ? "Live view is unavailable with your current permissions."
                  : `This session is ${browserSession.status}; there is no live page.`}
              </div>
            </>
          )}
        </div>
        {panel && (
          <PanelSheet
            title={PANEL_TITLES[panel]}
            onClose={() => setPanel(null)}
          >
            {panel === "sessions" ? (
              <SessionList
                current={sessionId}
                onPick={(id) => {
                  setPanel(null);
                  if (id !== sessionId)
                    navigate(`/browser-session/${id}/stream`);
                }}
              />
            ) : panel === "recordings" ? (
              <BrowserSessionVideo browserSession={browserSession} />
            ) : panel === "downloads" ? (
              <BrowserSessionDownloads />
            ) : panel === "timeline" ? (
              <BrowserSessionTimeline />
            ) : (
              <BrowserSessionWorkflowRuns />
            )}
          </PanelSheet>
        )}
      </div>
      <Toaster />
    </div>
  );
}

function PanelSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-slate-950">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-800 bg-slate-900 px-2">
        <button
          type="button"
          aria-label="Back to the live page"
          className="flex size-8 items-center justify-center rounded-full bg-slate-800 text-slate-200"
          onClick={onClose}
        >
          <ArrowLeftIcon className="size-4" />
        </button>
        <div className="text-sm font-medium text-slate-100">{title}</div>
      </div>
      <div className="relative min-h-0 flex-1 overflow-auto">{children}</div>
    </div>
  );
}

function SessionList({
  current,
  onPick,
}: {
  current: string;
  onPick: (id: string) => void;
}) {
  const sessions = useActiveSessions();
  if (sessions.isLoading) {
    return <div className="p-4 text-sm text-slate-400">Loading sessions…</div>;
  }
  const list = sessions.data ?? [];
  if (list.length === 0) {
    return <div className="p-4 text-sm text-slate-400">No open sessions.</div>;
  }
  return (
    <ul className="divide-y divide-slate-800">
      {list.map((session) => {
        const id = session.browser_session_id;
        const started = session.started_at
          ? new Date(
              session.started_at.endsWith("Z")
                ? session.started_at
                : `${session.started_at}Z`,
            ).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : null;
        return (
          <li key={id}>
            <button
              type="button"
              className="flex w-full items-center gap-3 px-4 py-3 text-left"
              onClick={() => onPick(id)}
            >
              <StatusDot status={session.status} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-sm text-slate-100">
                  {id}
                </div>
                <div className="text-xs text-slate-400">
                  {session.status}
                  {started && ` · started ${started}`}
                  {session.runnable_id && ` · in use by ${session.runnable_id}`}
                </div>
              </div>
              {id === current ? (
                <CheckIcon className="size-4 text-sky-400" />
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export { MobileBrowserSession };
