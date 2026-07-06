'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/theme-toggle';
import { TooltipProvider } from '@/components/ui/tooltip';
import { LayoutDashboard, Notebook } from 'lucide-react';

const dockItems = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/sales-handoff-specialist', label: 'Sales Handoff', icon: Notebook },
];

export function BottomDock() {
  const pathname = usePathname();

  return (
    <div className="fixed bottom-0 inset-x-0 z-50 flex justify-center pb-3 pointer-events-none">
      <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-border/30 bg-background/70 backdrop-blur-2xl px-3 py-2 shadow-[0_8px_32px_rgba(0,0,0,0.3)] supports-backdrop-filter:bg-background/60">
        {dockItems.map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'group relative flex flex-col items-center gap-0.5 px-5 py-2 rounded-xl text-[10px] font-medium transition-all duration-200',
                isActive
                  ? 'text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {/* Active indicator dot */}
              {isActive && (
                <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 size-1 rounded-full bg-primary" />
              )}

              {/* Icon container with hover lift */}
              <span
                className={cn(
                  'flex items-center justify-center size-10 rounded-xl transition-all duration-200',
                  isActive
                    ? 'bg-primary/10 shadow-sm scale-110'
                    : 'group-hover:bg-accent/50 group-hover:scale-110'
                )}
              >
                <Icon className={cn(
                  'size-5 transition-all duration-200',
                  isActive ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground'
                )} />
              </span>

              <span className={cn(
                'mt-0.5 transition-colors duration-200',
                isActive ? 'text-primary font-semibold' : ''
              )}>
                {item.label}
              </span>

              {/* Hover glow */}
              <div className={cn(
                'pointer-events-none absolute inset-0 rounded-xl opacity-0 transition-opacity duration-300',
                'bg-gradient-to-t from-primary/[0.04] to-transparent',
                'group-hover:opacity-100'
              )} />
            </Link>
          );
        })}

        {/* Separator */}
        <div className="mx-1 w-px h-10 bg-border/30" />

        {/* Theme toggle */}
        <TooltipProvider>
          <ThemeToggle />
        </TooltipProvider>
      </div>
    </div>
  );
}
