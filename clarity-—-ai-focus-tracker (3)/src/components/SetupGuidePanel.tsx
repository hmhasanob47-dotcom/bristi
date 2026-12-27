import { useEffect, useState } from 'react';
import { Check, Copy, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import { RECOMMENDED_FIRESTORE_RULES } from '../firebase';
import { FIREBASE_CONSOLE_URLS, FIREBASE_PROJECT_ID } from '../utils/firebaseErrors';

interface SetupGuidePanelProps {
  defaultOpen?: boolean;
  forceOpen?: boolean;
}

export function SetupGuidePanel({
  defaultOpen = false,
  forceOpen = false,
}: SetupGuidePanelProps) {
  const [open, setOpen] = useState(defaultOpen || forceOpen);
  const [copiedRules, setCopiedRules] = useState(false);
  const [copiedHost, setCopiedHost] = useState(false);

  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  const handleCopyRules = async () => {
    try {
      await navigator.clipboard.writeText(RECOMMENDED_FIRESTORE_RULES);
      setCopiedRules(true);
      window.setTimeout(() => setCopiedRules(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleCopyHost = async () => {
    if (!currentHost) return;
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedHost(true);
      window.setTimeout(() => setCopiedHost(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
      >
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Firebase setup guide ({FIREBASE_PROJECT_ID})
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Required once: enable Authentication, authorize this domain, and publish Firestore rules.
          </p>
        </div>
        {open ? (
          <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
        )}
      </button>

      {open && (
        <div className="px-5 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-2.5 list-decimal pl-4 leading-relaxed">
            <li>
              Enable <strong>Authentication</strong> (Google and/or Email/Password) in{' '}
              <a
                href={FIREBASE_CONSOLE_URLS.authProviders}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#0F766E] dark:text-[#14B8A6] hover:underline"
              >
                Firebase Console → Auth Providers
                <ExternalLink className="w-3 h-3" />
              </a>
              .
            </li>
            <li>
              Add your app domain under{' '}
              <a
                href={FIREBASE_CONSOLE_URLS.authSettings}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#0F766E] dark:text-[#14B8A6] hover:underline"
              >
                Authentication → Authorized domains
                <ExternalLink className="w-3 h-3" />
              </a>
              {currentHost && (
                <button
                  type="button"
                  onClick={() => void handleCopyHost()}
                  className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  {copiedHost ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  {copiedHost ? 'Copied domain' : `Copy ${currentHost}`}
                </button>
              )}
            </li>
            <li>
              Paste the rules below and click <strong>Publish</strong> in{' '}
              <a
                href={FIREBASE_CONSOLE_URLS.firestoreRules}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#0F766E] dark:text-[#14B8A6] hover:underline"
              >
                Firestore → Rules
                <ExternalLink className="w-3 h-3" />
              </a>
              .
            </li>
          </ol>

          <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-slate-800">
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                firestore.rules
              </span>
              <button
                type="button"
                onClick={() => void handleCopyRules()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium text-[#0F766E] dark:text-[#14B8A6] hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                {copiedRules ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedRules ? 'Copied' : 'Copy rules'}
              </button>
            </div>
            <pre className="p-3 text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto leading-relaxed">
              {RECOMMENDED_FIRESTORE_RULES}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
