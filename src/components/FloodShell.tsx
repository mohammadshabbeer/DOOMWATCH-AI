import React, { useState } from 'react';
import {
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Sun,
  Waves,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { DataMode, FloodRegionPreset } from '../types/flood';
import { RegionSelectorModal } from './RegionSelectorModal';

export type FloodView =
  | 'command'
  | 'prediction'
  | 'monitoring'
  | 'satellite'
  | 'map'
  | 'impact'
  | 'alerts'
  | 'response'
  | 'history'
  | 'reports';

interface FloodShellProps {
  activeView: FloodView;
  onNavigate: (view: FloodView) => void;
  dataMode: DataMode;
  onDataModeChange: (mode: DataMode) => void;
  regions: FloodRegionPreset[];
  selectedRegion: FloodRegionPreset;
  onSelectRegion: (region: FloodRegionPreset) => void;
  onCustomRegionSaved: (region: FloodRegionPreset) => void;
  openAlertsCount: number;
  analysesCount: number;
  children: React.ReactNode;
}

const PRIMARY_NAV: Array<{ id: FloodView; label: string }> = [
  { id: 'command', label: 'Command Centre' },
  { id: 'prediction', label: 'Prediction' },
  { id: 'monitoring', label: 'Monitoring' },
  { id: 'satellite', label: 'Satellite Intelligence' },
  { id: 'impact', label: 'Impact Assessment' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'reports', label: 'Reports' },
];

const SECONDARY_NAV: Array<{ id: FloodView; label: string }> = [
  { id: 'map', label: 'Full Map' },
  { id: 'response', label: 'Emergency Response' },
  { id: 'history', label: 'Historical Analysis' },
];

export const FloodShell: React.FC<FloodShellProps> = ({
  activeView,
  onNavigate,
  dataMode,
  onDataModeChange,
  regions,
  selectedRegion,
  onSelectRegion,
  onCustomRegionSaved,
  openAlertsCount,
  children,
}) => {
  const { effectiveTheme, toggleTheme } = useTheme();
  const { user, signInWithGoogle, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [regionModalOpen, setRegionModalOpen] = useState(false);

  const handleNav = (id: FloodView) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--text-primary)] flex flex-col">
      {/* CLEAN COMPACT TOP NAVIGATION BAR */}
      <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md flex items-center justify-between gap-4">
        {/* Zone 1: Brand Wordmark */}
        <button
          onClick={() => handleNav('command')}
          className="flex items-center gap-2 shrink-0 cursor-pointer whitespace-nowrap"
        >
          <span className="w-7 h-7 rounded-md bg-[#0d3b2e] border border-[#22C55E]/40 flex items-center justify-center shrink-0">
            <Waves className="w-4 h-4 text-[#06B6D4]" />
          </span>
          <span className="font-display font-bold text-sm tracking-wide text-[var(--text-primary)]">
            DOOMWATCH <span className="text-[#22C55E]">AI</span>
          </span>
        </button>

        {/* Zone 2: Primary Compact Navigation (7 Core Links) */}
        <nav
          aria-label="Primary Navigation"
          className="hidden xl:flex items-center gap-1 overflow-x-auto"
        >
          {PRIMARY_NAV.map((item) => {
            const active =
              activeView === item.id ||
              (item.id === 'command' && activeView === 'map') ||
              (item.id === 'impact' && activeView === 'response') ||
              (item.id === 'reports' && activeView === 'history');
            return (
              <button
                key={item.id}
                onClick={() => handleNav(item.id)}
                className={`px-3 py-1.5 rounded-md text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'text-white bg-[#0d3b2e]/90'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'alerts' && openAlertsCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-[#F97316] font-semibold">
                    {openAlertsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Minimal Utility Controls (Region on subpages, Theme, Optional Admin, Mobile Menu) */}
        <div className="flex items-center gap-2 shrink-0">
          {activeView !== 'command' && (
            <button
              onClick={() => setRegionModalOpen(true)}
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] max-w-[190px] cursor-pointer"
              title="Switch Geographical Region"
            >
              <MapPin className="w-3.5 h-3.5 text-[#06B6D4] shrink-0" />
              <span className="truncate">{selectedRegion.code}</span>
            </button>
          )}

          <button
            onClick={toggleTheme}
            title={effectiveTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            className="p-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {effectiveTheme === 'dark' ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
          </button>

          {user ? (
            <button
              onClick={logout}
              title={`Admin signed in (${user.email || 'Staff'}) — click to sign out`}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#22C55E]/35 bg-[#0d3b2e]/50 text-[11px] font-mono text-[#22C55E] cursor-pointer whitespace-nowrap"
            >
              <span>Admin</span>
              <LogOut className="w-3 h-3" />
            </button>
          ) : (
            <button
              onClick={signInWithGoogle}
              title="Optional Admin Sign In for publishing official alerts and server records"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-3 h-3" />
              <span>Admin</span>
            </button>
          )}

          <button
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="xl:hidden p-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--text-primary)] cursor-pointer"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* SUB-NAVIGATION STRIP FOR SECONDARY ANALYTICS PAGES (keeps History & Response 1 click away without crowding top nav) */}
      {activeView !== 'command' && activeView !== 'map' && (
        <div className="px-4 sm:px-6 py-2 border-b border-[var(--border)] bg-[var(--background)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-[var(--text-muted)]">
            <span className="font-medium text-[var(--text-primary)]">{selectedRegion.name}</span>
            <span aria-hidden="true">·</span>
            <span>{dataMode === 'live' ? 'Live Feed' : 'Demonstration Study'}</span>
            <button
              onClick={() => onDataModeChange(dataMode === 'live' ? 'demo' : 'live')}
              className="text-[#06B6D4] hover:underline cursor-pointer"
            >
              Switch to {dataMode === 'live' ? 'Demo' : 'Live'}
            </button>
          </div>
          <div className="flex items-center gap-3">
            {SECONDARY_NAV.map((sec) => (
              <button
                key={sec.id}
                onClick={() => handleNav(sec.id)}
                className={`text-xs transition-colors cursor-pointer whitespace-nowrap ${
                  activeView === sec.id
                    ? 'text-[#22C55E] font-semibold'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {sec.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* RESPONSIVE DRAWER MENU (for screens < xl) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 xl:hidden flex justify-end">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-[280px] max-w-[85vw] h-full bg-[var(--surface)] border-l border-[var(--border)] z-10 flex flex-col">
            <div className="px-4 h-14 border-b border-[var(--border)] flex items-center justify-between">
              <span className="font-display font-semibold text-sm">Navigation</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[var(--text-muted)] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              <div className="space-y-1">
                {PRIMARY_NAV.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium cursor-pointer ${
                      activeView === item.id
                        ? 'bg-[#0d3b2e] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.id === 'alerts' && openAlertsCount > 0 && (
                      <span className="font-mono text-xs text-[#F97316]">{openAlertsCount}</span>
                    )}
                  </button>
                ))}
              </div>

              <div className="pt-3 border-t border-[var(--border)] space-y-1">
                <div className="px-3 pb-1 text-[11px] text-[var(--text-muted)]">Tools & Archive</div>
                {SECONDARY_NAV.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => handleNav(item.id)}
                    className={`w-full text-left px-3 py-2 rounded-md text-xs font-medium cursor-pointer ${
                      activeView === item.id
                        ? 'bg-[#0d3b2e] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 border-t border-[var(--border)] space-y-2 text-xs">
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  setRegionModalOpen(true);
                }}
                className="w-full dw-btn-secondary py-2 px-3 justify-between"
              >
                <span className="truncate">{selectedRegion.name}</span>
                <MapPin className="w-3.5 h-3.5 text-[#06B6D4] shrink-0" />
              </button>

              {user ? (
                <button onClick={logout} className="w-full dw-btn-secondary py-2 px-3">
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Admin Sign Out</span>
                </button>
              ) : (
                <button onClick={signInWithGoogle} className="w-full dw-btn-secondary py-2 px-3">
                  <LogIn className="w-3.5 h-3.5 text-[#22C55E]" />
                  <span>Admin Sign In (Optional)</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MAIN CONTENT VIEWPORT */}
      <main className="flex-1 min-w-0">{children}</main>

      <RegionSelectorModal
        open={regionModalOpen}
        onClose={() => setRegionModalOpen(false)}
        regions={regions}
        selectedRegion={selectedRegion}
        onSelectRegion={onSelectRegion}
        onCustomRegionSaved={onCustomRegionSaved}
      />
    </div>
  );
};
