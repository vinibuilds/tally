/** Where Tally lives. Browser storage does not cross addresses, so the old one only says where to go. */
export const SITE_URL = "https://tallymarks.vercel.app/";
export const OLD_HOSTS: readonly string[] = ["focus-eta-one.vercel.app"];

export const isOldAddress = (hostname: string) => OLD_HOSTS.includes(hostname);
