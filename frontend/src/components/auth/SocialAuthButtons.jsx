import { useEffect, useState } from 'react';
import { Check, Copy, Loader2, X as CloseIcon } from 'lucide-react';
import { fetchOAuthProviders, getOAuthAuthorizeUrl } from '../../api/auth';
import { useToast } from '../../context/ToastContext';

export function GoogleLogo({ className = 'h-[18px] w-[18px]' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24a7.12 7.12 0 0 1 0-4.48V6.62H1.29a11.98 11.98 0 0 0 0 10.76l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function FacebookLogo({ className = 'h-[18px] w-[18px]' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#1877F2" />
      <path
        fill="#FFFFFF"
        d="M15.12 12.96l.44-2.88h-2.76V8.21c0-.79.38-1.56 1.62-1.56h1.26V4.2s-1.14-.2-2.23-.2c-2.28 0-3.77 1.38-3.77 3.88v2.2H7.15v2.88h2.53v6.95c.51.08 1.03.12 1.56.12s1.05-.04 1.56-.12v-6.95h2.32Z"
      />
    </svg>
  );
}

export function XLogo({ className = 'h-[17px] w-[17px]' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#0F1419"
        d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z"
      />
    </svg>
  );
}

export function MicrosoftLogo({ className = 'h-[18px] w-[18px]' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="2" y="2" width="9.2" height="9.2" rx="1" fill="#F25022" />
      <rect x="12.8" y="2" width="9.2" height="9.2" rx="1" fill="#7FBA00" />
      <rect x="2" y="12.8" width="9.2" height="9.2" rx="1" fill="#00A4EF" />
      <rect x="12.8" y="12.8" width="9.2" height="9.2" rx="1" fill="#FFB900" />
    </svg>
  );
}

const PROVIDERS = [
  { id: 'google', label: 'Google', Logo: GoogleLogo },
  { id: 'facebook', label: 'Facebook', Logo: FacebookLogo },
  { id: 'x', label: 'X', Logo: XLogo },
  { id: 'microsoft', label: 'Microsoft', Logo: MicrosoftLogo },
];

export function getSocialLogo(providerId) {
  const match = PROVIDERS.find((p) => p.id === providerId?.toLowerCase());
  return match ? match.Logo : null;
}

/**
 * Displays Continue with Google, Facebook, X, and Microsoft buttons with crisp vector brand logos
 * wired directly to the backend real-world OAuth 2.0 / OIDC authorization endpoints.
 */
export function SocialAuthButtons({ mode = 'register', disabled = false }) {
  const toast = useToast();
  const [loadingProvider, setLoadingProvider] = useState(null);
  const [providerStatuses, setProviderStatuses] = useState({});
  const [setupInfo, setSetupInfo] = useState(null);
  const [copiedKey, setCopiedKey] = useState(false);

  useEffect(() => {
    let active = true;
    fetchOAuthProviders()
      .then((res) => {
        if (active && res?.providers) {
          setProviderStatuses(res.providers);
        }
      })
      .catch(() => {
        // Silently degrade if offline until click returns explicit error
      });
    return () => {
      active = false;
    };
  }, []);

  const handleContinue = async (provider) => {
    if (disabled || loadingProvider) return;
    setSetupInfo(null);
    setLoadingProvider(provider.id);

    try {
      const res = await getOAuthAuthorizeUrl(provider.id);
      if (res?.authorizationUrl) {
        window.location.assign(res.authorizationUrl);
        return;
      }
      toast.error(`Unable to start ${provider.label} sign-in.`);
      setLoadingProvider(null);
    } catch (err) {
      const status = err?.response?.status;
      const data = err?.response?.data;
      if (status === 503 && data) {
        setSetupInfo({
          displayName: data.displayName || provider.label,
          callbackUrl:
            data.callbackUrl ||
            providerStatuses?.[provider.id]?.callbackUrl ||
            `http://localhost:8080/api/auth/oauth/callback/${provider.id}`,
          requiredEnvKeys: data.requiredEnvKeys || [],
          message: data.message,
        });
        toast.info(`${provider.label} requires OAuth credentials in .env first.`);
      } else {
        const msg =
          data?.message ||
          err?.message ||
          `Unable to reach ${provider.label} sign-in service.`;
        toast.error(msg);
      }
      setLoadingProvider(null);
    }
  };

  const handleCopyCallback = async () => {
    if (!setupInfo?.callbackUrl) return;
    try {
      await navigator.clipboard.writeText(setupInfo.callbackUrl);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const dividerLabel = mode === 'login' ? 'Or sign in with' : 'Or continue with';

  return (
    <div className="za-stagger-4 mt-4 pt-1">
      <div className="relative mb-3.5 flex items-center justify-center">
        <div className="absolute inset-x-0 top-1/2 border-t border-[#0F172A]/10" aria-hidden="true" />
        <span className="za-readable-text relative rounded-full border border-[#0F172A]/8 bg-white/95 px-3 py-0.5 text-[11px] font-semibold tracking-wide text-[#475569] shadow-2xs backdrop-blur-sm">
          {dividerLabel}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
        {PROVIDERS.map((provider) => {
          const isLoading = loadingProvider === provider.id;
          const Logo = provider.Logo;

          return (
            <button
              key={provider.id}
              type="button"
              disabled={disabled || Boolean(loadingProvider)}
              onClick={() => handleContinue(provider)}
              aria-label={`Continue with ${provider.label}`}
              title={provider.label}
              className="za-focus-ring flex h-11 w-12 items-center justify-center rounded-2xl border border-[#0F172A]/12 bg-white/95 shadow-xs backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[#0B5CFF]/35 hover:bg-white hover:shadow-[0_8px_20px_-8px_rgba(15,23,42,0.18)] active:translate-y-0 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100 sm:h-12 sm:w-14"
            >
              {isLoading ? (
                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#0B5CFF]" aria-hidden="true" />
              ) : (
                <Logo className="h-5 w-5 shrink-0 sm:h-[22px] sm:w-[22px]" />
              )}
            </button>
          );
        })}
      </div>

      {setupInfo && (
        <div
          role="status"
          className="mt-3 rounded-xl border border-amber-300/80 bg-amber-50/90 p-3 text-left text-xs text-amber-950 shadow-sm backdrop-blur-sm"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold text-amber-900">
              Enable {setupInfo.displayName} OAuth in <code className="font-mono">.env</code>
            </p>
            <button
              type="button"
              onClick={() => setSetupInfo(null)}
              aria-label="Dismiss OAuth setup details"
              className="rounded p-0.5 text-amber-700 hover:bg-amber-200/50"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-amber-900/90">
            Add <code className="rounded bg-white/80 px-1 py-0.5 font-mono text-[10.5px]">{setupInfo.requiredEnvKeys.join(' & ')}</code> to{' '}
            <code className="font-mono text-[10.5px]">.env</code> and set this Authorized Redirect URI in your {setupInfo.displayName} app:
          </p>
          <div className="mt-1.5 flex items-center justify-between gap-1.5 rounded-lg border border-amber-300/70 bg-white/85 px-2 py-1.5">
            <code className="truncate font-mono text-[10.5px] text-[#15202E]">
              {setupInfo.callbackUrl}
            </code>
            <button
              type="button"
              onClick={handleCopyCallback}
              className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-200"
            >
              {copiedKey ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedKey ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
