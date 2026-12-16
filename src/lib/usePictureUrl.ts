import { useEffect, useState } from "react";

/** An address for a stored picture, valid while the component shows it. */
export function usePictureUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob]);
  return url;
}

/** What this device can show for a task: its pictures, oldest first, with removed ones left out. */
export function livePictures<
  P extends { taskId: string; removedAt: number | null; createdAt: number },
>(all: P[], taskId: string): P[] {
  return all
    .filter((p) => p.taskId === taskId && p.removedAt === null)
    .sort((a, b) => a.createdAt - b.createdAt);
}
