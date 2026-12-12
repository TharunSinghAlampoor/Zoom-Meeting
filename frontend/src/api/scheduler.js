import client from './client';

export async function getPages() {
  const { data } = await client.get('/api/scheduler/pages');
  return Array.isArray(data) ? data : [];
}

export async function createPage(payload) {
  const { data } = await client.post('/api/scheduler/pages', payload);
  return data;
}

export async function getBookings(pageId) {
  const params = {};
  if (pageId != null && pageId !== '') {
    params.pageId = pageId;
  }
  const { data } = await client.get('/api/scheduler/bookings', { params });
  return Array.isArray(data) ? data : [];
}

export async function getPublicPage(slug) {
  const { data } = await client.get(`/api/scheduler/public/${encodeURIComponent(slug)}`);
  return data;
}

export async function createPublicBooking(payload) {
  const { data } = await client.post('/api/scheduler/bookings', payload);
  return data;
}
