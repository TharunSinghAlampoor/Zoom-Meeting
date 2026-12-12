import client from './client';

export async function registerUser({ name, email, password }) {
  const { data } = await client.post('/api/auth/register', { name, email, password });
  return data;
}

export async function verifyRegistrationOtp({ email, code }) {
  const { data } = await client.post('/api/auth/verify-otp', { email, code });
  return data;
}

export async function resendRegistrationOtp({ email }) {
  const { data } = await client.post('/api/auth/resend-otp', { email });
  return data;
}

export async function forgotPassword({ email }) {
  const { data } = await client.post('/api/auth/forgot-password', { email });
  return data;
}

export async function verifyResetOtp({ email, code }) {
  const { data } = await client.post('/api/auth/verify-reset-otp', { email, code });
  return data;
}

export async function resetPassword({ email, code, newPassword, confirmPassword }) {
  const { data } = await client.post('/api/auth/reset-password', {
    email,
    code,
    newPassword,
    confirmPassword,
  });
  return data;
}

export async function loginUser({ email, password }) {
  const { data } = await client.post('/api/auth/login', { email, password });
  return data;
}

export async function fetchOAuthProviders() {
  const { data } = await client.get('/api/auth/oauth/providers');
  return data;
}

export async function getOAuthAuthorizeUrl(provider) {
  const { data } = await client.get(`/api/auth/oauth/authorize/${provider}`, {
    params: { format: 'json' },
  });
  return data;
}

export async function exchangeOAuthCode(code) {
  const { data } = await client.post('/api/auth/oauth/exchange', { code });
  return data;
}

export async function completeOAuthPending({ pendingToken, name, email }) {
  const { data } = await client.post('/api/auth/oauth/complete', {
    pendingToken,
    name,
    email,
  });
  return data;
}

export async function fetchCurrentUser() {
  const { data } = await client.get('/api/auth/me');
  return data;
}

export async function fetchIntegrationsStatus() {
  const { data } = await client.get('/api/integrations/status');
  return data;
}

export async function updateMyProfile(payload) {
  const { data } = await client.put('/api/users/me', payload);
  return data;
}

export async function updateMyPreferences(preferences) {
  const { data } = await client.put('/api/users/me/preferences', preferences);
  return data;
}
