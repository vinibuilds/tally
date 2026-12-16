// A top-level navigation, not an iframe: browsers partition a framed page's IndexedDB, which
// would hide the data and sign-in the Focus site holds. The site's service worker then serves
// the cached app, so the redirect stays quick. Chrome offers no direct URL override.
const FOCUS_URL = "https://focus-eta-one.vercel.app/";

location.replace(FOCUS_URL);
