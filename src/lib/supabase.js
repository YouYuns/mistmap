import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

export async function signInWithOAuth(provider) {
  if (!supabase) {
    return { error: new Error('Supabase 환경변수(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)가 아직 설정되지 않았습니다.') };
  }
  return supabase.auth.signInWithOAuth({
    provider, // 'kakao' | 'google'
    options: {
      redirectTo: window.location.origin,
    },
  });
}

export async function signOutUser() {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function fetchCloudFogData(userId) {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('mistmap_user_data')
    .select('data_json, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return null;
  return data.data_json || null;
}

export async function saveCloudFogData(userId, fogData) {
  if (!supabase || !userId) return { ok: false };
  const { error } = await supabase.from('mistmap_user_data').upsert(
    {
      user_id: userId,
      data_json: fogData,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  return { ok: !error, error };
}

export async function fetchAllHexTerritories() {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('hex_territories')
    .select('hex_id, owner_id, owner_name, updated_at')
    .limit(2000);
  if (error || !data) return null;
  const map = {};
  for (const row of data) {
    map[row.hex_id] = {
      ownerId: row.owner_id,
      ownerName: row.owner_name,
      updatedAt: new Date(row.updated_at).getTime(),
    };
  }
  return map;
}

export async function upsertHexTerritories(hexIds, ownerId, ownerName) {
  if (!supabase || !ownerId || !hexIds?.length) return { ok: false };
  const rows = hexIds.map((hex_id) => ({
    hex_id,
    owner_id: ownerId,
    owner_name: ownerName || '러너',
    updated_at: new Date().toISOString(),
  }));
  const { error } = await supabase
    .from('hex_territories')
    .upsert(rows, { onConflict: 'hex_id' });
  return { ok: !error, error };
}

// Subscribe to live territory steals & live runner presence via Supabase Realtime
export function subscribeHexRealtime(myOwnerId, { onTerritoryChange, onRunnersChange }) {
  if (!supabase) return null;

  const channel = supabase.channel('hexrun-live-arena', {
    config: { presence: { key: myOwnerId } },
  });

  channel
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'hex_territories' },
      (payload) => {
        if (payload.new && onTerritoryChange) {
          onTerritoryChange({
            hexId: payload.new.hex_id,
            ownerId: payload.new.owner_id,
            ownerName: payload.new.owner_name,
            updatedAt: new Date(payload.new.updated_at).getTime(),
          });
        }
      }
    )
    .on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      const runners = [];
      Object.entries(state).forEach(([key, metas]) => {
        if (key === myOwnerId || !metas?.length) return;
        const m = metas[0];
        if (typeof m.lat === 'number' && typeof m.lng === 'number' && m.running) {
          runners.push({
            id: key,
            name: m.name || '러너',
            lat: m.lat,
            lng: m.lng,
            speedKmh: m.speedKmh || 0,
          });
        }
      });
      onRunnersChange?.(runners);
    })
    .subscribe();

  return channel;
}

export function broadcastRunnerPresence(channel, payload) {
  if (!channel) return;
  try {
    channel.track(payload);
  } catch {
    // ignore transient channel errors
  }
}

export function mergeFogData(localData, cloudData) {
  if (!cloudData) return localData;
  const cellSet = new Set([...(cloudData.cells || []), ...(localData.cells || [])]);
  const landmarkSet = new Set([
    ...(cloudData.unlockedLandmarks || []),
    ...(localData.unlockedLandmarks || []),
  ]);

  const flightMap = new Map();
  [...(cloudData.flights || []), ...(localData.flights || [])].forEach((f) => {
    flightMap.set(`${f.from}_${f.to}_${f.id}`, f);
  });

  const pinMap = new Map();
  [...(cloudData.photoPins || []), ...(localData.photoPins || [])].forEach((p) => {
    pinMap.set(p.id, p);
  });

  return {
    cells: Array.from(cellSet),
    paths: (cloudData.paths?.length || 0) >= (localData.paths?.length || 0) ? cloudData.paths : localData.paths,
    flights: Array.from(flightMap.values()),
    unlockedLandmarks: Array.from(landmarkSet),
    photoPins: Array.from(pinMap.values()),
    distanceM: Math.max(cloudData.distanceM || 0, localData.distanceM || 0),
    flightKm: Math.max(cloudData.flightKm || 0, localData.flightKm || 0),
    points: Math.max(cloudData.points || 0, localData.points || 0),
    chestsFound: Math.max(cloudData.chestsFound || 0, localData.chestsFound || 0),
  };
}
