import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

export async function signInWithOAuth(provider) {
  if (!supabase) {
    return {
      error: new Error(
        'Supabase 환경변수(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)가 아직 설정되지 않았습니다.'
      ),
    };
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

export async function fetchWeeklyPolygonTerritories(weekKey) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('polygon_territories')
    .select('id, owner_id, owner_name, color, geometry_json, area_m2, week_key, updated_at')
    .eq('week_key', weekKey)
    .order('updated_at', { ascending: true })
    .limit(500);
  if (error || !data) return null;
  return data.map((row) => ({
    id: row.id,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    color: row.color || '#f43f5e',
    geometry: row.geometry_json,
    areaM2: row.area_m2 || 0,
    weekKey: row.week_key,
    updatedAt: new Date(row.updated_at).getTime(),
  }));
}

export async function insertPolygonTerritory(terr) {
  if (!supabase || !terr?.id || !terr?.geometry) return { ok: false };
  const { error } = await supabase.from('polygon_territories').upsert(
    {
      id: terr.id,
      owner_id: terr.ownerId,
      owner_name: terr.ownerName || '러너',
      color: terr.color || '#10b981',
      geometry_json: terr.geometry,
      area_m2: Math.round(terr.areaM2 || 0),
      week_key: terr.weekKey,
      updated_at: new Date(terr.updatedAt || Date.now()).toISOString(),
    },
    { onConflict: 'id' }
  );
  return { ok: !error, error };
}

// Subscribe to live weekly polygon claims & live runner presence via Supabase Realtime
export function subscribePolygonRealtime(myOwnerId, weekKey, { onNewPolygon, onRunnersChange }) {
  if (!supabase) return null;

  const channel = supabase.channel(`mistmap-league-${weekKey}`, {
    config: { presence: { key: myOwnerId } },
  });

  channel
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'polygon_territories' },
      (payload) => {
        const row = payload.new;
        if (row && row.week_key === weekKey && onNewPolygon) {
          onNewPolygon({
            id: row.id,
            ownerId: row.owner_id,
            ownerName: row.owner_name,
            color: row.color || '#f43f5e',
            geometry: row.geometry_json,
            areaM2: row.area_m2 || 0,
            weekKey: row.week_key,
            updatedAt: new Date(row.updated_at).getTime(),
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
