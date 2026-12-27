import React from 'react';
import { Clock, Download, Images, Send } from 'lucide-react';
import type { AppTab } from '../types';

interface BottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  receivedCount: number;
}

const ITEMS: Array<{
  id: AppTab;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'transfer', label: 'Transfer', icon: Send },
  { id: 'photos', label: 'Photos', icon: Images },
  { id: 'history', label: 'History', icon: Clock },
  { id: 'install', label: 'Install', icon: Download },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  receivedCount,
}) => {
  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
    >
      <div className="grid h-16 grid-cols-4 items-center">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none ${
                isActive ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <span className="relative">
                <Icon className="h-5 w-5" aria-hidden="true" />
                {item.id === 'photos' && receivedCount > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full bg-blue-700 px-1 text-center font-mono text-[10px] font-semibold leading-4 text-white tabular-nums">
                    {receivedCount > 99 ? '99+' : receivedCount}
                  </span>
                )}
              </span>
              <span className="text-[11px] font-medium tracking-tight leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
