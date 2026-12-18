/**
 * A browser session on a phone: one thin bar (which session, the page's host,
 * take or hand back control, and a menu for everything else), and the live
 * page in all the space left. The session list, opening a URL, saving the
 * session's sign-ins as a browser profile and the secondary tabs (recordings,
 * downloads, timeline, runs) open as solid full-screen panels over the stream,
 * which stays connected underneath.
 */
import { ChevronDownIcon, DotsHorizontalIcon } from "@radix-ui/react-icons";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  MobilePage,
  OneFieldForm,
  PanelSheet,
  TopBar,
} from "@/components/mobile/MobileShell";
import { MenuContent } from "@/components/mobile/MenuContent";
import { Pill, PillLabel } from "@/components/mobile/Pill";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type StartBackgroundCreateInput } from "@/routes/browserProfiles/hooks/useBackgroundBrowserProfileCreate";
import { type BrowserSession } from "@/routes/workflows/types/browserSessionTypes";
import { BrowserSessionDownloads } from "./BrowserSessionDownloads";
import {
  BrowserSessionStream,
  type MobileControl,
} from "./BrowserSessionStream";
import { BrowserSessionTimeline } from "./BrowserSessionTimeline";
import { BrowserSessionVideo } from "./BrowserSessionVideo";
import { BrowserSessionWorkflowRuns } from "./BrowserSessionWorkflowRuns";
import { useCloseBrowserSessionMutation } from "./hooks/useCloseBrowserSessionMutation";
import { MobileSessionList, StatusDot } from "./MobileSessions";
import { hostOf, shortId } from "./mobileSessionText";

type Panel =
  | "sessions"
  | "open-url"
  | "save-profile"
  | "recordings"
  | "downloads"
  | "timeline"
  | "runs";

const PANEL_TITLES: Record<Panel, string> = {
  sessions: "Sessions",
  "open-url": "Open URL",
  "save-profile": "Save as browser profile",
  recordings: "Recordings",
  downloads: "Downloads",
  timeline: "Timeline",
  runs: "Runs",
};

const SECONDARY = ["recordings", "downloads", "timeline", "runs"] as const;

const NO_CONTROL: MobileControl = {
  live: false,
  userIsControlling: false,
  setUserIsControlling: () => {},
  inputReady: false,
  currentUrl: "",
  navigate: () => {},
};

function MobileBrowserSession({
  browserSession,
  startBackgroundCreate,
}: {
  browserSession: BrowserSession;
  /** the page's own background profile creation, which outlives this view */
  startBackgroundCreate: (input: StartBackgroundCreateInput) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [panel, setPanel] = useState<Panel | null>(null);
  /** a URL to open once this viewer holds control (the server drops a watcher's navigation) */
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const sessionId = browserSession.browser_session_id;
  const running = browserSession.status === "running";
  const closeSession = useCloseBrowserSessionMutation({
    browserSessionId: sessionId,
  });

  useEffect(() => {
    setPanel(null);
    setPendingUrl(null);
  }, [sessionId]);

  const header = (control: MobileControl) => (
    <TopBar>
      <PendingNavigation
        control={control}
        url={pendingUrl}
        onSent={() => setPendingUrl(null)}
      />
      <Pill
        aria-label="Switch session"
        className="pl-2.5 pr-2 font-mono font-normal"
        onClick={() => setPanel("sessions")}
      >
        <StatusDot status={browserSession.status} />
        <PillLabel>{shortId(sessionId)}</PillLabel>
        <ChevronDownIcon className="size-3.5 text-muted-foreground" />
      </Pill>
      <div className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
        {hostOf(control.currentUrl)}
      </div>
      {control.live && (
        <Pill
          tone={control.userIsControlling ? "quiet" : "primary"}
          onClick={() =>
            control.setUserIsControlling(!control.userIsControlling)
          }
        >
          {control.userIsControlling ? "Release" : "Take control"}
        </Pill>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Pill round aria-label="More">
            <DotsHorizontalIcon className="size-4" />
          </Pill>
        </DropdownMenuTrigger>
        <MenuContent>
          {control.live && (
            <DropdownMenuItem onSelect={() => setPanel("open-url")}>
              Open URL…
            </DropdownMenuItem>
          )}
          {running && (
            <DropdownMenuItem onSelect={() => setPanel("save-profile")}>
              Save as browser profile…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => navigate("/browser-profiles")}>
            Browser profiles
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {SECONDARY.map((name) => (
            <DropdownMenuItem key={name} onSelect={() => setPanel(name)}>
              {PANEL_TITLES[name]}
            </DropdownMenuItem>
          ))}
          {running && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive-text"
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
        </MenuContent>
      </DropdownMenu>
      {panel === "open-url" && (
        <PanelSheet title={PANEL_TITLES[panel]} onClose={() => setPanel(null)}>
          <OneFieldForm
            label="URL"
            inputMode="url"
            placeholder="example.com"
            initial={
              control.currentUrl === "about:blank" ? "" : control.currentUrl
            }
            submit="Open"
            note="Opening a page takes control of the browser."
            onSubmit={(url) => {
              setPanel(null);
              setPendingUrl(url);
              if (!control.userIsControlling)
                control.setUserIsControlling(true);
            }}
          />
        </PanelSheet>
      )}
    </TopBar>
  );

  return (
    <MobilePage>
      <div className="relative flex min-h-0 flex-1 flex-col">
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
            {header(NO_CONTROL)}
            <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
              {browserSession.browser_address_redacted
                ? "Live view is unavailable with your current permissions."
                : `This session is ${browserSession.status}; there is no live page.`}
            </div>
          </>
        )}
      </div>
      {panel === "save-profile" && (
        <PanelSheet title={PANEL_TITLES[panel]} onClose={() => setPanel(null)}>
          <OneFieldForm
            label="Profile name"
            placeholder="UCSD"
            submit="Save and close session"
            note="Saving closes this session. Its sign-ins (cookies and site storage) become a profile that new sessions can start from."
            onSubmit={(name) => {
              void startBackgroundCreate({
                browserSessionId: sessionId,
                name,
                isSessionRunning: true,
              });
              navigate("/browser-profiles");
            }}
          />
        </PanelSheet>
      )}
      {panel && panel !== "open-url" && panel !== "save-profile" && (
        <PanelSheet title={PANEL_TITLES[panel]} onClose={() => setPanel(null)}>
          {panel === "sessions" ? (
            <MobileSessionList
              current={sessionId}
              onPick={(id) => {
                setPanel(null);
                if (id !== sessionId) navigate(`/browser-session/${id}/stream`);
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
    </MobilePage>
  );
}

/** Sends a navigation once this viewer holds control and its channel is open. */
function PendingNavigation({
  control,
  url,
  onSent,
}: {
  control: MobileControl;
  url: string | null;
  onSent: () => void;
}) {
  const ready = url !== null && control.userIsControlling && control.inputReady;
  useEffect(() => {
    if (!ready || url === null) return;
    // after a beat, so the take-control this commit sends goes first
    const timer = setTimeout(() => {
      control.navigate(url);
      onSent();
    }, 0);
    return () => clearTimeout(timer);
  }, [ready, url, control, onSent]);
  return null;
}

export { MobileBrowserSession };
