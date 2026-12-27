import { useEffect, useState } from 'react';
import { Camera, Moon, Shield, Sun } from 'lucide-react';
import { isInitialAdminRoute } from './utils/sessionUtils';
import { UserCheckInView } from './components/UserCheckInView';
import { AdminPanelView } from './components/AdminPanelView';

function resolveAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.documentElement.dataset.admin === 'true') return true;
  return isInitialAdminRoute(
    window.location.search,
    window.location.pathname,
    window.location.hash,
  );
}

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(resolveAdminRoute);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('livecam_theme') === 'dark';
  });

  useEffect(() => {
    const syncRoute = () => setIsAdminRoute(resolveAdminRoute());
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem('livecam_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F1F5F9]">
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <span className="w-7 h-7 rounded-lg bg-[#0F766E] dark:bg-[#14B8A6] text-white dark:text-[#0B1120] flex items-center justify-center">
              {isAdminRoute ? <Shield className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
            </span>
            <span className="font-semibold text-sm tracking-tight">
              {isAdminRoute ? 'LiveCam Admin' : 'LiveCam Desk'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsDark((v) => !v)}
            aria-label="Toggle light and dark theme"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8">
        {isAdminRoute ? <AdminPanelView /> : <UserCheckInView />}
      </main>
    </div>
  );
}
