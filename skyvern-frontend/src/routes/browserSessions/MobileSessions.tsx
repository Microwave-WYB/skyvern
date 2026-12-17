/**
 * Sessions on a phone: the list of open sessions (what each shows, which one
 * is in use), starting a new one at a URL, from a saved browser profile if
 * wanted, and the way to the profiles.
 */
import { CheckIcon, PlusIcon } from "@radix-ui/react-icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { getClient } from "@/api/AxiosClient";
import {
  MobilePage,
  PanelSheet,
  TopBar,
  TopBarTitle,
} from "@/components/mobile/MobileShell";
import { Pill } from "@/components/mobile/Pill";
import { useCredentialGetter } from "@/hooks/useCredentialGetter";
import { type BrowserSession } from "@/routes/workflows/types/browserSessionTypes";
import { useBrowserProfilesQuery } from "@/routes/workflows/hooks/useBrowserProfilesQuery";
import { cn } from "@/util/utils";
import { useCreateBrowserSessionMutation } from "./hooks/useCreateBrowserSessionMutation";
import { hostOf, shortId } from "./mobileSessionText";

/** How long a session started from a phone lives without activity. */
const PHONE_SESSION_TIMEOUT_MINUTES = 60;

export function StatusDot({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "size-2 shrink-0 rounded-full",
        status === "running" ? "bg-emerald-400" : "bg-slate-500",
      )}
    />
  );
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

export function MobileSessionList({
  current,
  onPick,
}: {
  current?: string;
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
        const page = session.current_url ? hostOf(session.current_url) : null;
        return (
          <li key={id}>
            <button
              type="button"
              className="flex w-full items-center gap-3 px-4 py-3 text-left"
              onClick={() => onPick(id)}
            >
              <StatusDot status={session.status} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-slate-100">
                  {session.current_title || page || "No page yet"}
                </div>
                <div className="truncate text-xs text-slate-400">
                  {page && session.current_title && `${page} · `}
                  {session.runnable_id
                    ? `in use by ${session.runnable_id}`
                    : session.status}
                  {" · "}
                  <span className="font-mono">{shortId(id)}</span>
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

/** A new session at a URL, signed in as a saved profile if one is picked. */
export function NewSessionForm({
  initialProfileId = null,
}: {
  initialProfileId?: string | null;
}) {
  const [url, setUrl] = useState("");
  const [profileId, setProfileId] = useState<string | null>(initialProfileId);
  const profiles = useBrowserProfilesQuery();
  const create = useCreateBrowserSessionMutation();
  return (
    <form
      className="flex flex-col gap-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate({
          proxyLocation: null,
          timeout: PHONE_SESSION_TIMEOUT_MINUTES,
          url: url.trim() || null,
          browserProfileId: profileId,
        });
      }}
    >
      <label className="flex flex-col gap-1.5 text-xs text-slate-400">
        Start at
        <input
          type="text"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="example.com (optional)"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="h-11 rounded-lg border border-slate-700 bg-slate-900 px-3 text-base text-slate-100 outline-none focus:border-sky-500"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-xs text-slate-400">
        Signed in as
        <select
          value={profileId ?? ""}
          onChange={(e) => setProfileId(e.target.value || null)}
          className="h-11 rounded-lg border border-slate-700 bg-slate-900 px-3 text-base text-slate-100 outline-none focus:border-sky-500"
        >
          <option value="">No profile (a fresh browser)</option>
          {(profiles.data ?? []).map((profile) => (
            <option
              key={profile.browser_profile_id}
              value={profile.browser_profile_id}
            >
              {profile.name}
            </option>
          ))}
        </select>
      </label>
      <Pill
        type="submit"
        tone="primary"
        className="mt-1 h-11 w-full text-sm"
        disabled={create.isPending}
      >
        {create.isPending ? "Starting…" : "Start session"}
      </Pill>
      <p className="text-xs text-slate-400">
        To keep a sign-in, start without a profile, sign in with Take control,
        then use Save as browser profile in the menu.
      </p>
    </form>
  );
}

/** The phone's home for sessions: what is open, a new one, the profiles. */
export function MobileBrowserSessions() {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  return (
    <MobilePage>
      <TopBar>
        <TopBarTitle>Sessions</TopBarTitle>
        <Pill onClick={() => navigate("/browser-profiles")}>Profiles</Pill>
        <Pill tone="primary" onClick={() => setCreating(true)}>
          <PlusIcon className="size-3.5" />
          New
        </Pill>
      </TopBar>
      <div className="min-h-0 flex-1 overflow-auto">
        <MobileSessionList
          onPick={(id) => navigate(`/browser-session/${id}/stream`)}
        />
      </div>
      {creating && (
        <PanelSheet title="New session" onClose={() => setCreating(false)}>
          <NewSessionForm />
        </PanelSheet>
      )}
    </MobilePage>
  );
}
