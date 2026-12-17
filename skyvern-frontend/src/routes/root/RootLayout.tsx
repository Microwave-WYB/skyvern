import { Toaster } from "@/components/ui/toaster";
import { useSidebarStore } from "@/store/SidebarStore";
import { cn } from "@/util/utils";
import { Outlet, useLocation } from "react-router-dom";
import { useIsPhone } from "@/routes/browserSessions/useIsPhone";
import { Header } from "./Header";
import { Sidebar } from "./Sidebar";
import { useDebugStore } from "@/store/useDebugStore";
import { GlobalNotificationListener } from "@/components/GlobalNotificationListener";
import { LLMSetupBanner } from "@/components/LLMSetupBanner";
import { SelfHealApiKeyBanner } from "@/components/SelfHealApiKeyBanner";
import { enable2faNotifications } from "@/util/env.ts";

/** Pages with a phone layout of their own: on a phone they get the whole screen. */
const PHONE_PAGES = ["/browser-sessions", "/browser-profiles"];

function RootLayout() {
  const isPhone = useIsPhone();
  const { pathname } = useLocation();
  const collapsed = useSidebarStore((state) => state.collapsed);
  const embed = new URLSearchParams(window.location.search).get("embed");
  const isEmbedded = embed === "true";
  const debugStore = useDebugStore();

  const horizontalPadding = cn("lg:pl-60", {
    "lg:pl-16": collapsed,
    "lg:pl-4": isEmbedded,
  });

  if (isPhone && PHONE_PAGES.some((page) => pathname.startsWith(page))) {
    return <Outlet />;
  }

  return (
    <>
      {!isEmbedded && <Sidebar />}
      <div className="h-full w-full">
        <div className={horizontalPadding}>
          <SelfHealApiKeyBanner />
          <LLMSetupBanner />
          {enable2faNotifications && <GlobalNotificationListener />}
        </div>
        <Header />
        <main
          className={cn("lg:pb-4", horizontalPadding, {
            "lg:pb-0": debugStore.isDebugMode,
          })}
        >
          <Outlet />
        </main>
      </div>
      <Toaster />
    </>
  );
}

export { RootLayout };
