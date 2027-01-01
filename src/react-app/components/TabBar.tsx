import type { KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";

interface TabBarProps<Id extends string> {
  /** Starts the element IDs: `<name>-tab-<id>` for a tab and `<name>-panel-<id>` for its panel. */
  name: string;
  /** What the tabs are for, read out by screen readers. */
  label: string;
  tabs: Array<{ id: Id; label: string; icon: LucideIcon }>;
  active: Id;
  onSelect: (id: Id) => void;
}

/** Row of tabs. Arrow keys, Home and End move between them. */
export function TabBar<Id extends string>({ name, label, tabs, active, onSelect }: TabBarProps<Id>) {
  const handleKeyDown = (e: KeyboardEvent) => {
    const last = tabs.length - 1;
    const index = tabs.findIndex((tab) => tab.id === active);
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index <= 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onSelect(tabs[next].id);
    document.getElementById(`${name}-tab-${tabs[next].id}`)?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className="flex border-b border-slate-800/80 bg-slate-950/80 overflow-x-auto"
    >
      {tabs.map(({ id, label: tabLabel, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`${name}-tab-${id}`}
          aria-selected={active === id}
          aria-controls={active === id ? `${name}-panel-${id}` : undefined}
          tabIndex={active === id ? 0 : -1}
          onClick={() => onSelect(id)}
          className={`flex items-center space-x-2.5 px-6 py-4 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400 ${
            active === id
              ? "border-cyan-500 text-cyan-400 bg-slate-900/90 shadow-sm"
              : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-950/50"
          }`}
        >
          <Icon className="w-4 h-4" />
          <span>{tabLabel}</span>
        </button>
      ))}
    </div>
  );
}
