import client from './client';

export async function getAdminStats() {
  const { data } = await client.get('/api/admin/stats');
  return data;
}

export async function getAdminUsers({ page = 0, size = 10, search = '' } = {}) {
  const params = { page, size };
  if (search && search.trim()) {
    params.search = search.trim();
  }
  const { data } = await client.get('/api/admin/users', { params });
  return data;
}

export async function banAdminUser(userId) {
  const { data } = await client.post(`/api/admin/users/${userId}/ban`);
  return data;
}

export async function unbanAdminUser(userId) {
  const { data } = await client.post(`/api/admin/users/${userId}/unban`);
  return data;
}

export async function getAdminMeetings({ page = 0, size = 10, status = '', search = '' } = {}) {
  const params = { page, size };
  if (status) {
    params.status = status;
  }
  if (search && search.trim()) {
    params.search = search.trim();
  }
  const { data } = await client.get('/api/admin/meetings', { params });
  return data;
}

export async function deleteAdminMeeting(meetingId) {
  await client.delete(`/api/admin/meetings/${meetingId}`);
}
