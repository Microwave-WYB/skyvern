import { useEffect, useState } from "react";

/** Phones in portrait, and narrow windows, get the phone layout of the session page. */
const PHONE_QUERY = "(max-width: 767px)";

function useIsPhone(): boolean {
  const [phone, setPhone] = useState(
    () => window.matchMedia(PHONE_QUERY).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(PHONE_QUERY);
    const changed = () => setPhone(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  return phone;
}

export { useIsPhone };
