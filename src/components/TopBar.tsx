import { Upload } from "lucide-react";
import type { AppView } from "../types/story.ts";

interface TopBarProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  onTriggerImport: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: "write", label: "Write" },
  { id: "listen", label: "Listen" },
  { id: "library", label: "Library" },
];

export function TopBar({
  activeView,
  onChangeView,
  onTriggerImport,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200/80 dark:border-slate-800/80 bg-[#F7F8FA]/90 dark:bg-[#0E1116]/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onChangeView("listen")}
          className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 min-h-[44px] flex items-center"
        >
          AI Storyteller
        </button>

        {/* Zone 2: Clean single-line text navigation */}
        <nav
          aria-label="Primary sections"
          className="flex items-center gap-4 sm:gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                aria-current={isActive ? "page" : undefined}
                className={`relative min-h-[44px] px-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? "text-[#2B4C7E] dark:text-[#7DA6E8]"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#2B4C7E] dark:bg-[#7DA6E8]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onTriggerImport}
            className="inline-flex items-center gap-2 min-h-[40px] sm:min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-white bg-[#2B4C7E] hover:bg-[#223E68] dark:bg-[#7DA6E8] dark:text-[#0E1116] dark:hover:bg-[#93B6EC] transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Import .txt</span>
          </button>
        </div>
      </div>
    </header>
  );
}
