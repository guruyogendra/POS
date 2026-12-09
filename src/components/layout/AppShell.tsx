import { LogOut, Menu, UserRound, X } from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { APP_NAME, APP_SHORT_NAME } from '@/config/app'
import { groupNavItems, visibleNavItems } from '@/config/navigation'
import { ROLE_LABELS } from '@/domain/permissions'
import { useAuth } from '@/features/auth/use-auth'
import { cn } from '@/lib/utils'

import { PreviewBanner } from './PreviewBanner'

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useAuth()
  return (
    <nav className="grid gap-4 p-3" aria-label="Main">
      {groupNavItems(visibleNavItems(can)).map(({ section, items }) => (
        <div key={section ?? 'top'} className="grid gap-1" role="group" aria-label={section ?? undefined}>
          {section && <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{section}</div>}
          {items.map(({ path, label, icon: Icon, planned }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                  isActive && 'bg-sidebar-accent text-sidebar-accent-foreground',
                )
              }
            >
              <Icon className="size-4" aria-hidden />
              <span className="flex-1">{label}</span>
              {planned && <span className="text-[10px] uppercase text-muted-foreground">Soon</span>}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  )
}

export function AppShell() {
  const { profile, isPreview, signOut } = useAuth()
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <div className="flex min-h-svh flex-col bg-background">
      {isPreview && <PreviewBanner />}
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 border-r bg-sidebar md:flex md:flex-col print:hidden">
          <div className="flex h-14 items-center px-5 font-semibold">{APP_SHORT_NAME}</div>
          <Separator />
          <div className="flex-1 overflow-y-auto">
            <SidebarNav />
          </div>
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
            <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-sidebar shadow-lg">
              <div className="flex h-14 items-center justify-between px-4 font-semibold">
                {APP_SHORT_NAME}
                <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)} aria-label="Close menu">
                  <X />
                </Button>
              </div>
              <Separator />
              <div className="flex-1 overflow-y-auto">
                <SidebarNav onNavigate={() => setMobileOpen(false)} />
              </div>
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 items-center gap-3 border-b px-4 print:hidden">
            <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
              <Menu />
            </Button>
            <span className="truncate font-medium md:hidden">{APP_NAME}</span>
            <span className="hidden truncate text-sm text-muted-foreground md:inline">{profile?.organizationName}</span>
            <div className="ml-auto flex items-center gap-3">
              {profile && <Badge variant="secondary">{ROLE_LABELS[profile.role]}</Badge>}
              <Button asChild variant="ghost" size="sm">
                <Link to="/profile">
                  <UserRound />
                  <span className="hidden sm:inline">{profile?.fullName}</span>
                </Link>
              </Button>
              <Button variant="outline" size="sm" onClick={() => void signOut()}>
                <LogOut />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </div>
          </header>
          <main className="flex-1 p-4 md:p-6">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  )
}
