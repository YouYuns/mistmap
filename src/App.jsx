import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Cloud,
  Clock,
  Download,
  Flame,
  Footprints,
  Gauge,
  History,
  LocateFixed,
  LogOut,
  Moon,
  Pause,
  Play,
  Settings,
  Square,
  Sun,
  Target,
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
  const currentTier = LEAGUE_TIERS[0]; // Starts in Bronze League

  const [user, setUser] = useState(null);
  const myOwnerId = user?.id || getLocalUid();
  const myOwnerName = user?.user_metadata?.name || user?.email?.split('@')[0] || '나';

  const [territories, setTerritories] = useState(() => loadWeeklyTerritories(weekKey));
  const [runHistory, setRunHistory] = useState(() => loadRunHistory());
  const [position, setPosition] = useState(DEFAULT_POS);
  const [placeName, setPlaceName] = useState('위치 확인 중...');
  const [darkMap, setDarkMap] = useState(true);
  const [followUser, setFollowUser] = useState(true);
  const [toast, setToast] = useState(null);

  // Active running session state
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [goalKm, setGoalKm] = useState(3);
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
    }, 2800);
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
            showToast(`⚔️ ${polyRow.ownerName}님이 영토 ${formatArea(res.stolenAreaM2)}를 잘라먹었습니다!`);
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

  // 1-second stopwatch (respects pause)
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
        showToast(`🚫 ${Math.round(speedKmh)}km/h 속도 초과 · 차/자전거 점령 차단!`);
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
      showToast(`🔥 ${completedKm}km 돌파! (${formatPace(speedKmh)}/km)`);
    }
    if (!goalReachedRef.current && nextDist >= goalKm * 1000) {
      goalReachedRef.current = true;
      fogSound.chest();
      showToast(`🎯 오늘 목표 ${goalKm}km 달성!`);
    }

    const nextPath = [...runPathRef.current, { lat, lng }];
    runPathRef.current = nextPath;
    setRunPath(nextPath);

    // Update live drawing shape preview
    const preview = previewPolygonFromRunPath(nextPath);
    setLivePreview(preview);

    // Check if runner returned near the start flag to close the loop!
    const ready = isReadyToCloseLoop(nextPath, nextDist);
    setLoopReady(ready);
    if (ready && !loopHintShownRef.current) {
      loopHintShownRef.current = true;
      fogSound.chest();
      showToast('🔄 출발지 도착! 종료를 누르면 그린 도형이 내 영토로 확정됩니다!');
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
      showToast('🧪 테스트 조깅 시작! 지도를 여러 곳 탭해 도형을 그려보세요');
      return;
    }

    if (!navigator.geolocation) {
      showToast('GPS를 지원하지 않는 환경입니다 (설정에서 테스트 조깅 사용 가능)');
      return;
    }

    showToast('🏃 러닝 시작! 한 바퀴 도형을 그리면 안쪽 전체가 내 영토!');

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
        mapRef.current?.flyTo({ center: [longitude, latitude], zoom: 15.5, duration: 800 });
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
            showToast('위치 권한을 허용해 주세요 (주소창 왼쪽 자물쇠)');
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

  // Weekly 20-runner league standings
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
    }, 65);
  };

  const findMyLocationOnce = (silent = false) => {
    setFollowUser(true);
    if (!navigator.geolocation) {
      if (!silent) showToast('이 브라우저에서는 위치 기능을 지원하지 않습니다');
      return;
    }
    if (!silent) showToast('내 위치를 찾는 중...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setPosition({ lat: latitude, lng: longitude });
        lastFixRef.current = { lat: latitude, lng: longitude, t: Date.now() };
        reseedRivalsAtLocationIfNeeded(latitude, longitude);
        maybeUpdatePlaceName(latitude, longitude, true);
        mapRef.current?.jumpTo({ center: [longitude, latitude], zoom: 15.2 });
        if (!silent) showToast('내 위치로 이동했습니다');
      },
      (err) => {
        setPlaceName('위치 권한 필요');
        if (!silent) {
          showToast(
            err.code === 1
              ? '위치 권한이 차단되어 있습니다 (주소창 왼쪽 자물쇠에서 허용)'
              : '위치를 찾지 못했습니다. GPS를 켜고 다시 눌러주세요'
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
    <div className="relative h-[100dvh] w-full bg-[#070b14] overflow-hidden">
      {/* FULL-SCREEN WEBGL POLYGON TURF MAP */}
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
        onMapTapSim={handleMapTapSim}
        onTerritoryClick={(info) => setSelectedTerritory(info)}
        mapRefOut={mapRef}
      />

      {/* TOP FLOATING BAR — Weekly League Rank + Total Area + Neighborhood */}
      <header className="fixed top-4 left-4 right-4 max-w-[460px] mx-auto flex items-center justify-between gap-2 z-[500] pointer-events-none">
        <button
          onClick={() => setShowLeague(true)}
          className="pointer-events-auto flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-950/88 backdrop-blur-xl border border-white/15 shadow-xl active:scale-95 transition min-w-0"
        >
          <span className="text-sm leading-none shrink-0">{currentTier.badge}</span>
          <span className="px-1.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300 text-[10px] font-black shrink-0">
            #{myRank} / 20
          </span>
          <span className="text-xs font-extrabold text-white whitespace-nowrap tabular-nums">
            {formatArea(myAreaM2)}
          </span>
          <span className="text-white/25">·</span>
          <span className="text-xs font-semibold text-slate-300 truncate max-w-[85px]">
            {placeName}
          </span>
          {liveRunners.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500/25 text-rose-300 text-[10px] font-black">
              LIVE {liveRunners.length}
            </span>
          )}
        </button>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => setDarkMap((v) => !v)}
            className="w-10 h-10 rounded-full bg-slate-950/88 backdrop-blur-xl border border-white/15 text-slate-200 flex items-center justify-center shadow-xl active:scale-90"
            title="다크/라이트 지도 전환"
          >
            {darkMap ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="w-10 h-10 rounded-full bg-slate-950/88 backdrop-blur-xl border border-white/15 text-white flex items-center justify-center shadow-xl active:scale-90"
            title="설정 · 로그인 · 테스트"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* TOAST */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-slate-950/95 backdrop-blur-md border border-white/15 text-white text-xs font-bold shadow-2xl z-[650] max-w-[90vw] text-center">
          {toast}
        </div>
      )}

      {/* POLYGON TERRITORY OWNER POPUP */}
      {selectedTerritory && !isRunning && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 w-[calc(100%-32px)] max-w-[350px] rounded-2xl bg-slate-950/94 backdrop-blur-xl border border-white/15 px-4 py-3 shadow-2xl z-[550] flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-full shrink-0"
                style={{
                  backgroundColor:
                    selectedTerritory.ownerId === myOwnerId
                      ? MY_TERRITORY_COLOR
                      : selectedTerritory.color || '#f43f5e',
                }}
              />
              <span className="text-xs font-extrabold text-white">
                {selectedTerritory.ownerId === myOwnerId
                  ? '내 영토'
                  : `${selectedTerritory.ownerName}의 영토`}
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-white/10 text-[10px] font-black text-emerald-300">
                {formatArea(selectedTerritory.areaM2)}
              </span>
              <span className="text-[10px] text-slate-400">
                {timeAgoLabel(selectedTerritory.updatedAt)}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {selectedTerritory.ownerId === myOwnerId
                ? '이번 주 리그에 합산된 내 영토입니다'
                : '이 위를 겹쳐서 한 바퀴 그리면 겹친 만큼 잘라먹을 수 있어요!'}
            </p>
          </div>
          <button onClick={() => setSelectedTerritory(null)} className="text-slate-400 p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* RIGHT RECENTER BUTTON */}
      <button
        onClick={() => findMyLocationOnce(false)}
        className="fixed right-4 bottom-40 w-11 h-11 rounded-full bg-slate-950/88 backdrop-blur-xl border border-white/15 text-white flex items-center justify-center shadow-xl active:scale-90 z-[500]"
        title="내 위치로"
      >
        <LocateFixed className="w-5 h-5" />
      </button>

      {/* BOTTOM RUNNING CONSOLE */}
      <footer className="fixed bottom-5 left-4 right-4 max-w-[440px] mx-auto z-[500]">
        {!isRunning ? (
          <div className="space-y-2.5">
            {/* Goal Picker + Promotion Hint Pill */}
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950/82 backdrop-blur-xl border border-white/12 shadow-lg">
                <Target className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-[11px] font-bold text-slate-300 mr-1">목표</span>
                {[3, 5, 10].map((km) => (
                  <button
                    key={km}
                    onClick={() => setGoalKm(km)}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-black transition ${
                      goalKm === km ? 'bg-emerald-400 text-slate-950' : 'text-slate-400'
                    }`}
                  >
                    {km}km
                  </button>
                ))}
              </div>
              {simMode && (
                <span className="px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                  🧪 {simSpeedKmh}km/h
                </span>
              )}
            </div>

            {/* Golden 3-Button Action Bar */}
            <div className="flex items-center justify-between gap-2.5 p-2 rounded-full bg-slate-950/90 backdrop-blur-xl border border-white/15 shadow-2xl">
              <button
                onClick={() => setShowLeague(true)}
                className="w-14 h-14 rounded-full bg-white/8 text-amber-300 flex flex-col items-center justify-center active:scale-90 transition shrink-0"
              >
                <Trophy className="w-4 h-4" />
                <span className="text-[10px] font-bold mt-0.5 text-slate-200">리그</span>
              </button>

              <button
                onClick={startRun}
                className="flex-1 h-14 rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 font-black text-base tracking-wide shadow-[0_8px_28px_rgba(16,185,129,0.45)] active:scale-97 transition flex items-center justify-center gap-2"
              >
                <Play className="w-5 h-5 fill-slate-950" />
                러닝 시작
              </button>

              <button
                onClick={() => setShowHistory(true)}
                className="w-14 h-14 rounded-full bg-white/8 text-cyan-300 flex flex-col items-center justify-center active:scale-90 transition shrink-0"
              >
                <History className="w-4 h-4" />
                <span className="text-[10px] font-bold mt-0.5 text-slate-200">기록</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {/* Loop Complete Banner OR Speed Guard Banner */}
            <div className="flex justify-center">
              {loopReady && !isPaused ? (
                <div className="px-4 py-1.5 rounded-full text-xs font-black bg-emerald-400 text-slate-950 border border-white/40 shadow-[0_0_20px_rgba(52,211,153,0.6)] animate-bounce">
                  🔄 출발지 도착! 종료하면 {formatArea(livePreview?.areaM2 || 0)} 영토 확정!
                </div>
              ) : (
                <div
                  className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold flex items-center gap-1.5 shadow-lg backdrop-blur-md border ${
                    isPaused
                      ? 'bg-slate-900/95 text-slate-300 border-white/20'
                      : speedGuard.status === 'RUNNING'
                      ? 'bg-emerald-400 text-slate-950 border-emerald-200'
                      : speedGuard.status === 'OVERSPEED'
                      ? 'bg-rose-600 text-white border-rose-300 animate-pulse'
                      : 'bg-slate-950/90 text-amber-300 border-amber-400/40'
                  }`}
                >
                  {speedGuard.status === 'OVERSPEED' ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  ) : (
                    <Gauge className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isPaused
                      ? '일시정지됨'
                      : `${speedGuard.label} · ${liveSpeedKmh.toFixed(1)} km/h`}
                  </span>
                </div>
              )}
            </div>

            {/* Pro Running Telemetry Card */}
            <div className="rounded-3xl bg-slate-950/92 backdrop-blur-xl border border-white/15 p-4 shadow-2xl">
              {/* Goal Progress Bar */}
              <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 mb-1">
                <span>목표 {goalKm}km</span>
                <span className="text-emerald-400">{Math.round(goalPct)}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden mb-3">
                <div
                  className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-300"
                  style={{ width: `${goalPct}%` }}
                />
              </div>

              {/* Big Hero Numbers */}
              <div className="grid grid-cols-3 gap-2 text-center mb-3.5">
                <div>
                  <div className="text-2xl font-black text-white tabular-nums leading-none">
                    {(runDistanceM / 1000).toFixed(2)}
                  </div>
                  <div className="text-[10px] font-bold text-slate-400 mt-1">거리 (km)</div>
                </div>
                <div>
                  <div className="text-2xl font-black text-cyan-300 tabular-nums leading-none">
                    {formatPace(liveSpeedKmh)}
                  </div>
                  <div className="text-[10px] font-bold text-slate-400 mt-1">페이스 (/km)</div>
                </div>
                <div>
                  <div className="text-lg font-black text-emerald-400 tabular-nums leading-tight">
                    {livePreview ? formatArea(livePreview.areaM2) : '그리는 중'}
                  </div>
                  <div className="text-[10px] font-bold text-slate-400 mt-1">예상 도형 영토</div>
                </div>
              </div>

              {/* Secondary mini stats */}
              <div className="flex items-center justify-around text-[11px] font-bold text-slate-300 py-2 mb-3 rounded-xl bg-white/[0.04]">
                <span className="tabular-nums">⏱ {formatDuration(runElapsedSec)}</span>
                <span className="flex items-center gap-1 tabular-nums">
                  <Flame className="w-3.5 h-3.5 text-orange-400" /> {liveKcal} kcal
                </span>
                <span className="text-emerald-300">
                  {loopReady ? '✅ 루프 완성' : '📍 한 바퀴 돌기'}
                </span>
              </div>

              {/* Pause + Safe 2-Tap Stop */}
              {confirmStop ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setConfirmStop(false)}
                    className="py-3 rounded-2xl bg-white/10 text-white font-bold text-sm"
                  >
                    계속 뛰기
                  </button>
                  <button
                    onClick={stopRun}
                    className="py-3 rounded-2xl bg-emerald-400 text-slate-950 font-black text-sm"
                  >
                    종료 · 영토 확정
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setIsPaused((p) => !p)}
                    className="py-3 rounded-2xl bg-white/10 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 active:scale-97"
                  >
                    {isPaused ? <Play className="w-4 h-4 fill-white" /> : <Pause className="w-4 h-4 fill-white" />}
                    {isPaused ? '재개' : '일시정지'}
                  </button>
                  <button
                    onClick={() => setConfirmStop(true)}
                    className="py-3 rounded-2xl bg-rose-500/90 text-white font-black text-sm flex items-center justify-center gap-1.5 active:scale-97"
                  >
                    <Square className="w-4 h-4 fill-white" />
                    종료 · 점령
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </footer>

      {/* WEEKLY 20-RUNNER LEAGUE MODAL (Duolingo-style) */}
      {showLeague && (
        <div
          className="fixed inset-0 z-[700] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowLeague(false)}
        >
          <div
            className="w-full max-w-[420px] max-h-[84dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0e1424] border-t sm:border border-white/12 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* League Header */}
            <div className="flex items-start justify-between mb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xl">{currentTier.badge}</span>
                  <h2 className="text-base font-black text-white">{currentTier.name}</h2>
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold text-slate-300">
                    동네 20인전
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1">
                  <span className="flex items-center gap-1 text-amber-300 font-bold">
                    <Clock className="w-3 h-3" /> {timeLeftLabel}
                  </span>
                  <span>·</span>
                  <span>매주 월요일 00시 리셋</span>
                </div>
              </div>
              <button onClick={() => setShowLeague(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* My Promotion Status Banner */}
            <div
              className={`rounded-2xl px-3.5 py-2.5 mb-3 border text-xs font-bold flex items-center justify-between ${
                myRank <= PROMOTE_CUTOFF
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : myRank >= DEMOTE_START
                  ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                  : 'bg-white/[0.04] border-white/10 text-slate-200'
              }`}
            >
              <span>
                {myRank <= PROMOTE_CUTOFF
                  ? `🎉 현재 #${myRank}위 · 실버 리그 승급권!`
                  : `현재 #${myRank}위 · 승급권(TOP 5)까지 +${formatArea(areaToPromote)}`}
              </span>
            </div>

            {/* 20-Runner Standings List */}
            <div className="space-y-1.5 overflow-y-auto flex-1 pr-0.5">
              {leagueStandings.map((row, idx) => {
                const rank = idx + 1;
                const showPromoteDivider = rank === PROMOTE_CUTOFF + 1;
                const showDemoteDivider = rank === DEMOTE_START;

                return (
                  <React.Fragment key={row.id}>
                    {showPromoteDivider && (
                      <div className="flex items-center gap-2 py-1.5 text-[10px] font-black text-emerald-400">
                        <div className="h-px flex-1 bg-emerald-400/30" />
                        <span className="flex items-center gap-0.5">
                          <ArrowUp className="w-3 h-3" /> TOP 5 승급권
                        </span>
                        <div className="h-px flex-1 bg-emerald-400/30" />
                      </div>
                    )}
                    {showDemoteDivider && (
                      <div className="flex items-center gap-2 py-1.5 text-[10px] font-black text-rose-400">
                        <div className="h-px flex-1 bg-rose-400/30" />
                        <span className="flex items-center gap-0.5">
                          <ArrowDown className="w-3 h-3" /> 하위 5명 강등권
                        </span>
                        <div className="h-px flex-1 bg-rose-400/30" />
                      </div>
                    )}
                    <div
                      className={`flex items-center justify-between px-3 py-2.5 rounded-2xl border ${
                        row.isMe
                          ? 'bg-emerald-500/18 border-emerald-400/50'
                          : 'bg-white/[0.03] border-white/8'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-6 text-center text-xs font-black ${
                            rank <= 3
                              ? 'text-amber-300'
                              : rank <= PROMOTE_CUTOFF
                              ? 'text-emerald-300'
                              : rank >= DEMOTE_START
                              ? 'text-rose-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {rank}
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="text-xs font-bold text-white truncate">
                          {row.name} {row.isMe ? '(나)' : ''}
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0">{row.pace}</span>
                      </div>
                      <span className="text-xs font-black text-emerald-300 tabular-nums shrink-0">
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

      {/* RUN HISTORY MODAL */}
      {showHistory && (
        <div
          className="fixed inset-0 z-[700] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowHistory(false)}
        >
          <div
            className="w-full max-w-[420px] max-h-[80dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0e1424] border-t sm:border border-white/12 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-base font-extrabold text-white">내 러닝 기록</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  누적 {totalRunKm.toFixed(2)}km · 이번 주 영토 {formatArea(myAreaM2)}
                </p>
              </div>
              <button onClick={() => setShowHistory(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            {runHistory.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                아직 완료한 러닝 기록이 없습니다. 첫 도형을 그려보세요!
              </div>
            ) : (
              <div className="space-y-2 overflow-y-auto flex-1">
                {runHistory.map((r) => (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-extrabold text-white">
                        {r.distanceKm.toFixed(2)}km · {r.avgPace}/km
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {r.date} · {r.placeName} · {formatDuration(r.elapsedSec || 0)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs font-black">
                        +{formatArea(r.claimedAreaM2 || 0)}
                      </span>
                      <button
                        onClick={() => downloadRunShareCard(r, myAreaM2, myRank)}
                        className="p-2 rounded-lg bg-white/8 text-slate-200 active:scale-90"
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

      {/* SETTINGS / LOGIN / INDOOR TEST SHEET */}
      {showSettings && (
        <div
          className="fixed inset-0 z-[700] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="w-full max-w-[420px] max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#0e1424] border-t sm:border border-white/12 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-extrabold text-white">설정 · 계정 · 테스트</h2>
              <button onClick={() => setShowSettings(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 mb-3 text-xs text-slate-300 space-y-1.5">
              <div className="font-extrabold text-emerald-300 mb-1">🏃 도형 땅따먹기 × 주간 리그 규칙</div>
              <div>• 뛰어서 <strong>한 바퀴 도형</strong>을 그리면 안쪽 면적 전체가 내 영토!</div>
              <div>• 남의 영토를 겹쳐 그리면 <strong>겹친 조각만 잘라서 뺏어옴!</strong></div>
              <div>• <strong>매주 월요일 리셋</strong>되는 동네 20인 리그 (TOP 5 승급)</div>
              <div>• <strong>차량·자전거·킥보드(20km/h↑)</strong>는 자동 차단</div>
            </div>

            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 mb-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Footprints className="w-4 h-4 text-amber-300" /> 실내 테스트 조깅 모드
                </span>
                <button
                  onClick={() => setSimMode((v) => !v)}
                  className={`px-3 py-1 rounded-full text-[11px] font-black transition ${
                    simMode ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {simMode ? 'ON' : 'OFF'}
                </button>
              </div>
              {simMode && (
                <div className="mt-2 space-y-1.5">
                  <p className="text-[11px] text-slate-400">
                    러닝 시작 후 지도를 3~4번 탭해서 도형을 그린 뒤 종료를 눌러보세요!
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
                        className={`py-1.5 rounded-lg text-[10px] font-bold border ${
                          simSpeedKmh === opt.v
                            ? 'bg-white text-slate-950 border-white'
                            : 'bg-slate-900 text-slate-300 border-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 mb-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-cyan-400" /> 실시간 리그 동기화 계정
                </span>
              </div>
              {user ? (
                <div className="flex items-center justify-between mt-2">
                  <div className="flex items-center gap-2">
                    <User className="w-4 h-4 text-cyan-300" />
                    <span className="text-xs font-bold text-white">{myOwnerName}</span>
                  </div>
                  <button
                    onClick={async () => {
                      await signOutUser();
                      setUser(null);
                    }}
                    className="px-3 py-1 rounded-lg bg-white/10 text-xs font-bold text-slate-200 flex items-center gap-1"
                  >
                    <LogOut className="w-3.5 h-3.5" /> 로그아웃
                  </button>
                </div>
              ) : (
                <div className="space-y-2 mt-2">
                  <button
                    onClick={() => signInWithOAuth('kakao').then((r) => r.error && showToast(r.error.message))}
                    className="w-full py-2.5 rounded-xl bg-[#FEE500] text-[#191919] font-extrabold text-xs"
                  >
                    카카오로 시작하기
                  </button>
                  <button
                    onClick={() => signInWithOAuth('google').then((r) => r.error && showToast(r.error.message))}
                    className="w-full py-2.5 rounded-xl bg-white text-slate-900 font-extrabold text-xs"
                  >
                    Google로 계속하기
                  </button>
                  {!isSupabaseConfigured && (
                    <p className="text-[10px] text-amber-300/80">※ Supabase 키 연결 시 멀티플레이어 동기화 활성화</p>
                  )}
                </div>
              )}
            </div>

            <button
              onClick={resetAll}
              className="w-full py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" /> 이번 주 영토 및 기록 초기화
            </button>
          </div>
        </div>
      )}

      {/* POST-RUN POLYGON CLAIM SUMMARY + SHAREABLE CARD */}
      {runSummary && (
        <div
          className="fixed inset-0 z-[750] bg-black/75 backdrop-blur-xs flex items-center justify-center p-5"
          onClick={() => setRunSummary(null)}
        >
          <div
            className="w-full max-w-[350px] rounded-3xl bg-[#0e1424] border border-emerald-400/40 p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-emerald-400/20 text-emerald-300 flex items-center justify-center mx-auto mb-2.5">
              <Trophy className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-black text-white">도형 영토 확정!</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {runSummary.placeName} · {runSummary.date}
            </p>

            {runSummary.prevRank > runSummary.nextRank && (
              <div className="mt-3 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-400/20 border border-emerald-400/40 text-emerald-300 text-xs font-black">
                🚀 주간 리그 순위 상승! #{runSummary.prevRank} → #{runSummary.nextRank}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 my-4">
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                <div className="text-[10px] text-slate-400">뛴 거리 · 페이스</div>
                <div className="text-base font-black text-cyan-300">
                  {runSummary.distanceKm.toFixed(2)} km
                </div>
                <div className="text-[10px] font-bold text-slate-300">{runSummary.avgPace}/km</div>
              </div>
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                <div className="text-[10px] text-slate-400">새로 그린 영토</div>
                <div className="text-base font-black text-emerald-400">
                  +{formatArea(runSummary.claimedAreaM2)}
                </div>
                <div className="text-[10px] font-bold text-slate-300">
                  {runSummary.shapeType === 'LOOP' ? '🔄 폐곡선 루프' : '🛣️ 코스 영토'}
                </div>
              </div>
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                <div className="text-[10px] text-slate-400">상대 영토 잘라먹기</div>
                <div className="text-base font-black text-amber-300">
                  ⚔️ {formatArea(runSummary.stolenAreaM2)}
                </div>
                {runSummary.stolenFrom?.length > 0 && (
                  <div className="text-[10px] text-amber-200/80 truncate">
                    {runSummary.stolenFrom.join(', ')}
                  </div>
                )}
              </div>
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                <div className="text-[10px] text-slate-400">주간 리그 순위</div>
                <div className="text-base font-black text-white">
                  #{runSummary.nextRank} <span className="text-xs text-slate-400">/ 20</span>
                </div>
                <div className="text-[10px] font-bold text-emerald-300">{currentTier.name}</div>
              </div>
            </div>

            <div className="space-y-2">
              <button
                onClick={() => {
                  downloadRunShareCard(runSummary, myAreaM2, runSummary.nextRank);
                  showToast('📸 러닝 인증 카드가 저장되었습니다!');
                }}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 font-black text-sm flex items-center justify-center gap-1.5 active:scale-95"
              >
                <Download className="w-4 h-4" />
                러닝 인증 카드 저장 (인스타·카톡)
              </button>
              <button
                onClick={() => setRunSummary(null)}
                className="w-full py-3 rounded-2xl bg-white/10 text-white font-bold text-sm active:scale-95"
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
