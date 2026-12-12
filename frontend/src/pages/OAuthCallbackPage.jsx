import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { completeOAuthPending, exchangeOAuthCode } from '../api/auth';
import { extractApiError } from '../api/errors';
import { AuthLayout } from '../components/auth/AuthLayout';
import { getSocialLogo } from '../components/auth/SocialAuthButtons';
import { AnimatedButton } from '../components/ui/AnimatedButton';
import { GlassInput } from '../components/ui/GlassInput';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Deduplicate single-use OAuth exchange calls across React 18 StrictMode double-mounts.
const inFlightExchangePromises = new Map();

function exchangeCodeOnce(code) {
  if (!inFlightExchangePromises.has(code)) {
    const promise = exchangeOAuthCode(code).finally(() => {
      setTimeout(() => inFlightExchangePromises.delete(code), 5000);
    });
    inFlightExchangePromises.set(code, promise);
  }
  return inFlightExchangePromises.get(code);
}

const PROVIDER_TITLES = {
  google: 'Google',
  facebook: 'Facebook',
  x: 'X',
  microsoft: 'Microsoft',
};

export function OAuthCallbackPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { applyAuthSession, isAuthenticated } = useAuth();

  const code = searchParams.get('code');
  const pendingToken = searchParams.get('pendingToken');
  const providerId = (searchParams.get('provider') || '').toLowerCase();
  const urlError = searchParams.get('error');
  const prefilledName = searchParams.get('name') || '';

  const providerLabel = PROVIDER_TITLES[providerId] || 'Social';
  const ProviderLogo = getSocialLogo(providerId);

  const [status, setStatus] = useState(() => {
    if (urlError) return 'error';
    if (pendingToken) return 'complete-email';
    if (code) return 'exchanging';
    return 'error';
  });
  const [errorMessage, setErrorMessage] = useState(
    urlError || (!code && !pendingToken ? 'Missing authorization response from provider.' : '')
  );
  const [name, setName] = useState(prefilledName);
  const [email, setEmail] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/home', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    if (!code || urlError || pendingToken) {
      return undefined;
    }

    let active = true;
    exchangeCodeOnce(code)
      .then((authData) => {
        if (!active) return;
        applyAuthSession(authData);
        setStatus('success');
        toast.success(`Signed in with ${providerLabel}!`);
        setTimeout(() => {
          navigate('/home', { replace: true });
        }, 250);
      })
      .catch((err) => {
        if (!active) return;
        setStatus('error');
        setErrorMessage(
          extractApiError(err, `Unable to complete ${providerLabel} authentication.`)
        );
      });

    return () => {
      active = false;
    };
  }, [code, urlError, pendingToken, applyAuthSession, navigate, toast, providerLabel]);

  const handleCompleteSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!name.trim()) {
      nextErrors.name = 'Full name is required';
    }
    if (!email.trim() || !EMAIL_REGEX.test(email.trim())) {
      nextErrors.email = 'Please enter a valid email address';
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    setErrorMessage('');
    try {
      const authData = await completeOAuthPending({
        pendingToken,
        name: name.trim(),
        email: email.trim(),
      });
      applyAuthSession(authData);
      toast.success(`Account connected with ${providerLabel}!`);
      navigate('/home', { replace: true });
    } catch (err) {
      const msg = extractApiError(err, 'Unable to complete social account setup.');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      variant="login"
      animatePull={false}
      title={
        status === 'complete-email'
          ? `Finish ${providerLabel} setup`
          : status === 'error'
            ? `${providerLabel} sign-in failed`
            : `Connecting ${providerLabel}`
      }
      subtitle={
        status === 'complete-email'
          ? `${providerLabel} did not share your email address. Enter an email to finish creating your Sabha account.`
          : status === 'error'
            ? 'Your authorization did not complete'
            : 'Verifying your account and opening your Sabha workspace...'
      }
    >
      {status === 'exchanging' && (
        <div className="flex flex-col items-center justify-center space-y-3 py-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-black/10 bg-white/80 shadow-sm">
            {ProviderLogo ? (
              <ProviderLogo className="h-6 w-6" />
            ) : (
              <Loader2 className="h-6 w-6 animate-spin text-[#0B5CFF]" />
            )}
          </div>
          <div className="flex items-center gap-2 text-sm font-medium text-[#15202E]">
            <Loader2 className="h-4 w-4 animate-spin text-[#0B5CFF]" aria-hidden="true" />
            <span>Signing in with {providerLabel}...</span>
          </div>
        </div>
      )}

      {status === 'success' && (
        <div className="flex flex-col items-center justify-center space-y-3 py-6 text-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-600" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#15202E]">
            Connected! Entering Sabha workspace...
          </p>
        </div>
      )}

      {status === 'complete-email' && (
        <form onSubmit={handleCompleteSubmit} noValidate className="space-y-3.5">
          <GlassInput
            id="oauth-complete-name"
            label="Full name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: '' }));
            }}
            placeholder="Your name"
            error={fieldErrors.name}
          />
          <GlassInput
            id="oauth-complete-email"
            label="Email address"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: '' }));
            }}
            placeholder="you@example.com"
            error={fieldErrors.email}
          />
          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-red-300/60 bg-red-50/75 px-3.5 py-2.5 text-sm text-[#D70015]"
            >
              {errorMessage}
            </div>
          )}
          <AnimatedButton
            type="submit"
            variant="primary"
            loading={submitting}
            loadingText="Creating account..."
            className="w-full"
          >
            Continue to Sabha
          </AnimatedButton>
        </form>
      )}

      {status === 'error' && (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-red-300/70 bg-red-50/80 px-3.5 py-3 text-sm text-[#D70015]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <Link
              to="/register"
              className="flex min-h-[40px] items-center justify-center rounded-xl border border-black/15 bg-white/80 px-3 py-2 text-xs font-semibold text-[#15202E] transition hover:bg-white"
            >
              Back to Register
            </Link>
            <Link
              to="/login"
              className="flex min-h-[40px] items-center justify-center rounded-xl bg-[#0B5CFF] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#094EE0]"
            >
              Back to Sign in
            </Link>
          </div>
        </div>
      )}
    </AuthLayout>
  );
}
