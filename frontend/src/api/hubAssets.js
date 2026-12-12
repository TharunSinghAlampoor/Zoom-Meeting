import client from './client';

export async function getAssets(type) {
  const params = {};
  if (type) {
    params.type = type;
  }
  const { data } = await client.get('/api/hub/assets', { params });
  return Array.isArray(data) ? data : [];
}

export async function createAsset(payload) {
  const { data } = await client.post('/api/hub/assets', payload);
  return data;
}

export async function getAsset(id) {
  const { data } = await client.get(`/api/hub/assets/${id}`);
  return data;
}

export async function updateAsset(id, payload) {
  const { data } = await client.put(`/api/hub/assets/${id}`, payload);
  return data;
}

export async function deleteAsset(id) {
  await client.delete(`/api/hub/assets/${id}`);
}
