import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Check, CheckCircle2 } from 'lucide-react';
import { forgotPassword, resetPassword, verifyResetOtp } from '../api/auth';
import { extractApiError, extractFieldErrors } from '../api/errors';
import { AuthLayout } from '../components/auth/AuthLayout';
import { SocialAuthButtons } from '../components/auth/SocialAuthButtons';
import { AnimatedButton } from '../components/ui/AnimatedButton';
import { GlassInput } from '../components/ui/GlassInput';
import { PasswordInput } from '../components/ui/PasswordInput';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ForgotStepIndicator({ activeStep }) {
  const steps = [
    { num: 1, label: 'Verify email' },
    { num: 2, label: 'Verify OTP' },
    { num: 3, label: 'New password' },
  ];
  return (
    <div className="za-stagger-0 mb-3 grid grid-cols-3 gap-1.5 rounded-xl border border-[#0F172A]/10 bg-[#F8FAFC]/90 p-1.5 backdrop-blur-sm">
      {steps.map((step) => {
        const isDone = activeStep > step.num;
        const isCurrent = activeStep === step.num;
        return (
          <div
            key={step.num}
            className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-center text-[11px] font-semibold transition-colors duration-200 ${
              isCurrent
                ? 'bg-[#0B5CFF] text-white shadow-xs'
                : isDone
                  ? 'border border-emerald-600/20 bg-emerald-50 text-[#047857]'
                  : 'text-[#475569]'
            }`}
          >
            {isDone && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
            <span className="truncate">
              {isDone ? step.label : `${step.num}. ${step.label}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function LoginPage() {
  const { login, isAuthenticated } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState('login'); // 'login' | 'forgot-email' | 'forgot-otp' | 'forgot-password'
  const [email, setEmail] = useState(location.state?.email || '');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resendingOtp, setResendingOtp] = useState(false);
  const [shakeCard, setShakeCard] = useState(false);
  const shakeTimerRef = useRef(null);

  const bannerMessage = successMessage || location.state?.message || '';
  const destination = location.state?.from?.pathname || '/home';

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/home', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current) {
        clearTimeout(shakeTimerRef.current);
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
      }, 500);
    });
  }, []);

  const validate = () => {
    const errors = {};
    if (!email.trim()) {
      errors.email = 'Email is required';
    } else if (!EMAIL_REGEX.test(email.trim())) {
      errors.email = 'Please enter a valid email address';
    }
    if (!password) {
      errors.password = 'Password is required';
    } else if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters';
    }
    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    setSuccessMessage('');
    const validationErrors = validate();
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      triggerShake();
      return;
    }

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      toast.success('Signed in successfully');
      navigate(destination, { replace: true });
    } catch (err) {
      const apiFields = extractFieldErrors(err);
      if (Object.keys(apiFields).length > 0) {
        setFieldErrors(apiFields);
      }
      const message = extractApiError(err, 'Unable to sign in. Please check your credentials.');
      setServerError(message);
      toast.error(message);
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetOtp = async (e) => {
    e.preventDefault();
    setServerError('');
    setSuccessMessage('');
    if (!email.trim() || !EMAIL_REGEX.test(email.trim())) {
      setFieldErrors({ email: 'Please enter a valid email address' });
      triggerShake();
      return;
    }
    setSubmitting(true);
    try {
      await forgotPassword({ email: email.trim() });
      setOtpCode('');
      setFieldErrors({});
      toast.success('Email verified! OTP sent to your email.');
      setMode('forgot-otp');
    } catch (err) {
      const msg = extractApiError(err, 'Unable to verify email and send reset code.');
      setFieldErrors({ email: msg });
      toast.error(msg);
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendResetOtp = async () => {
    setServerError('');
    setResendingOtp(true);
    try {
      await forgotPassword({ email: email.trim() });
      toast.info('A fresh 6-digit OTP has been sent to your email.');
    } catch (err) {
      const msg = extractApiError(err, 'Unable to resend OTP.');
      setServerError(msg);
      toast.error(msg);
    } finally {
      setResendingOtp(false);
    }
  };

  const handleVerifyResetOtp = async (e) => {
    e.preventDefault();
    setServerError('');
    const trimmedOtp = otpCode.trim();
    if (!trimmedOtp) {
      setFieldErrors({ otp: 'Verification code is required' });
      triggerShake();
      return;
    }
    setSubmitting(true);
    try {
      await verifyResetOtp({ email: email.trim(), code: trimmedOtp });
      setNewPassword('');
      setConfirmPassword('');
      setFieldErrors({});
      toast.success('OTP matched! Enter your new password twice.');
      setMode('forgot-password');
    } catch (err) {
      const msg = extractApiError(err, 'Verification code is invalid or expired.');
      setFieldErrors({ otp: msg });
      toast.error(msg);
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setServerError('');
    const errors = {};
    if (!newPassword) {
      errors.newPassword = 'New password is required';
    } else if (newPassword.length < 8) {
      errors.newPassword = 'Password must be at least 8 characters';
    } else if (newPassword.length > 100) {
      errors.newPassword = 'Password must be at most 100 characters';
    }
    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your new password';
    } else if (newPassword !== confirmPassword) {
      errors.confirmPassword = 'Passwords do not match';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      triggerShake();
      return;
    }

    setSubmitting(true);
    try {
      await resetPassword({
        email: email.trim(),
        code: otpCode.trim(),
        newPassword,
        confirmPassword,
      });
      toast.success('Password updated! You can sign in now.');
      setPassword('');
      setOtpCode('');
      setNewPassword('');
      setConfirmPassword('');
      setFieldErrors({});
      setSuccessMessage('Password updated successfully. Sign in with your new password.');
      setMode('login');
    } catch (err) {
      const msg = extractApiError(err, 'Unable to update password.');
      setServerError(msg);
      toast.error(msg);
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  };

  const returnToLogin = () => {
    setServerError('');
    setFieldErrors({});
    setOtpCode('');
    setNewPassword('');
    setConfirmPassword('');
    setMode('login');
  };

  const pageTitle =
    mode === 'forgot-email'
      ? 'Forgot password'
      : mode === 'forgot-otp'
        ? 'Verify email OTP'
        : mode === 'forgot-password'
          ? 'Set new password'
          : 'Welcome back';
  const pageSubtitle =
    mode === 'forgot-email'
      ? 'Verify your registered email to receive an OTP'
      : mode === 'forgot-otp'
        ? `Enter the 6-digit OTP sent to ${email.trim()}`
        : mode === 'forgot-password'
          ? 'Enter your new password twice to confirm'
          : 'Sign in to continue to Sabha';

  const confirmMismatch =
    Boolean(confirmPassword) && newPassword !== confirmPassword
      ? 'Passwords do not match'
      : '';
  const passwordsMatch =
    Boolean(newPassword) && newPassword.length >= 8 && newPassword === confirmPassword;

  return (
    <AuthLayout
      variant="login"
      title={pageTitle}
      subtitle={pageSubtitle}
      shake={shakeCard}
    >
      {mode === 'forgot-email' ? (
        <div key="forgot-email" className="za-panel-swap">
          <form onSubmit={handleSendResetOtp} noValidate className="space-y-4">
            <ForgotStepIndicator activeStep={1} />
            <div className="za-stagger-1">
              <GlassInput
                id="forgot-email"
                label="Registered email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: '' }));
                  if (serverError) setServerError('');
                }}
                placeholder="you@example.com"
                error={fieldErrors.email}
              />
            </div>

            {serverError && (
              <div
                role="alert"
                className="za-alert-enter flex items-start gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2]/95 px-3.5 py-2.5 text-sm font-medium text-[#991B1B]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            <div className="za-stagger-2 pt-1">
              <AnimatedButton
                type="submit"
                variant="primary"
                loading={submitting}
                loadingText="Verifying & sending..."
                className="w-full"
              >
                Verify email & send OTP
              </AnimatedButton>
            </div>

            <button
              type="button"
              onClick={returnToLogin}
              className="za-focus-ring za-readable-text mx-auto block rounded-md px-2 py-1 text-center text-xs font-semibold text-[#475569] transition-colors duration-150 hover:text-[#0F172A] hover:underline"
            >
              Back to Sign in
            </button>
          </form>
        </div>
      ) : mode === 'forgot-otp' ? (
        <div key="forgot-otp" className="za-panel-swap">
          <form onSubmit={handleVerifyResetOtp} noValidate className="space-y-4">
            <ForgotStepIndicator activeStep={2} />
            <div className="za-stagger-0 flex items-center justify-between rounded-xl border border-[#0F172A]/12 bg-[#F8FAFC]/90 px-3 py-2 text-xs text-[#334155]">
              <span className="truncate font-medium">{email.trim()}</span>
              <button
                type="button"
                onClick={() => {
                  setServerError('');
                  setFieldErrors({});
                  setMode('forgot-email');
                }}
                className="za-focus-ring ml-2 shrink-0 rounded px-1.5 py-0.5 font-semibold text-[#0B5CFF] transition-colors duration-150 hover:text-[#094EE0] hover:underline"
              >
                Change
              </button>
            </div>

            <div className="za-stagger-1">
              <GlassInput
                id="forgot-otp"
                label="Verification OTP"
                type="text"
                inputMode="numeric"
                value={otpCode}
                onChange={(e) => {
                  setOtpCode(e.target.value);
                  if (fieldErrors.otp) setFieldErrors((prev) => ({ ...prev, otp: '' }));
                  if (serverError) setServerError('');
                }}
                placeholder="Enter 6-digit OTP"
                error={fieldErrors.otp}
              />
            </div>

            {serverError && (
              <div
                role="alert"
                className="za-alert-enter flex items-start gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2]/95 px-3.5 py-2.5 text-sm font-medium text-[#991B1B]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            <div className="za-stagger-2 pt-1">
              <AnimatedButton
                type="submit"
                variant="primary"
                loading={submitting}
                loadingText="Verifying OTP..."
                className="w-full"
              >
                Verify OTP
              </AnimatedButton>
            </div>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={resendingOtp}
                onClick={handleResendResetOtp}
                className="za-focus-ring za-readable-text rounded px-1.5 py-0.5 font-semibold text-[#0B5CFF] transition-colors duration-150 hover:text-[#094EE0] hover:underline disabled:opacity-50"
              >
                {resendingOtp ? 'Sending...' : 'Resend OTP'}
              </button>
              <button
                type="button"
                onClick={returnToLogin}
                className="za-focus-ring za-readable-text rounded px-1.5 py-0.5 font-semibold text-[#475569] transition-colors duration-150 hover:text-[#0F172A] hover:underline"
              >
                Back to Sign in
              </button>
            </div>
          </form>
        </div>
      ) : mode === 'forgot-password' ? (
        <div key="forgot-password" className="za-panel-swap">
          <form onSubmit={handleResetPassword} noValidate className="space-y-4">
            <ForgotStepIndicator activeStep={3} />
            <div className="za-stagger-1">
              <PasswordInput
                id="reset-new-password"
                label="New password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (fieldErrors.newPassword || fieldErrors.confirmPassword) {
                    setFieldErrors((prev) => ({ ...prev, newPassword: '', confirmPassword: '' }));
                  }
                  if (serverError) setServerError('');
                }}
                placeholder="Minimum 8 characters"
                error={fieldErrors.newPassword}
              />
            </div>

            <div className="za-stagger-2">
              <PasswordInput
                id="reset-confirm-password"
                label="Confirm new password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (fieldErrors.confirmPassword) {
                    setFieldErrors((prev) => ({ ...prev, confirmPassword: '' }));
                  }
                  if (serverError) setServerError('');
                }}
                placeholder="Re-enter new password"
                helperText={passwordsMatch ? 'Passwords match' : ''}
                helperTone={passwordsMatch ? 'success' : 'neutral'}
                error={fieldErrors.confirmPassword || confirmMismatch}
              />
            </div>

            {serverError && (
              <div
                role="alert"
                className="za-alert-enter flex items-start gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2]/95 px-3.5 py-2.5 text-sm font-medium text-[#991B1B]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            <div className="za-stagger-3 pt-1">
              <AnimatedButton
                type="submit"
                variant="primary"
                loading={submitting}
                loadingText="Updating password..."
                className="w-full"
              >
                Update password
              </AnimatedButton>
            </div>

            <button
              type="button"
              onClick={returnToLogin}
              className="za-focus-ring za-readable-text mx-auto block rounded-md px-2 py-1 text-center text-xs font-semibold text-[#475569] transition-colors duration-150 hover:text-[#0F172A] hover:underline"
            >
              Back to Sign in
            </button>
          </form>
        </div>
      ) : (
        <div key="login" className="za-panel-swap">
          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            <div className="za-stagger-1">
              <GlassInput
                id="login-email"
                label="Email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: '' }));
                  }
                  if (serverError) setServerError('');
                }}
                placeholder="you@example.com"
                error={fieldErrors.email}
              />
            </div>

            <div className="za-stagger-2">
              <PasswordInput
                id="login-password"
                label="Password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => ({ ...prev, password: '' }));
                  }
                  if (serverError) setServerError('');
                }}
                placeholder="Minimum 8 characters"
                error={fieldErrors.password}
              />
              <div className="mt-1.5 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setServerError('');
                    setSuccessMessage('');
                    setFieldErrors({});
                    setMode('forgot-email');
                  }}
                  className="za-focus-ring za-readable-text rounded px-1.5 py-0.5 text-xs font-semibold text-[#0B5CFF] transition-colors duration-150 hover:text-[#094EE0] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            </div>

            {bannerMessage && (
              <div
                role="status"
                className="za-alert-enter flex items-start gap-2 rounded-xl border border-[#86EFAC] bg-[#ECFDF5]/95 px-3.5 py-2.5 text-sm font-medium text-[#065F46]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
                <span>{bannerMessage}</span>
              </div>
            )}

            {serverError && (
              <div
                role="alert"
                className="za-alert-enter flex items-start gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2]/95 px-3.5 py-2.5 text-sm font-medium text-[#991B1B]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            <div className="za-stagger-3 pt-1">
              <AnimatedButton
                type="submit"
                variant="primary"
                loading={submitting}
                loadingText="Signing in..."
                className="w-full"
              >
                Sign in
              </AnimatedButton>
            </div>
          </form>

          <SocialAuthButtons mode="login" disabled={submitting} />
        </div>
      )}
    </AuthLayout>
  );
}
