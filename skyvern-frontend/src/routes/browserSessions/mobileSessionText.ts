/** How a session and its page are named in the phone layout. */
export const shortId = (id: string) => `…${id.slice(-6)}`;

export const hostOf = (url: string) => {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
};
