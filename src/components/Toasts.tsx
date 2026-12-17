import * as Toast from "@radix-ui/react-toast";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { useStrings } from "../strings-context";

interface Item {
  id: number;
  text: string;
  undo: () => void;
}
const Ctx = createContext<(text: string, undo: () => void) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useStrings();
  const [items, setItems] = useState<Item[]>([]);
  const push = useCallback((text: string, undo: () => void) => {
    setItems((xs) => [...xs.slice(-2), { id: Date.now() + Math.random(), text, undo }]);
  }, []);
  return (
    <Ctx.Provider value={push}>
      <Toast.Provider duration={6000} label="Notifications">
        {children}
        {items.map((it) => (
          <Toast.Root
            key={it.id}
            onOpenChange={(open) => !open && setItems((xs) => xs.filter((x) => x.id !== it.id))}
            className="toast flex items-center gap-3 rounded-full border border-line bg-fg py-1 pr-1 pl-5 text-bg shadow-[0_16px_40px_-14px_rgb(0_0_0/45%)]"
          >
            <Toast.Description className="flex-1 text-sm">{it.text}</Toast.Description>
            <Toast.Action altText={t.toast.undo} asChild>
              <button
                type="button"
                onClick={it.undo}
                className="min-h-11 rounded-full px-4 text-sm font-semibold underline"
              >
                {t.toast.undo}
              </button>
            </Toast.Action>
          </Toast.Root>
        ))}
        <Toast.Viewport className="pointer-events-auto fixed inset-x-0 bottom-24 z-[60] lg:bottom-4 mx-auto flex w-full max-w-xl flex-col gap-2 p-4 outline-none" />
      </Toast.Provider>
    </Ctx.Provider>
  );
}
