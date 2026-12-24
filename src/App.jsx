import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  BookOpen,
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
  Navigation,
  Pause,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Sun,
  Swords,
  Trash2,
  Trophy,
  Upload,
  User,
  Volume2,
  VolumeX,
  Watch,
  X,
} from 'lucide-react';
import HexRunMap from './components/HexRunMap';
import OnboardingModal from './components/OnboardingModal';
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
  computePersonalBests,
  computeRunningStreak,
  computeWeeklyChart,
  computeWeeklyMissions,
  getTerritoryCenter,
  sampleRunPath,
} from './geo/runStats';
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
  classifyGpsSignal,
  classifyRunSpeed,
  formatDuration,
  formatPace,
  formatPaceFromSec,
  MAX_GPS_ACCURACY_M,
} from './geo/runGuard';
import { downloadRunShareCard } from './geo/shareCard';
import { fogSound } from './geo/sound';
import { voiceCoach } from './geo/voiceCoach';
import { parseWatchGpxText } from './geo/watchGpxImport';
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
const POLY_STORE_KEY = 'mistmap_poly_territories_v3';
const RUNS_KEY = 'mistmap_poly_runs_v2';
const LOCAL_UID_KEY = 'hexrun_local_uid';
const ONBOARD_KEY = 'looprun_onboarded_v1';
const NICKNAME_KEY = 'looprun_nickname_v1';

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
  const [customNickname, setCustomNickname] = useState(() => {
    try {
      return localStorage.getItem(NICKNAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const myOwnerId = user?.id || getLocalUid();
  const myOwnerName =
    customNickname.trim() || user?.user_metadata?.name || user?.email?.split('@')[0] || '나';

  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return !localStorage.getItem(ONBOARD_KEY);
    } catch {
      return false;
    }
  });

  const [territories, setTerritories] = useState(() => loadWeeklyTerritories(weekKey));
  const [runHistory, setRunHistory] = useState(() => loadRunHistory());
  const [position, setPosition] = useState(DEFAULT_POS);
  const [placeName, setPlaceName] = useState('위치 확인 중');
  const [darkMap, setDarkMap] = useState(false);
  const [followUser, setFollowUser] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(() => voiceCoach.enabled);
  const [toast, setToast] = useState(null);

  // Countdown + Active running session state
  const [countdownSec, setCountdownSec] = useState(0);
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
  const [gpsAccuracyM, setGpsAccuracyM] = useState(null);
  const [autoPauseEnabled, setAutoPauseEnabled] = useState(true);
  const [isAutoPaused, setIsAutoPaused] = useState(false);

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
  const gpxInputRef = useRef(null);
  const realtimeChannelRef = useRef(null);
  const watchIdRef = useRef(null);
  const wakeLockRef = useRef(null);
  const lastFixRef = useRef({ lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng, t: Date.now() });
  const lastGeoRef = useRef({ lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng });
  const runPathRef = useRef([]);
  const runDistanceRef = useRef(0);
  const runElapsedRef = useRef(0);
  const splitsRef = useRef([]);
  const lastSplitSecRef = useRef(0);
  const stillSinceRef = useRef(null);
  const autoPauseEnabledRef = useRef(true);
  const simModeRef = useRef(false);
  const lastKmAnnouncedRef = useRef(0);
  const goalReachedRef = useRef(false);
  const loopHintShownRef = useRef(false);
  const lastOverspeedSpokenRef = useRef(0);
  const hasSeededAtUserLocRef = useRef(false);
  const simAnimRef = useRef(null);
  const pausedRef = useRef(false);

  pausedRef.current = isPaused;
  runElapsedRef.current = runElapsedSec;
  autoPauseEnabledRef.current = autoPauseEnabled;
  simModeRef.current = simMode;

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2600);
  };

  const finishOnboarding = () => {
    try {
      localStorage.setItem(ONBOARD_KEY, '1');
    } catch {}
    setShowOnboarding(false);
  };

  const toggleVoiceCoach = () => {
    const next = !voiceEnabled;
    setVoiceEnabled(next);
    voiceCoach.setEnabled(next);
    showToast(next ? '음성 코치가 켜졌습니다' : '음성 코치가 꺼졌습니다');
  };

  const handleNicknameChange = (val) => {
    const trimmed = val.slice(0, 12);
    setCustomNickname(trimmed);
    try {
      localStorage.setItem(NICKNAME_KEY, trimmed);
    } catch {}
  };

  // Screen Wake Lock while actively running
  useEffect(() => {
    let active = true;
    const acquireLock = async () => {
      try {
        if ('wakeLock' in navigator && isRunning && !isPaused) {
          const sentinel = await navigator.wakeLock.request('screen');
          if (active) wakeLockRef.current = sentinel;
          else sentinel.release();
        }
      } catch {
        // ignore if unsupported or battery saver blocks wakeLock
      }
    };
    const releaseLock = () => {
      try {
        wakeLockRef.current?.release();
        wakeLockRef.current = null;
      } catch {}
    };

    if (isRunning && !isPaused) acquireLock();
    else releaseLock();

    return () => {
      active = false;
      releaseLock();
    };
  }, [isRunning, isPaused]);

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
    if (!isRunning || isPaused || isAutoPaused) return;
    const timer = setInterval(() => {
      setRunElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning, isPaused, isAutoPaused]);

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

  const processRunStep = (lat, lng, forcedSpeedKmh = null, accuracyM = null) => {
    if (pausedRef.current) return;
    if (accuracyM !== null) {
      setGpsAccuracyM(accuracyM);
      // Filter out wild outdoor GPS spikes (>55m) during real runs so polygons stay razor-clean
      if (forcedSpeedKmh === null && accuracyM > MAX_GPS_ACCURACY_M) return;
    }

    const now = Date.now();
    const prev = lastFixRef.current;
    const distM = prev ? haversineMeters(prev.lat, prev.lng, lat, lng) : 0;
    const dtSec = Math.max(0.25, (now - prev.t) / 1000);
    const speedKmh = forcedSpeedKmh !== null ? forcedSpeedKmh : (distM / dtSec) * 3.6;

    // Traffic-light Auto-Pause (only for real outdoor runs)
    if (!simModeRef.current && autoPauseEnabledRef.current) {
      if (speedKmh < 1.5) {
        if (!stillSinceRef.current) stillSinceRef.current = now;
        if (now - stillSinceRef.current >= 6000) {
          setIsAutoPaused(true);
        }
      } else {
        stillSinceRef.current = null;
        setIsAutoPaused(false);
      }
    }

    lastFixRef.current = { lat, lng, t: now };
    setPosition({ lat, lng });
    setLiveSpeedKmh(speedKmh);
    maybeUpdatePlaceName(lat, lng, false);

    const guard = classifyRunSpeed(speedKmh);
    if (!guard.allowed) {
      if (guard.status === 'OVERSPEED') {
        showToast(`${Math.round(speedKmh)}km/h 속도 초과 — 차량·자전거 차단`);
        if (now - lastOverspeedSpokenRef.current > 10000) {
          lastOverspeedSpokenRef.current = now;
          voiceCoach.speak('속도가 너무 빠릅니다. 러닝 속도로 뛰어주세요.');
        }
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
      const nowElapsed = runElapsedRef.current;
      const splitSec = Math.max(120, nowElapsed - lastSplitSecRef.current);
      lastSplitSecRef.current = nowElapsed;
      const splitPace = formatPaceFromSec(splitSec);
      splitsRef.current = [...splitsRef.current, { km: completedKm, pace: splitPace, elapsedSec: nowElapsed }];

      fogSound.chest();
      showToast(`${completedKm}km 돌파 · 구간 페이스 ${splitPace}/km`);
      voiceCoach.speak(`${completedKm}킬로미터 돌파했습니다.`);
    }
    if (!goalReachedRef.current && nextDist >= goalKm * 1000) {
      goalReachedRef.current = true;
      fogSound.chest();
      showToast(`오늘 목표 ${goalKm}km 달성`);
      voiceCoach.speak(`오늘 목표 ${goalKm}킬로미터를 달성했습니다!`);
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
      voiceCoach.speak('출발지에 도착했습니다. 종료하면 영토가 확정됩니다.');
    }
  };

  const beginRunTracking = () => {
    fogSound.ensure();
    fogSound.chest();
    setSelectedTerritory(null);
    setIsRunning(true);
    setIsPaused(false);
    setIsAutoPaused(false);
    setConfirmStop(false);
    setRunElapsedSec(0);
    setRunDistanceM(0);
    runDistanceRef.current = 0;
    runElapsedRef.current = 0;
    splitsRef.current = [];
    lastSplitSecRef.current = 0;
    stillSinceRef.current = null;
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
      showToast('실내 테스트 시작 — 지도를 3~4곳 탭해 도형을 그려보세요');
      return;
    }

    voiceCoach.speak('러닝을 시작합니다. 한 바퀴 도형을 그려보세요.');

    if (!navigator.geolocation) {
      showToast('GPS를 지원하지 않는 기기입니다 (설정에서 테스트 모드 사용 가능)');
      return;
    }

    showToast('러닝 시작 — 한 바퀴 도형을 그리면 안쪽 전체가 내 영토');

    let firstFix = true;
    const onPos = (pos) => {
      const { latitude, longitude, speed, accuracy } = pos.coords;
      const gpsSpeedKmh = typeof speed === 'number' && speed >= 0 ? speed * 3.6 : null;
      if (typeof accuracy === 'number') setGpsAccuracyM(accuracy);

      if (firstFix) {
        firstFix = false;
        lastFixRef.current = { lat: latitude, lng: longitude, t: Date.now() };
        setPosition({ lat: latitude, lng: longitude });
        runPathRef.current = [{ lat: latitude, lng: longitude }];
        setRunPath([{ lat: latitude, lng: longitude }]);
        reseedRivalsAtLocationIfNeeded(latitude, longitude);
        maybeUpdatePlaceName(latitude, longitude, true);
        mapRef.current?.flyTo({ center: [longitude, latitude], zoom: 15.5, duration: 850 });
      } else {
        processRunStep(latitude, longitude, gpsSpeedKmh, accuracy ?? null);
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

  // Trigger 3-2-1 athletic countdown for real runs (skip countdown in indoor simMode)
  const triggerStartRun = () => {
    fogSound.ensure();
    if (simMode) {
      beginRunTracking();
      return;
    }
    setCountdownSec(3);
    fogSound.reveal();
  };

  useEffect(() => {
    if (countdownSec <= 0) return;
    const t = setTimeout(() => {
      if (countdownSec === 1) {
        setCountdownSec(0);
        beginRunTracking();
      } else {
        fogSound.reveal();
        setCountdownSec((c) => c - 1);
      }
    }, 850);
    return () => clearTimeout(t);
  }, [countdownSec]);

  const leagueStandings = useMemo(
    () => buildWeeklyLeagueStandings(territories, myOwnerId, myOwnerName, leagueRivals),
    [territories, myOwnerId, myOwnerName, leagueRivals]
  );

  const territoryByOwnerId = useMemo(() => {
    const map = new Map();
    for (const t of territories) {
      if (!t?.ownerId || !t?.geometry) continue;
      const prev = map.get(t.ownerId);
      if (!prev || (t.areaM2 || 0) > (prev.areaM2 || 0)) {
        map.set(t.ownerId, t);
      }
    }
    return map;
  }, [territories]);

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

  const flyToRivalTerritory = (row) => {
    const terr = territoryByOwnerId.get(row.id);
    if (!terr) return;
    const center = getTerritoryCenter(terr.geometry);
    if (!center) return;
    setShowLeague(false);
    setFollowUser(false);
    setSelectedTerritory(terr);
    mapRef.current?.flyTo({
      center: [center.lng, center.lat],
      zoom: 15.6,
      duration: 900,
      essential: true,
    });
    showToast(`${row.name}님의 영토로 이동했습니다`);
  };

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
      voiceCoach.speak('러닝 완료! 새로운 영토가 확정되었습니다.');
    }

    setIsRunning(false);
    setIsPaused(false);
    setIsAutoPaused(false);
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
      splits: splitsRef.current,
      path: sampleRunPath(runPathRef.current, 42),
    };

    if (distM >= 25 || claimedAreaM2 > 0) {
      setRunSummary(summary);
      setRunHistory((prev) => {
        const next = [summary, ...prev].slice(0, 30);
        try {
          localStorage.setItem(RUNS_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    } else {
      showToast('30m 이상 러닝해야 도형 영토가 생성됩니다');
    }
  };

  const handleMapTapSim = (targetLat, targetLng) => {
    if (!isRunning || !simMode || isPaused) return;
    if (simAnimRef.current) clearInterval(simAnimRef.current);

    const start = lastFixRef.current;
    const dist = haversineMeters(start.lat, start.lng, targetLat, targetLng);
    const steps = Math.max(4, Math.min(24, Math.ceil(dist / 20)));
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
    }, 55);
  };

  const findMyLocationOnce = (silent = false) => {
    setFollowUser(true);
    if (!navigator.geolocation) {
      if (!silent) showToast('위치 기능을 지원하지 않는 환경입니다');
      return;
    }
    if (!silent) showToast('현재 위치를 찾는 중입니다');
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

  const handleWatchGpxUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseWatchGpxText(text);
      const built = buildPolygonFromRunPath(parsed.path);
      if (!built) {
        showToast('GPX 경로로 유효한 영토 도형을 만들 수 없습니다');
        return;
      }

      const prevRank = myRank;
      const result = claimPolygonTerritory(
        territories,
        built.geometry,
        myOwnerId,
        myOwnerName,
        MY_TERRITORY_COLOR,
        weekKey
      );
      setTerritories(result.territories);

      const updatedStandings = buildWeeklyLeagueStandings(
        result.territories,
        myOwnerId,
        myOwnerName,
        leagueRivals
      );
      const nextRank = updatedStandings.findIndex((r) => r.isMe) + 1;

      if (result.newTerritory && user) {
        insertPolygonTerritory(result.newTerritory);
      }

      const center = getTerritoryCenter(built.geometry);
      if (center) {
        setFollowUser(false);
        mapRef.current?.flyTo({
          center: [center.lng, center.lat],
          zoom: 15.2,
          duration: 900,
          essential: true,
        });
      }

      const summary = {
        id: Date.now(),
        date: parsed.date,
        placeName: `워치 연동 (${file.name.replace(/\.gpx$/i, '').slice(0, 14)})`,
        distanceKm: parsed.distanceKm,
        elapsedSec: parsed.elapsedSec,
        kcal: Math.round(parsed.distanceKm * 65),
        avgPace: parsed.avgPace,
        claimedAreaM2: result.claimedAreaM2,
        stolenAreaM2: result.stolenAreaM2,
        stolenFrom: result.stolenFrom,
        shapeType: built.shapeType,
        prevRank,
        nextRank,
        tierName: currentTier.name,
        splits: [],
        path: sampleRunPath(parsed.path, 42),
      };

      setRunSummary(summary);
      setRunHistory((prev) => {
        const next = [summary, ...prev].slice(0, 30);
        try {
          localStorage.setItem(RUNS_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
      setShowSettings(false);
      setShowHistory(false);
      fogSound.chest();
      showToast(`워치 기록 반영 완료! +${formatArea(result.claimedAreaM2)}`);
    } catch (err) {
      showToast(err?.message || 'GPX 파일을 처리하지 못했습니다');
    }
  };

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
  const weeklyChart = useMemo(() => computeWeeklyChart(runHistory), [runHistory]);
  const weeklyMissions = useMemo(
    () => computeWeeklyMissions(runHistory, weeklyChart.weekTotalKm),
    [runHistory, weeklyChart.weekTotalKm]
  );
  const runningStreak = useMemo(() => computeRunningStreak(runHistory), [runHistory]);
  const personalBests = useMemo(() => computePersonalBests(runHistory), [runHistory]);
  const gpsSignal = classifyGpsSignal(gpsAccuracyM);

  const speedGuard = classifyRunSpeed(liveSpeedKmh);
  const paceZoneLabel =
    liveSpeedKmh < 5.5
      ? '워밍업'
      : liveSpeedKmh < 9.5
      ? '이지 조깅'
      : liveSpeedKmh < 13.5
      ? '템포런'
      : '질주';
  const goalPct = Math.min(100, (runDistanceM / (goalKm * 1000)) * 100);
  const liveKcal = Math.round((runDistanceM / 1000) * 65);
  const timeLeftLabel = getLeagueTimeLeftLabel();

  const predictedRankIfStolen = useMemo(() => {
    if (!selectedTerritory || selectedTerritory.ownerId === myOwnerId) return null;
    const projectedArea = myAreaM2 + (selectedTerritory.areaM2 || 0);
    const higherCount = leagueStandings.filter(
      (r) => !r.isMe && r.id !== selectedTerritory.ownerId && r.areaM2 > projectedArea
    ).length;
    return higherCount + 1;
  }, [selectedTerritory, myOwnerId, myAreaM2, leagueStandings]);

  return (
    <div className="relative h-[100dvh] w-full bg-[#F2F4F7] overflow-hidden">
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

      {/* CLEAN WILLU x APPLE MAPS FLOATING HEADER (safe-area aware) */}
      <header
        className="fixed left-4 right-4 max-w-[440px] mx-auto flex items-start justify-between gap-2.5 z-[500] pointer-events-none"
        style={{ top: 'max(16px, env(safe-area-inset-top))' }}
      >
        <button
          onClick={() => setShowLeague(true)}
          className="pointer-events-auto group flex items-center gap-3 px-3 py-2.5 rounded-[22px] bg-white/95 backdrop-blur-xl border border-[#191F28]/[0.06] shadow-[0_8px_28px_rgba(25,31,40,0.09)] active:scale-[0.98] transition min-w-0"
        >
          <img
            src="/icon-192.png"
            alt="LOOPRUN"
            className="w-9 h-9 rounded-[12px] shadow-xs shrink-0"
          />
          <div className="text-left min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[14px] font-extrabold text-[#191F28] tabular-nums tracking-tight">
                {formatArea(myAreaM2)}
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-[#F3F0FF] text-[10px] font-bold text-[#6C5CE7] tabular-nums">
                #{myRank}
              </span>
              {liveRunners.length > 0 && (
                <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#FFF0F3] text-[10px] font-bold text-[#FF4769]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FF4769] animate-pulse" />
                  {liveRunners.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 text-[11px] text-[#6B7684] font-medium truncate">
              <span>{currentTier.name}</span>
              <span className="text-[#D1D6DB]">·</span>
              <span className="truncate max-w-[105px]">{placeName}</span>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#B0B8C1] group-hover:text-[#6B7684] transition shrink-0" />
        </button>

        {/* Apple Maps Style Grouped Vertical Control Capsule (Theme · Recenter · Settings) */}
        <div className="pointer-events-auto flex flex-col rounded-2xl bg-white/95 backdrop-blur-xl border border-[#191F28]/[0.07] shadow-[0_8px_28px_rgba(25,31,40,0.1)] divide-y divide-[#191F28]/[0.06] overflow-hidden">
          <button
            onClick={() => findMyLocationOnce(false)}
            className={`w-10 h-10 flex items-center justify-center active:bg-[#F2F4F6] transition ${
              followUser ? 'text-[#6C5CE7]' : 'text-[#4E5968]'
            }`}
            title="내 위치로"
          >
            <LocateFixed className="w-[17px] h-[17px]" />
          </button>
          <button
            onClick={() => setDarkMap((v) => !v)}
            className="w-10 h-10 text-[#4E5968] flex items-center justify-center active:bg-[#F2F4F6] transition"
            title="지도 테마 전환"
          >
            {darkMap ? <Sun className="w-[17px] h-[17px]" /> : <Moon className="w-[17px] h-[17px]" />}
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="w-10 h-10 text-[#4E5968] flex items-center justify-center active:bg-[#F2F4F6] transition"
            title="설정"
          >
            <SlidersHorizontal className="w-[17px] h-[17px]" />
          </button>
        </div>
      </header>

      {/* CLEAN TOAST */}
      {toast && (
        <div
          className="fixed left-1/2 -translate-x-1/2 px-4 py-2.5 rounded-full bg-[#191F28]/92 backdrop-blur-xl text-white text-xs font-medium shadow-[0_12px_32px_rgba(25,31,40,0.22)] z-[650] max-w-[88vw] text-center"
          style={{ top: 'calc(max(16px, env(safe-area-inset-top)) + 64px)' }}
        >
          {toast}
        </div>
      )}

      {/* POLYGON INSPECTOR CARD */}
      {selectedTerritory && !isRunning && (
        <div
          className="fixed left-1/2 -translate-x-1/2 w-[calc(100%-32px)] max-w-[360px] rounded-[22px] bg-white/96 backdrop-blur-xl border border-[#191F28]/[0.07] px-4 py-3.5 shadow-[0_14px_36px_rgba(25,31,40,0.14)] z-[550] flex items-center justify-between gap-3"
          style={{ top: 'calc(max(16px, env(safe-area-inset-top)) + 68px)' }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{
                  backgroundColor:
                    selectedTerritory.ownerId === myOwnerId
                      ? MY_TERRITORY_COLOR
                      : selectedTerritory.color || '#FF6B81',
                }}
              />
              <span className="text-[13px] font-bold text-[#191F28] truncate">
                {selectedTerritory.ownerId === myOwnerId
                  ? `${myOwnerName}의 영토`
                  : `${selectedTerritory.ownerName}의 영토`}
              </span>
              <span className="text-xs font-bold text-[#6C5CE7] tabular-nums">
                {formatArea(selectedTerritory.areaM2)}
              </span>
              <span className="text-[11px] text-[#8B95A1]">
                {timeAgoLabel(selectedTerritory.updatedAt)}
              </span>
            </div>
            <p className="text-[11px] text-[#6B7684] mt-1">
              {selectedTerritory.ownerId === myOwnerId ? (
                '이번 주 리그 면적에 합산된 영토입니다.'
              ) : predictedRankIfStolen && predictedRankIfStolen < myRank ? (
                <span>
                  이 영토 탈취 시 예상 순위{' '}
                  <strong className="text-[#6C5CE7]">
                    #{myRank} → #{predictedRankIfStolen}
                  </strong>
                </span>
              ) : (
                '겹쳐서 한 바퀴 도형을 그리면 겹친 만큼 탈취할 수 있어요.'
              )}
            </p>
          </div>
          <button
            onClick={() => setSelectedTerritory(null)}
            className="w-7 h-7 rounded-full bg-[#F2F4F6] text-[#6B7684] flex items-center justify-center shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* BOTTOM UNIFIED WILLU-STYLE CARD DOCK / RUNNING HUD */}
      <footer
        className="fixed left-4 right-4 max-w-[440px] mx-auto z-[500]"
        style={{ bottom: 'max(20px, env(safe-area-inset-bottom))' }}
      >
        {!isRunning ? (
          <div className="space-y-2">
            {simMode && (
              <div className="flex justify-center">
                <button
                  onClick={() => setSimMode(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F3F0FF] border border-[#6C5CE7]/25 text-[#6C5CE7] text-[11px] font-bold shadow-sm"
                >
                  <Footprints className="w-3 h-3" />
                  테스트 모드 ({simSpeedKmh}km/h)
                  <X className="w-3 h-3 ml-0.5" />
                </button>
              </div>
            )}

            {/* Ultra-Clean Single-Row Floating Pill Dock */}
            <div className="flex items-center gap-2 p-2 rounded-[26px] bg-white/96 backdrop-blur-xl border border-[#191F28]/[0.06] shadow-[0_14px_42px_rgba(25,31,40,0.12)]">
              <button
                onClick={() => setShowLeague(true)}
                className="w-13 h-13 rounded-[20px] bg-[#F7F8FA] hover:bg-[#EFF1F5] text-[#4E5968] flex flex-col items-center justify-center gap-0.5 active:scale-94 transition shrink-0"
              >
                <Trophy className="w-4 h-4 text-[#6C5CE7]" />
                <span className="text-[10px] font-bold">리그</span>
              </button>

              <div className="flex-1 flex items-center gap-1.5 h-13">
                <button
                  onClick={triggerStartRun}
                  className="flex-1 h-full rounded-[20px] bg-[#6C5CE7] hover:bg-[#5B4CE6] text-white font-bold text-[15px] tracking-tight shadow-[0_8px_22px_rgba(108,92,231,0.28)] active:scale-[0.98] transition flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>러닝 시작</span>
                </button>
                <button
                  onClick={() => setGoalKm((g) => (g === 3 ? 5 : g === 5 ? 10 : 3))}
                  className="w-11 h-full rounded-[18px] bg-[#F3F0FF] text-[#6C5CE7] font-extrabold text-[11px] flex flex-col items-center justify-center leading-tight active:scale-94 transition shrink-0"
                  title="목표 거리 변경 (3K · 5K · 10K)"
                >
                  <span className="text-[9px] font-semibold opacity-70">목표</span>
                  <span>{goalKm}K</span>
                </button>
              </div>

              <button
                onClick={() => setShowHistory(true)}
                className="w-13 h-13 rounded-[20px] bg-[#F7F8FA] hover:bg-[#EFF1F5] text-[#4E5968] flex flex-col items-center justify-center gap-0.5 active:scale-94 transition shrink-0"
              >
                <History className="w-4 h-4 text-[#4E5968]" />
                <span className="text-[10px] font-bold">기록</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Status Pill + Quick Audio Coach Mute */}
            <div className="flex items-center justify-center gap-1.5">
              {loopReady && !isPaused ? (
                <div className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold bg-[#6C5CE7] text-white shadow-[0_8px_24px_rgba(108,92,231,0.38)]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  출발지 도착 · 종료 시 {formatArea(livePreview?.areaM2 || 0)} 확정
                </div>
              ) : (
                <div
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11px] font-bold backdrop-blur-xl border shadow-sm ${
                    isPaused
                      ? 'bg-white/95 text-[#6B7684] border-[#191F28]/10'
                      : speedGuard.status === 'RUNNING'
                      ? 'bg-white/95 text-[#6C5CE7] border-[#6C5CE7]/25'
                      : speedGuard.status === 'OVERSPEED'
                      ? 'bg-[#FF4769] text-white border-[#FF4769]'
                      : 'bg-white/95 text-[#4E5968] border-[#191F28]/10'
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
                      : isAutoPaused
                      ? '신호 대기 · 자동 일시정지'
                      : speedGuard.status === 'RUNNING'
                      ? `${paceZoneLabel} · ${liveSpeedKmh.toFixed(1)} km/h`
                      : `${speedGuard.label} · ${liveSpeedKmh.toFixed(1)} km/h`}
                  </span>
                </div>
              )}

              {!simMode && (
                <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/95 border border-[#191F28]/[0.08] text-[10px] font-bold text-[#4E5968] shadow-sm">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: gpsSignal.color }}
                  />
                  <span>{gpsSignal.level === 'GOOD' ? 'GPS' : gpsSignal.label}</span>
                </div>
              )}

              <button
                onClick={toggleVoiceCoach}
                className="w-8 h-8 rounded-full bg-white/95 border border-[#191F28]/[0.08] text-[#4E5968] flex items-center justify-center shadow-sm active:scale-90"
                title="음성 코치 전환"
              >
                {voiceEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#6C5CE7]" /> : <VolumeX className="w-3.5 h-3.5 text-[#8B95A1]" />}
              </button>
            </div>

            {/* Clean White Telemetry Card */}
            <div className="rounded-[28px] bg-white/96 backdrop-blur-xl border border-[#191F28]/[0.07] p-4 shadow-[0_18px_48px_rgba(25,31,40,0.14)]">
              <div className="flex items-center justify-between text-[10px] font-bold text-[#8B95A1] mb-1.5">
                <span className="uppercase tracking-wider">GOAL {goalKm}KM</span>
                <span className="text-[#6C5CE7] tabular-nums">{Math.round(goalPct)}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#F2F4F6] overflow-hidden mb-4">
                <div
                  className="h-full bg-[#6C5CE7] transition-all duration-300 rounded-full"
                  style={{ width: `${goalPct}%` }}
                />
              </div>

              <div className="grid grid-cols-3 divide-x divide-[#F2F4F6] text-center mb-4">
                <div className="px-1">
                  <div className="text-[28px] font-black text-[#191F28] tabular-nums leading-none tracking-tight">
                    {(runDistanceM / 1000).toFixed(2)}
                  </div>
                  <div className="text-[10px] font-semibold text-[#8B95A1] uppercase tracking-wider mt-1.5">
                    KM
                  </div>
                </div>
                <div className="px-1">
                  <div className="text-[28px] font-black text-[#191F28] tabular-nums leading-none tracking-tight">
                    {formatPace(liveSpeedKmh)}
                  </div>
                  <div className="text-[10px] font-semibold text-[#8B95A1] uppercase tracking-wider mt-1.5">
                    PACE
                  </div>
                </div>
                <div className="px-1 flex flex-col justify-center">
                  <div className="text-[17px] font-extrabold text-[#6C5CE7] tabular-nums leading-tight tracking-tight">
                    {livePreview ? formatArea(livePreview.areaM2) : '—'}
                  </div>
                  <div className="text-[10px] font-semibold text-[#8B95A1] uppercase tracking-wider mt-1.5">
                    TERRITORY
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2 mb-3.5 rounded-xl bg-[#F7F8FA] text-[11px] font-semibold text-[#4E5968]">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-[#8B95A1]" />
                  {formatDuration(runElapsedSec)}
                </span>
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Flame className="w-3.5 h-3.5 text-[#FF6B81]" />
                  {liveKcal} kcal
                </span>
                <span className="inline-flex items-center gap-1 text-[#6C5CE7] font-bold">
                  <Layers className="w-3.5 h-3.5" />
                  {loopReady ? '루프 완성' : '도형 그리는 중'}
                </span>
              </div>

              {confirmStop ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setConfirmStop(false)}
                    className="h-12 rounded-2xl bg-[#F2F4F6] text-[#4E5968] font-bold text-sm active:scale-98 transition"
                  >
                    계속 뛰기
                  </button>
                  <button
                    onClick={stopRun}
                    className="h-12 rounded-2xl bg-[#6C5CE7] text-white font-bold text-sm active:scale-98 transition"
                  >
                    영토 확정하기
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setIsPaused((p) => !p)}
                    className="h-12 rounded-2xl bg-[#F2F4F6] hover:bg-[#E5E8EB] text-[#191F28] font-bold text-sm flex items-center justify-center gap-1.5 active:scale-98 transition"
                  >
                    {isPaused ? (
                      <Play className="w-4 h-4 fill-[#191F28]" />
                    ) : (
                      <Pause className="w-4 h-4 fill-[#191F28]" />
                    )}
                    {isPaused ? '재개' : '일시정지'}
                  </button>
                  <button
                    onClick={() => setConfirmStop(true)}
                    className="h-12 rounded-2xl bg-[#191F28] hover:bg-[#333D4B] text-white font-bold text-sm flex items-center justify-center gap-1.5 active:scale-98 transition"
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

      {/* 3-2-1 ATHLETIC COUNTDOWN OVERLAY (Nike Run Club / 런데이 Style) */}
      {countdownSec > 0 && (
        <div className="fixed inset-0 z-[850] bg-white/92 backdrop-blur-xl flex flex-col items-center justify-center p-6">
          <div className="text-xs font-extrabold tracking-[0.2em] text-[#6C5CE7] uppercase mb-3">
            GET READY
          </div>
          <div className="text-[116px] font-black text-[#191F28] leading-none tabular-nums tracking-tighter">
            {countdownSec}
          </div>
          <p className="text-sm font-medium text-[#6B7684] mt-4">
            한 바퀴 도형을 그려 내 영토를 만들어보세요
          </p>
          <div className="flex items-center gap-2.5 mt-10">
            <button
              onClick={() => setCountdownSec(0)}
              className="px-5 py-2.5 rounded-full bg-[#F2F4F6] text-[#4E5968] text-xs font-bold"
            >
              취소
            </button>
            <button
              onClick={() => {
                setCountdownSec(0);
                beginRunTracking();
              }}
              className="px-6 py-2.5 rounded-full bg-[#6C5CE7] text-white text-xs font-bold shadow-[0_6px_18px_rgba(108,92,231,0.32)]"
            >
              바로 시작
            </button>
          </div>
        </div>
      )}

      {/* FIRST-VISIT ONBOARDING MODAL */}
      {showOnboarding && <OnboardingModal onFinish={finishOnboarding} />}

      {/* WEEKLY 20-RUNNER LEAGUE SHEET (Tap nearby rival to fly to their turf!) */}
      {showLeague && (
        <div
          className="fixed inset-0 z-[700] bg-[#191F28]/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowLeague(false)}
        >
          <div
            className="w-full max-w-[420px] max-h-[84dvh] flex flex-col rounded-t-[30px] sm:rounded-[30px] bg-white px-5 pt-3 pb-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-[#E5E8EB] mx-auto mb-4" />

            <div className="flex items-start justify-between mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[18px] font-extrabold text-[#191F28] tracking-tight">
                    {currentTier.name}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-[#F3F0FF] text-[11px] font-bold text-[#6C5CE7]">
                    동네 20인전
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-[#6B7684] mt-1">
                  <span className="inline-flex items-center gap-1 text-[#6C5CE7] font-bold">
                    <Clock className="w-3 h-3" /> {timeLeftLabel}
                  </span>
                  <span className="text-[#D1D6DB]">·</span>
                  <span>매주 월요일 리셋</span>
                </div>
              </div>
              <button
                onClick={() => setShowLeague(false)}
                className="w-8 h-8 rounded-full bg-[#F2F4F6] text-[#6B7684] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`rounded-2xl px-4 py-3 mb-3.5 text-xs font-bold flex items-center justify-between ${
                myRank <= PROMOTE_CUTOFF
                  ? 'bg-[#F3F0FF] text-[#6C5CE7]'
                  : myRank >= DEMOTE_START
                  ? 'bg-[#FFF0F3] text-[#FF4769]'
                  : 'bg-[#F7F8FA] text-[#4E5968]'
              }`}
            >
              <span>
                {myRank <= PROMOTE_CUTOFF
                  ? `현재 ${myRank}위 · 실버 리그 승급권 유지 중`
                  : `현재 ${myRank}위 · 승급권(TOP 5)까지 +${formatArea(areaToPromote)}`}
              </span>
            </div>

            <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
              {leagueStandings.map((row, idx) => {
                const rank = idx + 1;
                const showPromoteDivider = rank === PROMOTE_CUTOFF + 1;
                const showDemoteDivider = rank === DEMOTE_START;
                const hasMapTurf = !row.isMe && territoryByOwnerId.has(row.id);

                return (
                  <React.Fragment key={row.id}>
                    {showPromoteDivider && (
                      <div className="flex items-center gap-2 py-2 text-[10px] font-bold uppercase tracking-wider text-[#6C5CE7]">
                        <div className="h-px flex-1 bg-[#E9E4FF]" />
                        <span className="inline-flex items-center gap-1">
                          <ArrowUp className="w-3 h-3" /> TOP 5 승급권
                        </span>
                        <div className="h-px flex-1 bg-[#E9E4FF]" />
                      </div>
                    )}
                    {showDemoteDivider && (
                      <div className="flex items-center gap-2 py-2 text-[10px] font-bold uppercase tracking-wider text-[#FF4769]">
                        <div className="h-px flex-1 bg-[#FFE1E7]" />
                        <span className="inline-flex items-center gap-1">
                          <ArrowDown className="w-3 h-3" /> 하위 5명 강등권
                        </span>
                        <div className="h-px flex-1 bg-[#FFE1E7]" />
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={!hasMapTurf}
                      onClick={() => hasMapTurf && flyToRivalTerritory(row)}
                      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl border text-left transition ${
                        row.isMe
                          ? 'bg-[#F8F6FF] border-[#6C5CE7]/30'
                          : hasMapTurf
                          ? 'bg-[#F9FAFB] border-transparent hover:bg-[#F3F0FF]/60 active:scale-[0.99]'
                          : 'bg-[#F9FAFB] border-transparent opacity-90'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-5 text-center text-xs font-extrabold tabular-nums ${
                            rank <= 3
                              ? 'text-[#6C5CE7]'
                              : rank <= PROMOTE_CUTOFF
                              ? 'text-[#191F28]'
                              : rank >= DEMOTE_START
                              ? 'text-[#FF4769]'
                              : 'text-[#8B95A1]'
                          }`}
                        >
                          {rank}
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="text-[13px] font-bold text-[#191F28] truncate">
                          {row.name}
                          {row.isMe && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#6C5CE7] text-white text-[9px] font-bold">
                              ME
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-[#8B95A1] tabular-nums shrink-0">
                          {row.pace}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold text-[#191F28] tabular-nums">
                          {formatArea(row.areaM2)}
                        </span>
                        {hasMapTurf && (
                          <Navigation className="w-3.5 h-3.5 text-[#6C5CE7]" title="지도에서 영토 보기" />
                        )}
                      </div>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* RUN HISTORY + WEEKLY ACTIVITY REPORT SHEET */}
      {showHistory && (
        <div
          className="fixed inset-0 z-[700] bg-[#191F28]/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowHistory(false)}
        >
          <div
            className="w-full max-w-[420px] max-h-[85dvh] flex flex-col rounded-t-[30px] sm:rounded-[30px] bg-white px-5 pt-3 pb-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-[#E5E8EB] mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-[18px] font-extrabold text-[#191F28] tracking-tight">러닝 리포트</h2>
                <p className="text-xs text-[#6B7684] mt-0.5 tabular-nums">
                  누적 {totalRunKm.toFixed(2)} km · 주간 영토 {formatArea(myAreaM2)}
                </p>
              </div>
              <button
                onClick={() => setShowHistory(false)}
                className="w-8 h-8 rounded-full bg-[#F2F4F6] text-[#6B7684] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 pr-1 space-y-4">
              {/* 7-Day Activity Bar Chart (Strava / Apple Fitness Style) */}
              <div className="rounded-2xl bg-[#F7F8FA] p-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <div className="text-[11px] font-bold text-[#8B95A1]">최근 7일 러닝</div>
                    <div className="text-lg font-extrabold text-[#191F28] tabular-nums">
                      {weeklyChart.weekTotalKm.toFixed(2)} km
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F3F0FF] text-[#6C5CE7] text-[11px] font-bold">
                    <Flame className="w-3.5 h-3.5" />
                    {runningStreak}일 연속
                  </div>
                </div>
                <div className="grid grid-cols-7 gap-2 items-end h-20 pt-2">
                  {weeklyChart.days.map((d) => {
                    const heightPct = d.km > 0 ? Math.max(14, (d.km / weeklyChart.maxKm) * 100) : 8;
                    return (
                      <div key={d.key} className="flex flex-col items-center gap-1.5 h-full justify-end">
                        <div className="w-full flex items-end justify-center flex-1">
                          <div
                            className={`w-full max-w-[20px] rounded-full transition-all ${
                              d.km > 0
                                ? d.isToday
                                  ? 'bg-[#6C5CE7]'
                                  : 'bg-[#6C5CE7]/45'
                                : 'bg-[#E5E8EB]'
                            }`}
                            style={{ height: `${heightPct}%` }}
                            title={`${d.km}km`}
                          />
                        </div>
                        <span
                          className={`text-[10px] font-bold ${
                            d.isToday ? 'text-[#6C5CE7]' : 'text-[#8B95A1]'
                          }`}
                        >
                          {d.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Personal Best 3-Stat Strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl bg-[#F7F8FA] p-3 text-center">
                  <div className="text-[10px] font-semibold text-[#8B95A1]">최장 거리</div>
                  <div className="text-sm font-extrabold text-[#191F28] tabular-nums mt-0.5">
                    {personalBests.maxDistKm.toFixed(2)} km
                  </div>
                </div>
                <div className="rounded-2xl bg-[#F8F6FF] p-3 text-center">
                  <div className="text-[10px] font-semibold text-[#8B95A1]">최대 영토</div>
                  <div className="text-sm font-extrabold text-[#6C5CE7] tabular-nums mt-0.5">
                    {formatArea(personalBests.maxAreaM2)}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#F7F8FA] p-3 text-center">
                  <div className="text-[10px] font-semibold text-[#8B95A1]">총 러닝</div>
                  <div className="text-sm font-extrabold text-[#191F28] tabular-nums mt-0.5">
                    {personalBests.totalRuns}회
                  </div>
                </div>
              </div>

              {/* Weekly Micro-Missions (3-Challenge Retention Card) */}
              <div className="rounded-2xl bg-[#F7F8FA] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#191F28]">이번 주 러닝 챌린지</span>
                  <span className="text-[11px] font-bold text-[#6C5CE7]">
                    {weeklyMissions.filter((m) => m.done).length} / {weeklyMissions.length} 완료
                  </span>
                </div>
                <div className="space-y-2">
                  {weeklyMissions.map((m) => {
                    const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
                    return (
                      <div key={m.id} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span
                            className={`font-semibold ${
                              m.done ? 'text-[#6C5CE7]' : 'text-[#4E5968]'
                            }`}
                          >
                            {m.done ? '✓ ' : ''}
                            {m.title}
                          </span>
                          <span className="font-bold text-[#191F28] tabular-nums">
                            {m.progress}/{m.target}
                            {m.unit}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-[#E5E8EB] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#6C5CE7] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Past Runs List */}
              <div>
                <div className="text-xs font-bold text-[#6B7684] mb-2">최근 기록</div>
                {runHistory.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#8B95A1] rounded-2xl bg-[#F7F8FA]">
                    아직 완료한 러닝 기록이 없습니다. 첫 도형을 그려보세요.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {runHistory.map((r) => (
                      <div
                        key={r.id}
                        className="p-3.5 rounded-2xl bg-[#F7F8FA] flex items-center justify-between"
                      >
                        <div>
                          <div className="text-[13px] font-bold text-[#191F28] tabular-nums">
                            {r.distanceKm.toFixed(2)} km
                            <span className="text-[#B0B8C1] font-normal mx-1.5">·</span>
                            {r.avgPace}/km
                          </div>
                          <div className="text-[11px] text-[#6B7684] mt-0.5">
                            {r.date} · {r.placeName} · {formatDuration(r.elapsedSec || 0)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-1 rounded-lg bg-[#F3F0FF] text-[#6C5CE7] text-xs font-bold tabular-nums">
                            +{formatArea(r.claimedAreaM2 || 0)}
                          </span>
                          <button
                            onClick={() => downloadRunShareCard(r, myAreaM2, myRank)}
                            className="w-8 h-8 rounded-xl bg-white border border-[#E5E8EB] text-[#4E5968] flex items-center justify-center active:scale-92"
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
          </div>
        </div>
      )}

      {/* SETTINGS SHEET */}
      {showSettings && (
        <div
          className="fixed inset-0 z-[700] bg-[#191F28]/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="w-full max-w-[420px] max-h-[85dvh] overflow-y-auto rounded-t-[30px] sm:rounded-[30px] bg-white px-5 pt-3 pb-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-[#E5E8EB] mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[18px] font-extrabold text-[#191F28] tracking-tight">설정</h2>
              <button
                onClick={() => setShowSettings(false)}
                className="w-8 h-8 rounded-full bg-[#F2F4F6] text-[#6B7684] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Hidden GPX file input for Watch Sync */}
            <input
              ref={gpxInputRef}
              type="file"
              accept=".gpx,application/gpx+xml,text/xml"
              onChange={handleWatchGpxUpload}
              className="hidden"
            />

            {/* Watch Sync Card (Galaxy Watch · Garmin · Strava · Apple Watch GPX) */}
            <div className="rounded-2xl bg-[#F8F6FF] border border-[#6C5CE7]/15 p-4 mb-3">
              <div className="flex items-start justify-between gap-2 mb-2.5">
                <div>
                  <div className="text-xs font-extrabold text-[#191F28] flex items-center gap-1.5">
                    <Watch className="w-4 h-4 text-[#6C5CE7]" />
                    워치 러닝 기록 가져오기 (.GPX)
                  </div>
                  <p className="text-[11px] text-[#6B7684] mt-0.5 leading-relaxed">
                    갤럭시 워치(삼성 헬스) · 가민 · 스트라바 · 애플 워치에서 내보낸 GPX 파일을 올리면 바로 내 영토로 점령됩니다.
                  </p>
                </div>
              </div>
              <button
                onClick={() => gpxInputRef.current?.click()}
                className="w-full py-2.5 rounded-xl bg-[#6C5CE7] hover:bg-[#5B4CE6] text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-98 transition"
              >
                <Upload className="w-3.5 h-3.5" />
                워치 GPX 파일 불러오기
              </button>
            </div>

            {/* Runner Nickname */}
            <div className="rounded-2xl bg-[#F7F8FA] p-4 mb-3">
              <label className="text-xs font-bold text-[#191F28] flex items-center gap-2 mb-2">
                <User className="w-4 h-4 text-[#6C5CE7]" />
                러너 닉네임
              </label>
              <input
                type="text"
                value={customNickname}
                onChange={(e) => handleNicknameChange(e.target.value)}
                placeholder="지도와 리그에 표시될 닉네임 (예: 성수러너)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E5E8EB] text-xs font-semibold text-[#191F28] placeholder:text-[#B0B8C1] focus:outline-none focus:border-[#6C5CE7]"
              />
            </div>

            {/* Voice Coach & Auto-Pause Toggles */}
            <div className="rounded-2xl bg-[#F7F8FA] p-4 mb-3 space-y-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-[#191F28] flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-[#6C5CE7]" />
                    한국어 음성 코치
                  </div>
                  <p className="text-[11px] text-[#6B7684] mt-0.5">
                    1km 돌파 · 출발지 복귀 · 속도 초과를 음성 안내
                  </p>
                </div>
                <button
                  onClick={toggleVoiceCoach}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition shrink-0 ${
                    voiceEnabled ? 'bg-[#6C5CE7] text-white' : 'bg-[#E5E8EB] text-[#6B7684]'
                  }`}
                >
                  {voiceEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="h-px bg-[#E5E8EB]/80" />
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-[#191F28] flex items-center gap-2">
                    <Pause className="w-4 h-4 text-[#6C5CE7]" />
                    신호등 자동 일시정지
                  </div>
                  <p className="text-[11px] text-[#6B7684] mt-0.5">
                    멈춰 서면 기록을 자동 정지하고 다시 뛰면 재개
                  </p>
                </div>
                <button
                  onClick={() => setAutoPauseEnabled((v) => !v)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition shrink-0 ${
                    autoPauseEnabled ? 'bg-[#6C5CE7] text-white' : 'bg-[#E5E8EB] text-[#6B7684]'
                  }`}
                >
                  {autoPauseEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* Indoor Simulator */}
            <div className="rounded-2xl bg-[#F7F8FA] p-4 mb-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#191F28] flex items-center gap-2">
                  <Footprints className="w-4 h-4 text-[#6C5CE7]" />
                  실내 테스트 조깅 모드
                </span>
                <button
                  onClick={() => setSimMode((v) => !v)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition ${
                    simMode ? 'bg-[#6C5CE7] text-white' : 'bg-[#E5E8EB] text-[#6B7684]'
                  }`}
                >
                  {simMode ? 'ON' : 'OFF'}
                </button>
              </div>
              {simMode && (
                <div className="mt-3 space-y-2">
                  <p className="text-[11px] text-[#6B7684]">
                    실내 테스트용 기능입니다. 러닝 시작 후 지도를 3~4곳 탭해 도형을 그린 뒤 종료를 누르세요. (실외 러닝 시 OFF)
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
                        className={`py-2 rounded-xl text-[11px] font-bold border transition ${
                          simSpeedKmh === opt.v
                            ? 'bg-[#191F28] text-white border-[#191F28]'
                            : 'bg-white text-[#4E5968] border-[#E5E8EB]'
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
            <div className="rounded-2xl bg-[#F7F8FA] p-4 mb-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#191F28] mb-3">
                <Cloud className="w-4 h-4 text-[#6C5CE7]" />
                실시간 리그 동기화 계정
              </div>
              {user ? (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <User className="w-4 h-4 text-[#4E5968]" />
                    <span className="text-xs font-bold text-[#191F28]">{myOwnerName}</span>
                  </div>
                  <button
                    onClick={async () => {
                      await signOutUser();
                      setUser(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white border border-[#E5E8EB] text-xs font-semibold text-[#4E5968] inline-flex items-center gap-1"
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
                    className="w-full py-2.5 rounded-xl bg-white border border-[#E5E8EB] text-[#191F28] font-bold text-xs"
                  >
                    Google로 계속하기
                  </button>
                  {!isSupabaseConfigured && (
                    <p className="text-[10px] text-[#8B95A1]">
                      Supabase 연결 시 멀티플레이어 실시간 동기화가 활성화됩니다.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Guide & Reset */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  setShowSettings(false);
                  setShowOnboarding(true);
                }}
                className="py-3 rounded-2xl bg-[#F3F0FF] text-[#6C5CE7] text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <BookOpen className="w-3.5 h-3.5" /> 가이드 다시 보기
              </button>
              <button
                onClick={resetAll}
                className="py-3 rounded-2xl bg-[#FFF0F3] text-[#FF4769] text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> 기록 초기화
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POST-RUN CLAIM SUMMARY MODAL */}
      {runSummary && (
        <div
          className="fixed inset-0 z-[750] bg-[#191F28]/50 backdrop-blur-xs flex items-center justify-center p-5"
          onClick={() => setRunSummary(null)}
        >
          <div
            className="w-full max-w-[350px] rounded-[30px] bg-white p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-[#F3F0FF] text-[#6C5CE7] flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-extrabold text-[#191F28] tracking-tight">영토 확정 완료</h2>
            <p className="text-xs text-[#6B7684] mt-1 flex items-center justify-center gap-1">
              <MapPin className="w-3 h-3" /> {runSummary.placeName} · {runSummary.date}
            </p>

            {runSummary.prevRank > runSummary.nextRank && (
              <div className="mt-3 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F3F0FF] text-[#6C5CE7] text-xs font-bold">
                <ArrowUp className="w-3.5 h-3.5" />
                주간 리그 순위 상승 #{runSummary.prevRank} → #{runSummary.nextRank}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 my-5">
              <div className="rounded-2xl bg-[#F7F8FA] p-3.5">
                <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider">
                  DISTANCE
                </div>
                <div className="text-base font-extrabold text-[#191F28] tabular-nums mt-1">
                  {runSummary.distanceKm.toFixed(2)} km
                </div>
                <div className="text-[11px] text-[#6B7684] tabular-nums">{runSummary.avgPace}/km</div>
              </div>
              <div className="rounded-2xl bg-[#F8F6FF] p-3.5">
                <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider">
                  CLAIMED
                </div>
                <div className="text-base font-extrabold text-[#6C5CE7] tabular-nums mt-1">
                  +{formatArea(runSummary.claimedAreaM2)}
                </div>
                <div className="text-[11px] text-[#6B7684]">
                  {runSummary.shapeType === 'LOOP' ? '폐곡선 루프' : '코스 영토'}
                </div>
              </div>
              <div className="rounded-2xl bg-[#FFF5F7] p-3.5">
                <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider">
                  CARVED
                </div>
                <div className="text-base font-extrabold text-[#FF4769] tabular-nums mt-1 inline-flex items-center gap-1">
                  <Swords className="w-3.5 h-3.5" />
                  {formatArea(runSummary.stolenAreaM2)}
                </div>
                {runSummary.stolenFrom?.length > 0 && (
                  <div className="text-[10px] text-[#6B7684] truncate mt-0.5">
                    {runSummary.stolenFrom.join(', ')}
                  </div>
                )}
              </div>
              <div className="rounded-2xl bg-[#F7F8FA] p-3.5">
                <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider">
                  LEAGUE
                </div>
                <div className="text-base font-extrabold text-[#191F28] tabular-nums mt-1">
                  #{runSummary.nextRank} <span className="text-xs text-[#8B95A1]">/ 20</span>
                </div>
                <div className="text-[11px] text-[#6C5CE7] font-semibold">{currentTier.name}</div>
              </div>
            </div>

            {runSummary.splits?.length > 0 && (
              <div className="mb-4 rounded-2xl bg-[#F7F8FA] p-3 text-left">
                <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider mb-1.5">
                  1KM SPLITS
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {runSummary.splits.map((s) => (
                    <span
                      key={s.km}
                      className="px-2 py-1 rounded-lg bg-white border border-[#E5E8EB] text-[11px] font-bold text-[#191F28] tabular-nums"
                    >
                      {s.km}K <span className="text-[#6C5CE7] ml-0.5">{s.pace}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <button
                onClick={() => {
                  downloadRunShareCard(runSummary, myAreaM2, runSummary.nextRank);
                  showToast('인증 카드가 저장되었습니다');
                }}
                className="w-full h-12 rounded-2xl bg-[#6C5CE7] text-white font-bold text-sm flex items-center justify-center gap-1.5 active:scale-98 transition"
              >
                <Download className="w-4 h-4" />
                인증 카드 저장
              </button>
              <button
                onClick={() => setRunSummary(null)}
                className="w-full h-11 rounded-2xl bg-[#F2F4F6] text-[#4E5968] font-bold text-sm active:scale-98 transition"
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
