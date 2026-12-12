import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { resendRegistrationOtp, verifyRegistrationOtp } from '../api/auth';
import { extractApiError, extractFieldErrors } from '../api/errors';
import { AuthLayout } from '../components/auth/AuthLayout';
import { SocialAuthButtons } from '../components/auth/SocialAuthButtons';
import { AnimatedButton } from '../components/ui/AnimatedButton';
import { GlassInput } from '../components/ui/GlassInput';
import { PasswordInput } from '../components/ui/PasswordInput';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function RegisterPage() {
  const { register, login, isAuthenticated } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState('form'); // 'form' | 'otp'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [createdSuccess, setCreatedSuccess] = useState(false);
  const [shakeCard, setShakeCard] = useState(false);

  const justRegisteredRef = useRef(false);
  const shakeTimerRef = useRef(null);
  const navTimerRef = useRef(null);

  useEffect(() => {
    if (isAuthenticated && !justRegisteredRef.current) {
      navigate('/home', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current) {
        clearTimeout(shakeTimerRef.current);
      }
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  const triggerShake = useCallback(() => {
    setShakeCard(false);
    if (shakeTimerRef.current) {
      clearTimeout(shakeTimerRef.current);
    }
    window.requestAnimationFrame(() => {
      setShakeCard(true);
      shakeTimerRef.current = setTimeout(() => {
        setShakeCard(false);
      }, 420);
    });
  }, []);

  const validate = () => {
    const errors = {};
    if (!name.trim()) {
      errors.name = 'Full name is required';
    } else if (name.trim().length > 100) {
      errors.name = 'Name must be at most 100 characters';
    }

    if (!email.trim()) {
      errors.email = 'Email is required';
    } else if (!EMAIL_REGEX.test(email.trim())) {
      errors.email = 'Please enter a valid email address';
    }

    if (!password) {
      errors.password = 'Password is required';
    } else if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters';
    } else if (password.length > 100) {
      errors.password = 'Password must be at most 100 characters';
    }
    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    const validationErrors = validate();
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      triggerShake();
      return;
    }

    setSubmitting(true);
    try {
      const trimmedEmail = email.trim();
      justRegisteredRef.current = true;
      await register(name.trim(), trimmedEmail, password);
      toast.success('Account created! Enter the verification code sent to your email.');
      setStep('otp');
    } catch (err) {
      justRegisteredRef.current = false;
      const apiFields = extractFieldErrors(err);
      if (Object.keys(apiFields).length > 0) {
        setFieldErrors(apiFields);
      }
      const message = extractApiError(err, 'Unable to create account. Please try again.');
      setServerError(message);
      toast.error(message);
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setServerError('');
    if (!otpCode.trim()) {
      setFieldErrors({ otp: 'Verification code is required' });
      triggerShake();
      return;
    }

    setSubmitting(true);
    try {
      await verifyRegistrationOtp({ email: email.trim(), code: otpCode.trim() });
      await login(email.trim(), password);
      setCreatedSuccess(true);
      toast.success('Email verified! Welcome to Sabha.');
      navTimerRef.current = setTimeout(() => {
        navigate('/home', { replace: true });
      }, 300);
    } catch (err) {
      const message = extractApiError(err, 'Invalid or expired verification code.');
      setServerError(message);
      toast.error(message);
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkipOtpAndLogin = async () => {
    setSubmitting(true);
    setServerError('');
    try {
      await login(email.trim(), password);
      navigate('/home', { replace: true });
    } catch (err) {
      const message = extractApiError(err, 'Unable to sign in.');
      setServerError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    setResending(true);
    try {
      await resendRegistrationOtp({ email: email.trim() });
      toast.info('A fresh verification code was sent to your email.');
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to resend verification code.'));
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      variant="register"
      title={step === 'otp' ? 'Verify your email' : 'Create account'}
      subtitle={
        step === 'otp'
          ? `Enter the 6-digit code sent to ${email.trim()}`
          : 'Set up your Sabha profile'
      }
      shake={shakeCard}
    >
      {step === 'otp' ? (
        <form onSubmit={handleVerifyOtp} noValidate className="space-y-4">
          <div className="za-stagger-1">
            <GlassInput
              id="register-otp"
              label="Verification code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              value={otpCode}
              onChange={(e) => {
                setOtpCode(e.target.value);
                if (fieldErrors.otp) {
                  setFieldErrors((prev) => ({ ...prev, otp: '' }));
                }
              }}
              placeholder="6-digit OTP"
              error={fieldErrors.otp}
            />
          </div>

          {serverError && (
            <div
              role="alert"
              className="rounded-xl border border-red-300/60 bg-red-50/75 px-3.5 py-2.5 text-sm text-[#D70015] backdrop-blur-sm"
            >
              {serverError}
            </div>
          )}

          <div className="za-stagger-2 pt-1">
            <AnimatedButton
              type="submit"
              variant={createdSuccess ? 'success' : 'primary'}
              loading={submitting}
              loadingText="Verifying..."
              disabled={createdSuccess}
              className="w-full"
            >
              {createdSuccess ? (
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Verified!
                </span>
              ) : (
                'Verify & Sign in'
              )}
            </AnimatedButton>
          </div>

          <div className="za-stagger-3 flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-medium text-[#374151]">
            <button
              type="button"
              onClick={handleResendOtp}
              disabled={resending || submitting}
              className="za-readable-text text-[#0B5CFF] hover:underline disabled:opacity-60"
            >
              {resending ? 'Sending...' : 'Resend OTP'}
            </button>
            <button
              type="button"
              onClick={handleSkipOtpAndLogin}
              disabled={submitting}
              className="za-readable-text text-[#4B5563] hover:text-[#15202E] hover:underline"
            >
              Continue to sign in
            </button>
          </div>
        </form>
      ) : (
        <>
          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            <div className="za-stagger-1">
              <GlassInput
                id="register-name"
                label="Full name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (fieldErrors.name) {
                    setFieldErrors((prev) => ({ ...prev, name: '' }));
                  }
                }}
                placeholder="Your name"
                error={fieldErrors.name}
              />
            </div>

            <div className="za-stagger-2">
              <GlassInput
                id="register-email"
                label="Email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: '' }));
                  }
                }}
                placeholder="you@example.com"
                error={fieldErrors.email}
              />
            </div>

            <div className="za-stagger-3">
              <PasswordInput
                id="register-password"
                label="Password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => ({ ...prev, password: '' }));
                  }
                }}
                placeholder="Minimum 8 characters"
                helperText="Minimum 8 characters"
                helperId="register-password-help"
                error={fieldErrors.password}
              />
            </div>

            {serverError && (
              <div
                role="alert"
                className="rounded-xl border border-red-300/60 bg-red-50/75 px-3.5 py-2.5 text-sm text-[#D70015] backdrop-blur-sm"
              >
                {serverError}
              </div>
            )}

            <div className="za-stagger-4 pt-1">
              <AnimatedButton
                type="submit"
                variant={createdSuccess ? 'success' : 'primary'}
                loading={submitting}
                loadingText="Creating account..."
                disabled={createdSuccess}
                className="w-full"
              >
                Create account
              </AnimatedButton>
            </div>
          </form>

          <SocialAuthButtons mode="register" disabled={submitting || createdSuccess} />
        </>
      )}
    </AuthLayout>
  );
}
