/**
 * Browser profiles on a phone: the saved sign-ins, newest first, each one able
 * to start a session already signed in, be renamed or be deleted. A profile
 * being saved from a session shows at the top until it lands.
 */
import { DotsHorizontalIcon, ReloadIcon } from "@radix-ui/react-icons";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { type BrowserProfileApiResponse } from "@/api/types";
import {
  BackPill,
  MobilePage,
  OneFieldForm,
  PanelSheet,
  TopBar,
  TopBarTitle,
} from "@/components/mobile/MobileShell";
import { MenuContent } from "@/components/mobile/MenuContent";
import { Pill } from "@/components/mobile/Pill";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NewSessionForm } from "@/routes/browserSessions/MobileSessions";
import { useBrowserProfilesQuery } from "@/routes/workflows/hooks/useBrowserProfilesQuery";
import { useBrowserProfileCreateStore } from "@/store/useBrowserProfileCreateStore";
import {
  useDeleteBrowserProfileMutation,
  useUpdateBrowserProfileMutation,
} from "./hooks/useBrowserProfileMutations";

type Panel =
  | { kind: "rename"; profile: BrowserProfileApiResponse }
  | { kind: "session"; profile: BrowserProfileApiResponse };

const created = (at: string) =>
  new Date(at.endsWith("Z") || at.includes("+") ? at : `${at}Z`).toLocaleString(
    [],
    { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  );

export function MobileBrowserProfiles() {
  const navigate = useNavigate();
  const profiles = useBrowserProfilesQuery();
  const saving = useBrowserProfileCreateStore((state) => state.active);
  const rename = useUpdateBrowserProfileMutation();
  const remove = useDeleteBrowserProfileMutation();
  const [panel, setPanel] = useState<Panel | null>(null);
  const list = [...(profiles.data ?? [])].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );

  return (
    <MobilePage>
      <TopBar>
        <BackPill
          label="Sessions"
          onClick={() => navigate("/browser-sessions")}
        />
        <TopBarTitle>Browser profiles</TopBarTitle>
      </TopBar>
      <div className="min-h-0 flex-1 overflow-auto">
        <ul className="divide-y divide-border">
          {saving && (
            <li className="flex items-center gap-3 px-4 py-3">
              <ReloadIcon className="size-4 shrink-0 animate-spin text-sky-400" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-foreground">
                  {saving.name}
                </div>
                <div className="text-xs text-muted-foreground">
                  Saving from {saving.browserSessionId.slice(-6)} ·{" "}
                  {saving.phase === "closing"
                    ? "closing the session"
                    : "capturing sign-ins"}
                </div>
              </div>
            </li>
          )}
          {list.map((profile) => (
            <li
              key={profile.browser_profile_id}
              className="flex items-center gap-3 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-foreground">
                  {profile.name}
                </div>
                <div className="text-xs text-muted-foreground">
                  Created {created(profile.created_at)}
                </div>
              </div>
              <Pill
                onClick={() => setPanel({ kind: "session", profile })}
                aria-label={`New session as ${profile.name}`}
              >
                Open
              </Pill>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Pill round aria-label={`More for ${profile.name}`}>
                    <DotsHorizontalIcon className="size-4" />
                  </Pill>
                </DropdownMenuTrigger>
                <MenuContent>
                  <DropdownMenuItem
                    onSelect={() => setPanel({ kind: "rename", profile })}
                  >
                    Rename…
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive-text"
                    onSelect={() => {
                      if (window.confirm(`Delete the profile ${profile.name}?`))
                        remove.mutate(profile.browser_profile_id);
                    }}
                  >
                    Delete
                  </DropdownMenuItem>
                </MenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
        {!profiles.isLoading && list.length === 0 && !saving && (
          <p className="p-4 text-sm text-muted-foreground">
            No profiles yet. Start a session, sign in with Take control, then
            use Save as browser profile in its menu.
          </p>
        )}
      </div>
      {panel?.kind === "rename" && (
        <PanelSheet title="Rename profile" onClose={() => setPanel(null)}>
          <OneFieldForm
            label="Profile name"
            initial={panel.profile.name}
            submit="Rename"
            onSubmit={(name) => {
              rename.mutate({
                profileId: panel.profile.browser_profile_id,
                name,
              });
              setPanel(null);
            }}
          />
        </PanelSheet>
      )}
      {panel?.kind === "session" && (
        <PanelSheet
          title={`New session as ${panel.profile.name}`}
          onClose={() => setPanel(null)}
        >
          <NewSessionForm initialProfileId={panel.profile.browser_profile_id} />
        </PanelSheet>
      )}
    </MobilePage>
  );
}
