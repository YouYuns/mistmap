import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cloud,
  Download,
  Flame,
  Footprints,
  History,
  Layers,
  LocateFixed,
  LogOut,
  MapPin,
  Moon,
  Pause,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Sun,
  Swords,
  Trash2,
  Trophy,
  User,
  X,
} from 'lucide-react';
import HexRunMap from './components/HexRunMap';
import { fetchKoreanPlaceName, haversineMeters } from './geo/fogStore';
import {
  buildPolygonFromRunPath,
  claimPolygonTerritory,
  formatArea,
  isReadyToCloseLoop,
  MY_TERRITORY_COLOR,
  previewPolygonFromRunPath,
} from './geo/polygonTurf';
import {
  buildWeeklyLeagueStandings,
  createWeeklyLeagueRivals,
  DEMOTE_START,
  getCurrentWeekKey,
  getLeagueTimeLeftLabel,
  LEAGUE_TIERS,
  PROMOTE_CUTOFF,
  seedRivalPolygonsAround,
} from './geo/weeklyLeague';
import {
  classifyRunSpeed,
  formatDuration,
  formatPace,
} from './geo/runGuard';
import { downloadRunShareCard } from './geo/shareCard';
import { fogSound } from './geo/sound';
import {
  broadcastRunnerPresence,
  fetchWeeklyPolygonTerritories,
  insertPolygonTerritory,
  isSupabaseConfigured,
  signInWithOAuth,
  signOutUser,
  subscribePolygonRealtime,
  supabase,
} from './lib/supabase';

const DEFAULT_POS = { lat: 37.5445, lng: 127.056 };
const POLY_STORE_KEY = 'mistmap_poly_territories_v2';
const RUNS_KEY = 'mistmap_poly_runs_v2';
const LOCAL_UID_KEY = 'hexrun_local_uid';

function getLocalUid() {
  let id = localStorage.getItem(LOCAL_UID_KEY);
  if (!id) {
    id = `runner_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(LOCAL_UID_KEY, id);
  }
  return id;
}

function loadWeeklyTerritories(weekKey) {
  try {
    const raw = localStorage.getItem(POLY_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.weekKey === weekKey && Array.isArray(parsed.list) && parsed.list.length > 0) {
        return parsed.list;
      }
    }
  } catch {}
  return seedRivalPolygonsAround(DEFAULT_POS.lat, DEFAULT_POS.lng, weekKey);
}

function loadRunHistory() {
  try {
    const raw = localStorage.getItem(RUNS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

function timeAgoLabel(ts) {
  if (!ts) return '방금 전';
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 1) return '방금 전';
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  return `${Math.floor(hr / 24)}일 전`;
}

export default function App() {
  const weekKey = useMemo(() => getCurrentWeekKey(), []);
  const leagueRivals = useMemo(() => createWeeklyLeagueRivals(), []);
  const currentTier = LEAGUE_TIERS[0];

  const [user, setUser] = useState(null);
  const myOwnerId = user?.id || getLocalUid();
  const myOwnerName = user?.user_metadata?.name || user?.email?.split('@')[0] || '나';

  const [territories, setTerritories] = useState(() => loadWeeklyTerritories(weekKey));
  const [runHistory, setRunHistory] = useState(() => loadRunHistory());
  const [position, setPosition] = useState(DEFAULT_POS);
  const [placeName, setPlaceName] = useState('위치 확인 중');
  const [darkMap, setDarkMap] = useState(true);
  const [followUser, setFollowUser] = useState(true);
  const [toast, setToast] = useState(null);

  // Active running session state
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [goalKm, setGoalKm] = useState(5);
  const [runPath, setRunPath] = useState([]);
  const [livePreview, setLivePreview] = useState(null);
  const [loopReady, setLoopReady] = useState(false);
  const [runElapsedSec, setRunElapsedSec] = useState(0);
  const [runDistanceM, setRunDistanceM] = useState(0);
  const [liveSpeedKmh, setLiveSpeedKmh] = useState(0);

  // Indoor testing simulator
  const [simMode, setSimMode] = useState(false);
  const [simSpeedKmh, setSimSpeedKmh] = useState(10.5);

  // Modals & Popups
  const [showSettings, setShowSettings] = useState(false);
  const [showLeague, setShowLeague] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [selectedTerritory, setSelectedTerritory] = useState(null);
  const [liveRunners, setLiveRunners] = useState([]);
  const [runSummary, setRunSummary] = useState(null);

  const mapRef = useRef(null);
  const realtimeChannelRef = useRef(null);
  const watchIdRef = useRef(null);
  const lastFixRef = useRef({ lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng, t: Date.now() });
  const lastGeoRef = useRef({ lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng });
  const runPathRef = useRef([]);
  const runDistanceRef = useRef(0);
  const lastKmAnnouncedRef = useRef(0);
  const goalReachedRef = useRef(false);
  const loopHintShownRef = useRef(false);
  const hasSeededAtUserLocRef = useRef(false);
  const simAnimRef = useRef(null);
  const pausedRef = useRef(false);

  pausedRef.current = isPaused;

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2600);
  };

  useEffect(() => {
    try {
      localStorage.setItem(POLY_STORE_KEY, JSON.stringify({ weekKey, list: territories }));
    } catch {}
  }, [territories, weekKey]);

  // Auth & Realtime Multiplayer Sync
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data: s }) => setUser(s.session?.user || null));
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, s) => setUser(s?.user || null));

    fetchWeeklyPolygonTerritories(weekKey).then((remoteList) => {
      if (remoteList && remoteList.length > 0) {
        setTerritories((local) => {
          const existingIds = new Set(local.map((t) => t.id));
          const merged = [...local];
          remoteList.forEach((r) => {
            if (!existingIds.has(r.id)) merged.push(r);
          });
          return merged;
        });
      }
    });

    const ch = subscribePolygonRealtime(myOwnerId, weekKey, {
      onNewPolygon: (polyRow) => {
        if (polyRow.ownerId === myOwnerId) return;
        setTerritories((cur) => {
          const res = claimPolygonTerritory(
            cur,
            polyRow.geometry,
            polyRow.ownerId,
            polyRow.ownerName,
            polyRow.color,
            weekKey
          );
          if (res.stolenAreaM2 > 0) {
            fogSound.chest();
            showToast(`${polyRow.ownerName}님이 영토 ${formatArea(res.stolenAreaM2)}를 탈취했습니다`);
          }
          return res.territories;
        });
      },
      onRunnersChange: (runners) => setLiveRunners(runners),
    });
    realtimeChannelRef.current = ch;

    return () => {
      sub.subscription.unsubscribe();
      if (ch && supabase) supabase.removeChannel(ch);
    };
  }, [myOwnerId, weekKey]);

  useEffect(() => {
    if (!realtimeChannelRef.current) return;
    if (isRunning && !isPaused) {
      broadcastRunnerPresence(realtimeChannelRef.current, {
        running: true,
        name: myOwnerName,
        lat: position.lat,
        lng: position.lng,
        speedKmh: liveSpeedKmh,
      });
    } else {
      broadcastRunnerPresence(realtimeChannelRef.current, { running: false });
    }
  }, [isRunning, isPaused, position.lat, position.lng, myOwnerName]);

  useEffect(() => {
    if (!isRunning || isPaused) return;
    const timer = setInterval(() => {
      setRunElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning, isPaused]);

  const maybeUpdatePlaceName = async (lat, lng, force = false) => {
    const d = haversineMeters(lastGeoRef.current.lat, lastGeoRef.current.lng, lat, lng);
    if (!force && d < 300) return;
    lastGeoRef.current = { lat, lng };
    const name = await fetchKoreanPlaceName(lat, lng);
    if (name) setPlaceName(name);
  };

  const reseedRivalsAtLocationIfNeeded = (lat, lng) => {
    if (hasSeededAtUserLocRef.current) return;
    hasSeededAtUserLocRef.current = true;
    setTerritories((cur) => {
      const nonSeed = cur.filter((t) => !t.isSeed);
      const freshSeeds = seedRivalPolygonsAround(lat, lng, weekKey);
      return [...freshSeeds, ...nonSeed];
    });
  };

  const processRunStep = (lat, lng, forcedSpeedKmh = null) => {
    if (pausedRef.current) return;
    const now = Date.now();
    const prev = lastFixRef.current;
    const distM = prev ? haversineMeters(prev.lat, prev.lng, lat, lng) : 0;
    const dtSec = Math.max(0.25, (now - prev.t) / 1000);
    const speedKmh = forcedSpeedKmh !== null ? forcedSpeedKmh : (distM / dtSec) * 3.6;

    lastFixRef.current = { lat, lng, t: now };
    setPosition({ lat, lng });
    setLiveSpeedKmh(speedKmh);
    maybeUpdatePlaceName(lat, lng, false);

    const guard = classifyRunSpeed(speedKmh);
    if (!guard.allowed) {
      if (guard.status === 'OVERSPEED') {
        showToast(`${Math.round(speedKmh)}km/h 속도 초과 — 차량·자전거 자동 차단`);
      }
      return;
    }

    const validDist = distM < 250 ? distM : 0;
    const nextDist = runDistanceRef.current + validDist;
    runDistanceRef.current = nextDist;
    setRunDistanceM(nextDist);

    const completedKm = Math.floor(nextDist / 1000);
    if (completedKm > lastKmAnnouncedRef.current) {
      lastKmAnnouncedRef.current = completedKm;
      fogSound.chest();
      showToast(`${completedKm}km 돌파 · 페이스 ${formatPace(speedKmh)}/km`);
    }
    if (!goalReachedRef.current && nextDist >= goalKm * 1000) {
      goalReachedRef.current = true;
      fogSound.chest();
      showToast(`목표 거리 ${goalKm}km 달성`);
    }

    const nextPath = [...runPathRef.current, { lat, lng }];
    runPathRef.current = nextPath;
    setRunPath(nextPath);

    const preview = previewPolygonFromRunPath(nextPath);
    setLivePreview(preview);

    const ready = isReadyToCloseLoop(nextPath, nextDist);
    setLoopReady(ready);
    if (ready && !loopHintShownRef.current) {
      loopHintShownRef.current = true;
      fogSound.chest();
      showToast('출발지 도착 — 종료 시 그린 도형이 영토로 확정됩니다');
    }
  };

  const startRun = () => {
    fogSound.ensure();
    fogSound.chest();
    setSelectedTerritory(null);
    setIsRunning(true);
    setIsPaused(false);
    setConfirmStop(false);
    setRunElapsedSec(0);
    setRunDistanceM(0);
    runDistanceRef.current = 0;
    setLiveSpeedKmh(0);
    setLivePreview(null);
    setLoopReady(false);
    setRunSummary(null);
    lastKmAnnouncedRef.current = 0;
    goalReachedRef.current = false;
    loopHintShownRef.current = false;
    runPathRef.current = [{ lat: position.lat, lng: position.lng }];
    setRunPath([{ lat: position.lat, lng: position.lng }]);
    lastFixRef.current = { lat: position.lat, lng: position.lng, t: Date.now() };
    setFollowUser(true);

    if (simMode) {
      showToast('테스트 조깅 시작 — 지도를 3~4곳 탭해 도형을 그려보세요');
      return;
    }

    if (!navigator.geolocation) {
      showToast('GPS를 지원하지 않는 기기입니다 (설정에서 테스트 조깅 사용 가능)');
      return;
    }

    showToast('러닝 시작 — 한 바퀴 도형을 그리면 안쪽 전체가 내 영토');

    let firstFix = true;
    const onPos = (pos) => {
      const { latitude, longitude, speed } = pos.coords;
      const gpsSpeedKmh = typeof speed === 'number' && speed >= 0 ? speed * 3.6 : null;

      if (firstFix) {
        firstFix = false;
        lastFixRef.current = { lat: latitude, lng: longitude, t: Date.now() };
        setPosition({ lat: latitude, lng: longitude });
        runPathRef.current = [{ lat: latitude, lng: longitude }];
        setRunPath([{ lat: latitude, lng: longitude }]);
        reseedRivalsAtLocationIfNeeded(latitude, longitude);
        maybeUpdatePlaceName(latitude, longitude, true);
        mapRef.current?.flyTo({ center: [longitude, latitude], zoom: 15.5, duration: 900 });
      } else {
        processRunStep(latitude, longitude, gpsSpeedKmh);
      }
    };

    navigator.geolocation.getCurrentPosition(
      onPos,
      () => {},
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 7000 }
    );

    const startWatch = (highAccuracy) => {
      if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = navigator.geolocation.watchPosition(
        onPos,
        (err) => {
          if (err.code === 1) {
            showToast('위치 권한을 허용해 주세요');
          } else if (highAccuracy) {
            startWatch(false);
          }
        },
        {
          enableHighAccuracy: highAccuracy,
          maximumAge: highAccuracy ? 2000 : 15000,
          timeout: 20000,
        }
      );
    };

    startWatch(true);
  };

  const leagueStandings = useMemo(
    () => buildWeeklyLeagueStandings(territories, myOwnerId, myOwnerName, leagueRivals),
    [territories, myOwnerId, myOwnerName, leagueRivals]
  );

  const myAreaM2 = useMemo(
    () =>
      territories
        .filter((t) => t.ownerId === myOwnerId)
        .reduce((acc, t) => acc + (t.areaM2 || 0), 0),
    [territories, myOwnerId]
  );

  const myRank = leagueStandings.findIndex((r) => r.isMe) + 1;
  const fifthPlaceArea = leagueStandings[PROMOTE_CUTOFF - 1]?.areaM2 || 0;
  const areaToPromote = myRank > PROMOTE_CUTOFF ? Math.max(0, fifthPlaceArea - myAreaM2 + 100) : 0;

  const stopRun = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (simAnimRef.current) {
      clearInterval(simAnimRef.current);
      simAnimRef.current = null;
    }

    const prevRank = myRank;
    const built = buildPolygonFromRunPath(runPathRef.current);
    let claimedAreaM2 = 0;
    let stolenAreaM2 = 0;
    let stolenFrom = [];
    let shapeType = 'NONE';
    let nextRank = prevRank;

    if (built) {
      shapeType = built.shapeType;
      const result = claimPolygonTerritory(
        territories,
        built.geometry,
        myOwnerId,
        myOwnerName,
        MY_TERRITORY_COLOR,
        weekKey
      );
      setTerritories(result.territories);
      claimedAreaM2 = result.claimedAreaM2;
      stolenAreaM2 = result.stolenAreaM2;
      stolenFrom = result.stolenFrom;

      const updatedStandings = buildWeeklyLeagueStandings(
        result.territories,
        myOwnerId,
        myOwnerName,
        leagueRivals
      );
      nextRank = updatedStandings.findIndex((r) => r.isMe) + 1;

      if (result.newTerritory && user) {
        insertPolygonTerritory(result.newTerritory);
      }
      fogSound.chest();
    }

    setIsRunning(false);
    setIsPaused(false);
    setConfirmStop(false);
    setLiveSpeedKmh(0);
    setLivePreview(null);
    setLoopReady(false);

    const distM = runDistanceRef.current;
    const avgSpeedKmh = runElapsedSec > 0 ? (distM / 1000) / (runElapsedSec / 3600) : 0;
    const summary = {
      id: Date.now(),
      date: new Date().toISOString().slice(0, 10),
      placeName,
      distanceKm: distM / 1000,
      elapsedSec: runElapsedSec,
      kcal: Math.round((distM / 1000) * 65),
      avgPace: formatPace(avgSpeedKmh),
      claimedAreaM2,
      stolenAreaM2,
      stolenFrom,
      shapeType,
      prevRank,
      nextRank,
      tierName: currentTier.name,
    };

    if (distM >= 40 || claimedAreaM2 > 0) {
      setRunSummary(summary);
      setRunHistory((prev) => {
        const next = [summary, ...prev].slice(0, 30);
        try {
          localStorage.setItem(RUNS_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    } else {
      showToast('60m 이상 러닝해야 도형 영토가 생성됩니다');
    }
  };

  const handleMapTapSim = (targetLat, targetLng) => {
    if (!isRunning || !simMode || isPaused) return;
    if (simAnimRef.current) clearInterval(simAnimRef.current);

    const start = lastFixRef.current;
    const dist = haversineMeters(start.lat, start.lng, targetLat, targetLng);
    const steps = Math.max(4, Math.min(26, Math.ceil(dist / 22)));
    let step = 0;

    simAnimRef.current = setInterval(() => {
      step += 1;
      const t = step / steps;
      const lat = start.lat + (targetLat - start.lat) * t;
      const lng = start.lng + (targetLng - start.lng) * t;
      processRunStep(lat, lng, simSpeedKmh);
      if (step >= steps) {
        clearInterval(simAnimRef.current);
        simAnimRef.current = null;
      }
    }, 60);
  };

  const findMyLocationOnce = (silent = false) => {
    setFollowUser(true);
    if (!navigator.geolocation) {
      if (!silent) showToast('위치 기능을 지원하지 않는 환경입니다');
      return;
    }
    if (!silent) showToast('현재 위치를 탐색 중입니다');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setPosition({ lat: latitude, lng: longitude });
        lastFixRef.current = { lat: latitude, lng: longitude, t: Date.now() };
        reseedRivalsAtLocationIfNeeded(latitude, longitude);
        maybeUpdatePlaceName(latitude, longitude, true);
        mapRef.current?.flyTo({
          center: [longitude, latitude],
          zoom: 15.2,
          duration: silent ? 500 : 850,
          essential: true,
        });
        if (!silent) showToast('현재 위치로 이동했습니다');
      },
      (err) => {
        setPlaceName('위치 권한 필요');
        if (!silent) {
          showToast(
            err.code === 1
              ? '위치 권한이 차단되어 있습니다'
              : '위치를 찾지 못했습니다. GPS를 확인해 주세요'
          );
        }
      },
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 8000 }
    );
  };

  useEffect(() => {
    findMyLocationOnce(true);
  }, []);

  const resetAll = () => {
    if (!window.confirm('이번 주 영토와 러닝 기록을 초기화할까요?')) return;
    const fresh = seedRivalPolygonsAround(position.lat, position.lng, weekKey);
    setTerritories(fresh);
    setRunHistory([]);
    try {
      localStorage.setItem(POLY_STORE_KEY, JSON.stringify({ weekKey, list: fresh }));
      localStorage.removeItem(RUNS_KEY);
    } catch {}
    setShowSettings(false);
    showToast('기록이 초기화되었습니다');
  };

  const totalRunKm = useMemo(
    () => runHistory.reduce((acc, r) => acc + (r.distanceKm || 0), 0),
    [runHistory]
  );

  const speedGuard = classifyRunSpeed(liveSpeedKmh);
  const goalPct = Math.min(100, (runDistanceM / (goalKm * 1000)) * 100);
  const liveKcal = Math.round((runDistanceM / 1000) * 65);
  const timeLeftLabel = getLeagueTimeLeftLabel();

  return (
    <div className="relative h-[100dvh] w-full bg-[#06080f] overflow-hidden">
      {/* FULL-SCREEN RETINA 60FPS MAP */}
      <HexRunMap
        position={position}
        territories={territories}
        myOwnerId={myOwnerId}
        liveRunners={liveRunners}
        runPath={runPath}
        livePreviewGeom={livePreview?.geometry || null}
        isRunning={isRunning}
        darkMap={darkMap}
        simMode={simMode}
        followUser={followUser}
        onUserDrag={() => setFollowUser(false)}
        onMapTapSim={handleMapTapSim}
        onTerritoryClick={(info) => setSelectedTerritory(info)}
        mapRefOut={mapRef}
      />

      {/* TOP SUBTLE VIGNETTE (improves glass readability without clutter) */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-28 bg-gradient-to-b from-[#06080f]/75 via-[#06080f]/25 to-transparent z-[400]" />

      {/* PREMIUM FLOATING HEADER */}
      <header className="fixed top-4 left-4 right-4 max-w-[440px] mx-auto flex items-center justify-between gap-2.5 z-[500] pointer-events-none">
        <button
          onClick={() => setShowLeague(true)}
          className="pointer-events-auto group flex items-center gap-3 px-3.5 py-2 rounded-2xl bg-[#0b0f19]/84 backdrop-blur-2xl border border-white/[0.09] shadow-[0_8px_30px_rgba(0,0,0,0.45)] active:scale-[0.98] transition min-w-0"
        >
          <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center shrink-0">
            <Award className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-left min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-bold text-white tabular-nums tracking-tight">
                {formatArea(myAreaM2)}
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-white/[0.08] text-[10px] font-semibold text-emerald-300 tabular-nums">
                #{myRank}
              </span>
              {liveRunners.length > 0 && (
                <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-500/15 text-[10px] font-semibold text-rose-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                  {liveRunners.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 text-[11px] text-slate-400 font-medium truncate">
              <span>{currentTier.name}</span>
              <span className="text-white/20">·</span>
              <span className="truncate max-w-[110px]">{placeName}</span>
            </div>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300 transition shrink-0" />
        </button>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => setDarkMap((v) => !v)}
            className="w-10 h-10 rounded-2xl bg-[#0b0f19]/84 backdrop-blur-2xl border border-white/[0.09] text-slate-300 hover:text-white flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.4)] active:scale-92 transition"
            title="지도 테마 전환"
          >
            {darkMap ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="w-10 h-10 rounded-2xl bg-[#0b0f19]/84 backdrop-blur-2xl border border-white/[0.09] text-slate-300 hover:text-white flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.4)] active:scale-92 transition"
            title="설정"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* SLEEK TOAST NOTIFICATION */}
      {toast && (
        <div className="fixed top-[76px] left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-[#0b0f19]/92 backdrop-blur-2xl border border-white/[0.12] text-slate-100 text-xs font-medium shadow-[0_12px_32px_rgba(0,0,0,0.55)] z-[650] max-w-[88vw] text-center">
          {toast}
        </div>
      )}

      {/* POLYGON INSPECTOR CARD */}
      {selectedTerritory && !isRunning && (
        <div className="fixed top-[80px] left-1/2 -translate-x-1/2 w-[calc(100%-32px)] max-w-[360px] rounded-2xl bg-[#0b0f19]/92 backdrop-blur-2xl border border-white/[0.1] px-4 py-3.5 shadow-[0_16px_40px_rgba(0,0,0,0.55)] z-[550] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{
                  backgroundColor:
                    selectedTerritory.ownerId === myOwnerId
                      ? MY_TERRITORY_COLOR
                      : selectedTerritory.color || '#f43f5e',
                }}
              />
              <span className="text-[13px] font-bold text-white truncate">
                {selectedTerritory.ownerId === myOwnerId
                  ? '내 영토'
                  : `${selectedTerritory.ownerName}의 영토`}
              </span>
              <span className="text-xs font-semibold text-emerald-400 tabular-nums">
                {formatArea(selectedTerritory.areaM2)}
              </span>
              <span className="text-[11px] text-slate-500">
                {timeAgoLabel(selectedTerritory.updatedAt)}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {selectedTerritory.ownerId === myOwnerId
                ? '이번 주 리그 면적에 합산된 영토입니다.'
                : '겹쳐서 도형을 그리면 겹친 영역만큼 탈취할 수 있습니다.'}
            </p>
          </div>
          <button
            onClick={() => setSelectedTerritory(null)}
            className="w-7 h-7 rounded-full bg-white/[0.06] text-slate-400 flex items-center justify-center shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* RECENTER BUTTON (shows emerald active state vs muted unlocked state) */}
      <button
        onClick={() => findMyLocationOnce(false)}
        className={`fixed right-4 bottom-44 w-11 h-11 rounded-2xl backdrop-blur-2xl border flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.45)] active:scale-92 transition z-[500] ${
          followUser
            ? 'bg-[#0b0f19]/88 border-emerald-400/35 text-emerald-400'
            : 'bg-[#0b0f19]/84 border-white/[0.09] text-slate-300'
        }`}
        title="내 위치로 이동"
      >
        <LocateFixed className="w-[18px] h-[18px]" />
      </button>

      {/* BOTTOM DOCK / PRO RUNNING HUD */}
      <footer className="fixed bottom-5 left-4 right-4 max-w-[440px] mx-auto z-[500]">
        {!isRunning ? (
          <div className="space-y-2.5">
            {/* Minimalist Segmented Goal Picker */}
            <div className="flex items-center justify-center gap-2">
              <div className="inline-flex items-center p-1 rounded-full bg-[#0b0f19]/84 backdrop-blur-2xl border border-white/[0.08] shadow-lg">
                {[3, 5, 10].map((km) => (
                  <button
                    key={km}
                    onClick={() => setGoalKm(km)}
                    className={`px-3.5 py-1 rounded-full text-[11px] font-bold tracking-tight transition ${
                      goalKm === km
                        ? 'bg-white text-[#06080f] shadow-xs'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {km}K
                  </button>
                ))}
              </div>
              {simMode && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[10px] font-semibold backdrop-blur-xl">
                  <Footprints className="w-3 h-3" />
                  TEST {simSpeedKmh}km/h
                </span>
              )}
            </div>

            {/* Flagship Obsidian Floating Action Dock */}
            <div className="flex items-center gap-2 p-2 rounded-[26px] bg-[#0b0f19]/88 backdrop-blur-2xl border border-white/[0.09] shadow-[0_16px_48px_rgba(0,0,0,0.55)]">
              <button
                onClick={() => setShowLeague(true)}
                className="w-14 h-13 rounded-[20px] bg-white/[0.05] hover:bg-white/[0.09] text-slate-300 flex flex-col items-center justify-center gap-0.5 active:scale-94 transition shrink-0"
              >
                <Trophy className="w-4 h-4 text-amber-400" />
                <span className="text-[10px] font-semibold">리그</span>
              </button>

              <button
                onClick={startRun}
                className="flex-1 h-13 rounded-[20px] bg-[#10b981] hover:bg-[#34d399] text-[#04130d] font-extrabold text-[15px] tracking-tight shadow-[0_8px_24px_rgba(16,185,129,0.35)] active:scale-[0.98] transition flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4 fill-[#04130d]" />
                러닝 시작
              </button>

              <button
                onClick={() => setShowHistory(true)}
                className="w-14 h-13 rounded-[20px] bg-white/[0.05] hover:bg-white/[0.09] text-slate-300 flex flex-col items-center justify-center gap-0.5 active:scale-94 transition shrink-0"
              >
                <History className="w-4 h-4 text-slate-300" />
                <span className="text-[10px] font-semibold">기록</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Minimal Status Chip */}
            <div className="flex justify-center">
              {loopReady && !isPaused ? (
                <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#10b981] text-[#04130d] shadow-[0_8px_24px_rgba(16,185,129,0.45)]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  출발지 도착 · 종료 시 {formatArea(livePreview?.areaM2 || 0)} 확정
                </div>
              ) : (
                <div
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11px] font-semibold backdrop-blur-2xl border shadow-lg ${
                    isPaused
                      ? 'bg-[#0b0f19]/92 text-slate-300 border-white/12'
                      : speedGuard.status === 'RUNNING'
                      ? 'bg-[#0b0f19]/92 text-emerald-400 border-emerald-400/35'
                      : speedGuard.status === 'OVERSPEED'
                      ? 'bg-rose-600/95 text-white border-rose-400/50'
                      : 'bg-[#0b0f19]/92 text-amber-300 border-amber-400/30'
                  }`}
                >
                  {speedGuard.status === 'OVERSPEED' ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  ) : (
                    <Activity className="w-3.5 h-3.5" />
                  )}
                  <span className="tabular-nums">
                    {isPaused
                      ? '일시정지'
                      : `${speedGuard.label} · ${liveSpeedKmh.toFixed(1)} km/h`}
                  </span>
                </div>
              )}
            </div>

            {/* Pro Athletic Telemetry HUD */}
            <div className="rounded-[28px] bg-[#0b0f19]/92 backdrop-blur-2xl border border-white/[0.09] p-4 shadow-[0_20px_56px_rgba(0,0,0,0.6)]">
              {/* Ultra-thin Goal Progress */}
              <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 mb-1.5">
                <span className="uppercase tracking-wider">GOAL {goalKm}KM</span>
                <span className="text-emerald-400 tabular-nums">{Math.round(goalPct)}%</span>
              </div>
              <div className="w-full h-1 rounded-full bg-white/[0.08] overflow-hidden mb-4">
                <div
                  className="h-full bg-emerald-400 transition-all duration-300 rounded-full"
                  style={{ width: `${goalPct}%` }}
                />
              </div>

              {/* Hero Telemetry Numbers */}
              <div className="grid grid-cols-3 divide-x divide-white/[0.07] text-center mb-4">
                <div className="px-1">
                  <div className="text-[28px] font-black text-white tabular-nums leading-none tracking-tight">
                    {(runDistanceM / 1000).toFixed(2)}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mt-1.5">
                    KM
                  </div>
                </div>
                <div className="px-1">
                  <div className="text-[28px] font-black text-white tabular-nums leading-none tracking-tight">
                    {formatPace(liveSpeedKmh)}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mt-1.5">
                    PACE
                  </div>
                </div>
                <div className="px-1 flex flex-col justify-center">
                  <div className="text-[17px] font-extrabold text-emerald-400 tabular-nums leading-tight tracking-tight">
                    {livePreview ? formatArea(livePreview.areaM2) : '—'}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mt-1.5">
                    TERRITORY
                  </div>
                </div>
              </div>

              {/* Secondary Clean Strip */}
              <div className="flex items-center justify-between px-3.5 py-2 mb-3.5 rounded-xl bg-white/[0.04] text-[11px] font-medium text-slate-300">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  {formatDuration(runElapsedSec)}
                </span>
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Flame className="w-3.5 h-3.5 text-orange-400" />
                  {liveKcal} kcal
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                  <Layers className="w-3.5 h-3.5" />
                  {loopReady ? '루프 완성' : '도형 그리는 중'}
                </span>
              </div>

              {/* Controls */}
              {confirmStop ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setConfirmStop(false)}
                    className="h-12 rounded-2xl bg-white/[0.07] text-slate-200 font-semibold text-sm active:scale-98 transition"
                  >
                    계속 뛰기
                  </button>
                  <button
                    onClick={stopRun}
                    className="h-12 rounded-2xl bg-[#10b981] text-[#04130d] font-extrabold text-sm active:scale-98 transition"
                  >
                    영토 확정하기
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setIsPaused((p) => !p)}
                    className="h-12 rounded-2xl bg-white/[0.07] hover:bg-white/[0.11] text-white font-semibold text-sm flex items-center justify-center gap-1.5 active:scale-98 transition"
                  >
                    {isPaused ? (
                      <Play className="w-4 h-4 fill-white" />
                    ) : (
                      <Pause className="w-4 h-4 fill-white" />
                    )}
                    {isPaused ? '재개' : '일시정지'}
                  </button>
                  <button
                    onClick={() => setConfirmStop(true)}
                    className="h-12 rounded-2xl bg-rose-500/90 hover:bg-rose-500 text-white font-bold text-sm flex items-center justify-center gap-1.5 active:scale-98 transition"
                  >
                    <Square className="w-3.5 h-3.5 fill-white" />
                    종료
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </footer>

      {/* WEEKLY 20-RUNNER LEAGUE SHEET */}
      {showLeague && (
        <div
          className="fixed inset-0 z-[700] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowLeague(false)}
        >
          <div
            className="w-full max-w-[420px] max-h-[84dvh] flex flex-col rounded-t-[30px] sm:rounded-[30px] bg-[#0b0f19] border-t sm:border border-white/[0.1] px-5 pt-3 pb-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/15 mx-auto mb-4" />

            <div className="flex items-start justify-between mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[17px] font-extrabold text-white tracking-tight">
                    {currentTier.name}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-white/[0.07] text-[10px] font-semibold text-slate-300">
                    동네 20인전
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-400 mt-1">
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                    <Clock className="w-3 h-3" /> {timeLeftLabel}
                  </span>
                  <span className="text-white/20">·</span>
                  <span>매주 월요일 리셋</span>
                </div>
              </div>
              <button
                onClick={() => setShowLeague(false)}
                className="w-8 h-8 rounded-full bg-white/[0.06] text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Promotion Status Card */}
            <div
              className={`rounded-2xl px-4 py-3 mb-3.5 border text-xs font-semibold flex items-center justify-between ${
                myRank <= PROMOTE_CUTOFF
                  ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-300'
                  : myRank >= DEMOTE_START
                  ? 'bg-rose-500/10 border-rose-400/25 text-rose-300'
                  : 'bg-white/[0.04] border-white/[0.08] text-slate-200'
              }`}
            >
              <span>
                {myRank <= PROMOTE_CUTOFF
                  ? `현재 ${myRank}위 · 실버 리그 승급권 유지 중`
                  : `현재 ${myRank}위 · 승급권(TOP 5)까지 +${formatArea(areaToPromote)}`}
              </span>
            </div>

            {/* Standings */}
            <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
              {leagueStandings.map((row, idx) => {
                const rank = idx + 1;
                const showPromoteDivider = rank === PROMOTE_CUTOFF + 1;
                const showDemoteDivider = rank === DEMOTE_START;

                return (
                  <React.Fragment key={row.id}>
                    {showPromoteDivider && (
                      <div className="flex items-center gap-2 py-2 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                        <div className="h-px flex-1 bg-emerald-400/20" />
                        <span className="inline-flex items-center gap-1">
                          <ArrowUp className="w-3 h-3" /> TOP 5 승급권
                        </span>
                        <div className="h-px flex-1 bg-emerald-400/20" />
                      </div>
                    )}
                    {showDemoteDivider && (
                      <div className="flex items-center gap-2 py-2 text-[10px] font-bold uppercase tracking-wider text-rose-400">
                        <div className="h-px flex-1 bg-rose-400/20" />
                        <span className="inline-flex items-center gap-1">
                          <ArrowDown className="w-3 h-3" /> 하위 5명 강등권
                        </span>
                        <div className="h-px flex-1 bg-rose-400/20" />
                      </div>
                    )}
                    <div
                      className={`flex items-center justify-between px-3.5 py-2.5 rounded-2xl border ${
                        row.isMe
                          ? 'bg-emerald-500/12 border-emerald-400/35'
                          : 'bg-white/[0.025] border-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-5 text-center text-xs font-bold tabular-nums ${
                            rank <= 3
                              ? 'text-amber-300'
                              : rank <= PROMOTE_CUTOFF
                              ? 'text-emerald-400'
                              : rank >= DEMOTE_START
                              ? 'text-rose-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {rank}
                        </span>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="text-[13px] font-semibold text-white truncate">
                          {row.name}
                          {row.isMe && (
                            <span className="ml-1.5 text-[10px] font-bold text-emerald-400">ME</span>
                          )}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                          {row.pace}
                        </span>
                      </div>
                      <span className="text-xs font-bold text-slate-200 tabular-nums shrink-0">
                        {formatArea(row.areaM2)}
                      </span>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* RUN HISTORY SHEET */}
      {showHistory && (
        <div
          className="fixed inset-0 z-[700] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowHistory(false)}
        >
          <div
            className="w-full max-w-[420px] max-h-[80dvh] flex flex-col rounded-t-[30px] sm:rounded-[30px] bg-[#0b0f19] border-t sm:border border-white/[0.1] px-5 pt-3 pb-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/15 mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-[17px] font-extrabold text-white tracking-tight">러닝 기록</h2>
                <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                  누적 {totalRunKm.toFixed(2)} km · 주간 영토 {formatArea(myAreaM2)}
                </p>
              </div>
              <button
                onClick={() => setShowHistory(false)}
                className="w-8 h-8 rounded-full bg-white/[0.06] text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {runHistory.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                아직 완료한 러닝 기록이 없습니다. 첫 도형을 그려보세요.
              </div>
            ) : (
              <div className="space-y-2 overflow-y-auto flex-1 pr-1">
                {runHistory.map((r) => (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-between"
                  >
                    <div>
                      <div className="text-[13px] font-bold text-white tabular-nums">
                        {r.distanceKm.toFixed(2)} km
                        <span className="text-slate-500 font-normal mx-1.5">·</span>
                        {r.avgPace}/km
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {r.date} · {r.placeName} · {formatDuration(r.elapsedSec || 0)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/12 text-emerald-400 text-xs font-bold tabular-nums">
                        +{formatArea(r.claimedAreaM2 || 0)}
                      </span>
                      <button
                        onClick={() => downloadRunShareCard(r, myAreaM2, myRank)}
                        className="w-8 h-8 rounded-xl bg-white/[0.06] text-slate-300 flex items-center justify-center active:scale-92"
                        title="인증 카드 저장"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SETTINGS SHEET */}
      {showSettings && (
        <div
          className="fixed inset-0 z-[700] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="w-full max-w-[420px] max-h-[85dvh] overflow-y-auto rounded-t-[30px] sm:rounded-[30px] bg-[#0b0f19] border-t sm:border border-white/[0.1] px-5 pt-3 pb-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/15 mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[17px] font-extrabold text-white tracking-tight">설정</h2>
              <button
                onClick={() => setShowSettings(false)}
                className="w-8 h-8 rounded-full bg-white/[0.06] text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Rule Summary */}
            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4 mb-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                도형 땅따먹기 · 주간 리그 규칙
              </div>
              <ul className="text-xs text-slate-300 space-y-1.5 leading-relaxed">
                <li>• 뛰어서 한 바퀴 도형을 그리면 안쪽 면적 전체가 내 영토</li>
                <li>• 남의 영토를 겹쳐 그리면 겹친 조각만 잘라서 탈취</li>
                <li>• 매주 월요일 리셋되는 동네 20인 리그 (TOP 5 승급)</li>
                <li>• 차량·자전거·킥보드(20km/h↑)는 자동 차단</li>
              </ul>
            </div>

            {/* Indoor Simulator */}
            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4 mb-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-2">
                  <Footprints className="w-4 h-4 text-amber-400" />
                  실내 테스트 조깅 모드
                </span>
                <button
                  onClick={() => setSimMode((v) => !v)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition ${
                    simMode ? 'bg-amber-400 text-[#06080f]' : 'bg-white/[0.08] text-slate-400'
                  }`}
                >
                  {simMode ? 'ON' : 'OFF'}
                </button>
              </div>
              {simMode && (
                <div className="mt-3 space-y-2">
                  <p className="text-[11px] text-slate-400">
                    러닝 시작 후 지도를 3~4곳 탭해서 도형을 그린 뒤 종료를 누르세요.
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { label: '걷기 4km/h', v: 4 },
                      { label: '러닝 10.5km/h', v: 10.5 },
                      { label: '차량 38km/h', v: 38 },
                    ].map((opt) => (
                      <button
                        key={opt.v}
                        onClick={() => setSimSpeedKmh(opt.v)}
                        className={`py-2 rounded-xl text-[11px] font-semibold border transition ${
                          simSpeedKmh === opt.v
                            ? 'bg-white text-[#06080f] border-white'
                            : 'bg-white/[0.04] text-slate-300 border-white/[0.08]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Account Sync */}
            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4 mb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-3">
                <Cloud className="w-4 h-4 text-emerald-400" />
                실시간 리그 동기화 계정
              </div>
              {user ? (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <User className="w-4 h-4 text-slate-300" />
                    <span className="text-xs font-semibold text-white">{myOwnerName}</span>
                  </div>
                  <button
                    onClick={async () => {
                      await signOutUser();
                      setUser(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.07] text-xs font-semibold text-slate-300 inline-flex items-center gap-1"
                  >
                    <LogOut className="w-3.5 h-3.5" /> 로그아웃
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    onClick={() => signInWithOAuth('kakao').then((r) => r.error && showToast(r.error.message))}
                    className="w-full py-2.5 rounded-xl bg-[#FEE500] text-[#191919] font-bold text-xs"
                  >
                    카카오로 시작하기
                  </button>
                  <button
                    onClick={() => signInWithOAuth('google').then((r) => r.error && showToast(r.error.message))}
                    className="w-full py-2.5 rounded-xl bg-white text-[#06080f] font-bold text-xs"
                  >
                    Google로 계속하기
                  </button>
                  {!isSupabaseConfigured && (
                    <p className="text-[10px] text-slate-500">
                      Supabase 연결 시 멀티플레이어 실시간 동기화가 활성화됩니다.
                    </p>
                  )}
                </div>
              )}
            </div>

            <button
              onClick={resetAll}
              className="w-full py-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> 이번 주 영토 및 기록 초기화
            </button>
          </div>
        </div>
      )}

      {/* POST-RUN CLAIM SUMMARY MODAL */}
      {runSummary && (
        <div
          className="fixed inset-0 z-[750] bg-black/75 backdrop-blur-sm flex items-center justify-center p-5"
          onClick={() => setRunSummary(null)}
        >
          <div
            className="w-full max-w-[350px] rounded-[30px] bg-[#0b0f19] border border-white/[0.12] p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/25 text-emerald-400 flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-extrabold text-white tracking-tight">영토 확정 완료</h2>
            <p className="text-xs text-slate-400 mt-1 flex items-center justify-center gap-1">
              <MapPin className="w-3 h-3" /> {runSummary.placeName} · {runSummary.date}
            </p>

            {runSummary.prevRank > runSummary.nextRank && (
              <div className="mt-3 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-bold">
                <ArrowUp className="w-3.5 h-3.5" />
                주간 리그 순위 상승 #{runSummary.prevRank} → #{runSummary.nextRank}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 my-5">
              <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3.5">
                <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                  DISTANCE
                </div>
                <div className="text-base font-extrabold text-white tabular-nums mt-1">
                  {runSummary.distanceKm.toFixed(2)} km
                </div>
                <div className="text-[11px] text-slate-400 tabular-nums">{runSummary.avgPace}/km</div>
              </div>
              <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3.5">
                <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                  CLAIMED
                </div>
                <div className="text-base font-extrabold text-emerald-400 tabular-nums mt-1">
                  +{formatArea(runSummary.claimedAreaM2)}
                </div>
                <div className="text-[11px] text-slate-400">
                  {runSummary.shapeType === 'LOOP' ? '폐곡선 루프' : '코스 영토'}
                </div>
              </div>
              <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3.5">
                <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                  CARVED
                </div>
                <div className="text-base font-extrabold text-amber-300 tabular-nums mt-1 inline-flex items-center gap-1">
                  <Swords className="w-3.5 h-3.5" />
                  {formatArea(runSummary.stolenAreaM2)}
                </div>
                {runSummary.stolenFrom?.length > 0 && (
                  <div className="text-[10px] text-slate-400 truncate mt-0.5">
                    {runSummary.stolenFrom.join(', ')}
                  </div>
                )}
              </div>
              <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3.5">
                <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                  LEAGUE
                </div>
                <div className="text-base font-extrabold text-white tabular-nums mt-1">
                  #{runSummary.nextRank} <span className="text-xs text-slate-500">/ 20</span>
                </div>
                <div className="text-[11px] text-emerald-400">{currentTier.name}</div>
              </div>
            </div>

            <div className="space-y-2">
              <button
                onClick={() => {
                  downloadRunShareCard(runSummary, myAreaM2, runSummary.nextRank);
                  showToast('인증 카드가 저장되었습니다');
                }}
                className="w-full h-12 rounded-2xl bg-[#10b981] text-[#04130d] font-extrabold text-sm flex items-center justify-center gap-1.5 active:scale-98 transition"
              >
                <Download className="w-4 h-4" />
                인증 카드 저장
              </button>
              <button
                onClick={() => setRunSummary(null)}
                className="w-full h-11 rounded-2xl bg-white/[0.07] text-slate-200 font-semibold text-sm active:scale-98 transition"
              >
                지도로 돌아가기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
