import client from './client';

export async function globalSearch(query) {
  const { data } = await client.get('/api/search', {
    params: { q: query || '' },
  });
  return data;
}
