import React from 'react';
import { Compass, Cpu, Sun, Moon, Plus, Sparkles, Orbit } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

interface NavbarProps {
  activeTab: 'dashboard' | 'data' | 'analysis' | 'results';
  setActiveTab: (tab: 'dashboard' | 'data' | 'analysis' | 'results') => void;
  onNewAnalysis?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ activeTab, setActiveTab, onNewAnalysis }) => {
  const { theme, effectiveTheme, toggleTheme } = useTheme();

  return (
    <header className="sticky top-0 z-50 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] text-[var(--text-primary)] transition-colors duration-200 shadow-xs">
      {/* Top Luminous Ambient Accent Strip */}
      <div className="h-[2.5px] w-full bg-gradient-to-r from-sky-400 via-indigo-500 via-purple-500 to-rose-500" />

      <div className="max-w-[1560px] mx-auto px-4 sm:px-6 h-13 flex items-center justify-between gap-4">
        
        {/* Brand & System Identifier with Hover Micro-Interactions */}
        <div className="flex items-center gap-3 shrink-0">
          <button 
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-2.5 group cursor-pointer focus:outline-none"
          >
            <div className="relative w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 via-indigo-600 to-purple-600 p-0.5 shadow-md group-hover:shadow-[0_0_16px_rgba(56,189,248,0.5)] transition-all duration-300">
              <div className="w-full h-full rounded-[6px] bg-[var(--surface)] flex items-center justify-center text-sky-500 group-hover:text-indigo-400 transition-colors">
                <Compass className="w-4 h-4 transition-transform duration-500 group-hover:rotate-45" />
              </div>
            </div>
            <div className="flex flex-col text-left">
              <div className="flex items-center gap-1.5">
                <span className="font-['Syne'] font-black text-xs sm:text-sm tracking-tight text-[var(--text-primary)] group-hover:text-sky-500 transition-colors whitespace-nowrap">
                  AI-DRIVEN <span className="text-gradient-quantum">SATELLITE ANALYSIS</span>
                </span>
                <span className="px-1.5 py-0.2 bg-gradient-to-r from-sky-500/15 to-indigo-500/15 border border-sky-500/30 rounded text-[9px] font-mono font-bold text-sky-500">
                  v2.4
                </span>
              </div>
              <span className="hidden sm:inline font-mono text-[9px] text-[var(--text-muted)] tracking-wider uppercase">
                Satellite Imagery Analysis &amp; Change Detection
              </span>
            </div>
          </button>
        </div>

        {/* Center: Colorful Segmented Navigation Switcher */}
        <nav className="flex items-center p-1 bg-[var(--surface-secondary)] border border-[var(--border)] rounded-lg shadow-inner gap-1">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'dashboard'
                ? 'bg-[var(--surface)] text-sky-500 shadow-sm border border-sky-500/30'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <span>Mission Console</span>
          </button>

          <button
            onClick={() => setActiveTab('data')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'data'
                ? 'bg-[var(--surface)] text-indigo-500 shadow-sm border border-indigo-500/30'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <span>Satellite Catalog</span>
          </button>

          <button
            onClick={() => setActiveTab('analysis')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'analysis'
                ? 'bg-[var(--surface)] text-purple-500 shadow-sm border border-purple-500/30'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <span>Analysis Pipeline</span>
          </button>

          <button
            onClick={() => setActiveTab('results')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all duration-200 cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'results'
                ? 'bg-[var(--surface)] text-rose-500 shadow-sm border border-rose-500/30'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <span>Results &amp; GIS Map</span>
          </button>
        </nav>

        {/* Right Zone: System Datum, Theme Toggle & Primary Action */}
        <div className="flex items-center gap-2.5 shrink-0">
          
          {/* Reference Specification Badge */}
          <div className="hidden xl:flex items-center gap-2 px-2.5 py-1 bg-gradient-to-r from-emerald-500/10 via-sky-500/10 to-indigo-500/10 border border-emerald-500/30 rounded-md font-mono text-[10px] text-[var(--text-secondary)]">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">WGS 84</span>
            <span className="text-[var(--border-strong)]">·</span>
            <Cpu className="w-3.5 h-3.5 text-indigo-500" />
            <span className="font-semibold text-indigo-600 dark:text-indigo-400">4-Qubit NISQ</span>
          </div>

          {/* Theme Toggle Button with Hover Rotation */}
          <button
            onClick={toggleTheme}
            title={`Switch to ${effectiveTheme === 'dark' ? 'Light' : 'Dark'} Mode`}
            className="p-2 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all duration-200 hover:scale-105 cursor-pointer shadow-xs"
            aria-label="Toggle visual theme"
          >
            {effectiveTheme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400 hover:rotate-45 transition-transform duration-300" />
            ) : (
              <Moon className="w-4 h-4 text-indigo-500 hover:-rotate-12 transition-transform duration-300" />
            )}
          </button>

          {/* Primary Action Button: Glowing Radiant Gradient */}
          <button
            onClick={() => {
              if (onNewAnalysis) {
                onNewAnalysis();
              } else {
                setActiveTab('data');
              }
            }}
            className="btn-glow-primary px-3.5 py-1.5 text-xs shadow-md"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Launch Run</span>
          </button>
        </div>

      </div>
    </header>
  );
};
