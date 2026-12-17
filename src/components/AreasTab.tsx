import { moveCategory } from "../lib/repo";
import { AREAS, CATEGORIES, type Settings, type Task } from "../lib/types";
import { useStrings } from "../strings-context";
import { Chip } from "./ui";

export function AreasTab({ tasks, settings }: { tasks: Task[]; settings: Settings }) {
  const t = useStrings();
  const live = tasks.filter((x) => x.deletedAt === null);
  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-3 lg:items-start">
      <p className="text-muted lg:col-span-3">{t.areasTab.intro}</p>
      {AREAS.map((area) => {
        const cats = CATEGORIES.filter((c) => settings.categoryAreas[c] === area);
        return (
          <section key={area} aria-labelledby={`area-${area}`}>
            <h2
              id={`area-${area}`}
              className="mb-2 font-mono text-[11px] font-medium tracking-[0.08em] text-muted uppercase"
            >
              {t.areas[area]}
            </h2>
            {cats.length === 0 && <p className="text-sm text-muted">{t.areasTab.noTasks}</p>}
            <ul className="flex flex-col gap-2">
              {cats.map((c) => {
                const mine = live.filter((x) => x.category === c);
                return (
                  <li key={c} className="row-card p-3">
                    <div className="font-medium text-strong">{t.categories[c]}</div>
                    <div className="text-xs text-muted">
                      {mine.length > 0 ? mine.map((x) => x.title).join(" · ") : t.areasTab.noTasks}
                    </div>
                    <fieldset className="m-0 mt-2 flex min-w-0 flex-wrap gap-2 border-0 p-0">
                      <legend className="sr-only">{t.areasTab.moveTo(t.categories[c])}</legend>
                      {AREAS.map((a) => (
                        <Chip key={a} active={a === area} onClick={() => moveCategory(c, a)}>
                          {t.areas[a]}
                        </Chip>
                      ))}
                    </fieldset>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
