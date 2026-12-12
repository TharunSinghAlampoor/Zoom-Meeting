import client from './client';

export async function getChannels() {
  const { data } = await client.get('/api/chat/channels');
  return Array.isArray(data) ? data : [];
}

export async function createChannel(payload) {
  const { data } = await client.post('/api/chat/channels', payload);
  return data;
}

export async function getMessages(channelId, { limit = 50, since } = {}) {
  const params = {};
  if (since) {
    params.since = since;
  }
  const { data } = await client.get(`/api/chat/channels/${channelId}/messages`, { params });
  const list = Array.isArray(data) ? data : [];
  return limit > 0 && list.length > limit ? list.slice(-limit) : list;
}

export async function sendMessage(channelId, payload) {
  const { data } = await client.post(`/api/chat/channels/${channelId}/messages`, payload);
  return data;
}

export async function addMember() {
  throw new Error('Invite members when creating a channel.');
}
