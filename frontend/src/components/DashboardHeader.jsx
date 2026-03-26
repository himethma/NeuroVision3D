import React from 'react';
import { useNavigate } from 'react-router-dom';
import Logo from '../assets/Logo.svg';
import LogoText from '../assets/LogoText.svg';

/**
 * Shared Dashboard Header component
 * @param {string} activeTab - 'mri' or 'analysis'
 * @param {function} onTabChange - Optional override for tab switching logic
 * @param {React.ReactNode} rightActions - Buttons/elements for the right side
 */
export default function DashboardHeader({ activeTab, onTabChange, rightActions }) {
  const navigate = useNavigate();

  const handleTabClick = (tab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      navigate(`/dashboard/${tab}`);
    }
  };

  return (
    <header className="relative flex items-center justify-between whitespace-nowrap border-b border-slate-200 bg-white px-6 py-3 shadow-sm shrink-0 z-20">
      {/* Left side: Logo & Title */}
      <div className="flex items-center gap-3 text-slate-900">
        <div className="w-8 h-8 flex items-center justify-center overflow-hidden">
          <img src={Logo} alt="Logo" className="w-full h-full object-contain" />
        </div>
        <div className="h-5">
          <img src={LogoText} alt="NeuroScout AI" className="h-full w-auto object-contain" />
        </div>
      </div>

      {/* Center: Page Toggle (MriViewPage style as requested) */}
      <div className="hidden lg:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="flex bg-slate-100 rounded-lg p-1 border border-slate-200 shadow-inner">
          <button
            className={`px-5 py-1.5 rounded-md text-sm font-semibold transition-all ${
              activeTab === 'mri'
                ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200/50'
            }`}
            onClick={() => handleTabClick('mri')}
          >
            MRI View
          </button>
          <button
            className={`px-5 py-1.5 rounded-md text-sm font-semibold transition-all ${
              activeTab === 'analysis'
                ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200/50'
            }`}
            onClick={() => handleTabClick('analysis')}
          >
            AI Analysis
          </button>
        </div>
      </div>

      {/* Right side: Actions */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary/90 text-white text-sm font-bold rounded-lg shadow-sm transition-all"
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          <span>New Scan</span>
        </button>
        {rightActions}
      </div>
    </header>
  );
}
