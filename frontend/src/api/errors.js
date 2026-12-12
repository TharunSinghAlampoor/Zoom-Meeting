/**
 * Extracts a user-friendly error message from Axios / Spring Boot GlobalExceptionHandler responses.
 */
export function extractApiError(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) {
    return fallback;
  }

  const data = error.response?.data;
  if (data) {
    if (data.errors && typeof data.errors === 'object') {
      const firstFieldError = Object.values(data.errors).find(Boolean);
      if (firstFieldError) {
        return firstFieldError;
      }
    }
    if (typeof data.message === 'string' && data.message.trim()) {
      return data.message;
    }
    if (typeof data.error === 'string' && data.error.trim()) {
      return data.error;
    }
  }

  if (error.code === 'ECONNABORTED') {
    return 'Request timed out. Please try again.';
  }
  if (!error.response) {
    return 'Unable to connect right now. Check your network connection and try again.';
  }

  return fallback;
}

/**
 * Extracts per-field validation messages when Spring Boot returns 400 validation errors.
 */
export function extractFieldErrors(error) {
  const errors = error?.response?.data?.errors;
  return errors && typeof errors === 'object' ? errors : {};
}
