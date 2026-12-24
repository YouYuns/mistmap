import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flame,
  Footprints,
  History,
  Layers,
  LocateFixed,
  Map as MapIcon,
  Moon,
  Pause,
  Play,
  Satellite,
  SlidersHorizontal,
  Square,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import HexRunMap from './components/HexRunMap';
import OnboardingModal from './components/OnboardingModal';
import RunReportSheet from './components/RunReportSheet';
import RunSummaryModal from './components/RunSummaryModal';
import SettingsSheet from './components/SettingsSheet';
import WeeklyLeagueSheet from './components/WeeklyLeagueSheet';
import { fetchKoreanPlaceName, haversineMeters } from './geo/geoUtils';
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
import { fogSound } from './geo/sound';
import { voiceCoach } from './geo/voiceCoach';
import { parseWatchGpxText } from './geo/watchGpxImport';
import {
  broadcastRunnerPresence,
  fetchWeeklyPolygonTerritories,
  insertPolygonTerritory,
  subscribePolygonRealtime,
  supabase,
} from './lib/supabase';

const DEFAULT_POS = { lat: 37.5445, lng: 127.056 };
const POLY_STORE_KEY = 'mistmap_poly_territories_v3';
const RUNS_KEY = 'mistmap_poly_runs_v2';
const LAST_POS_KEY = 'looprun_last_pos_v1';
const LOCAL_UID_KEY = 'hexrun_local_uid';
const ONBOARD_KEY = 'looprun_onboarded_v1';
const NICKNAME_KEY = 'looprun_nickname_v1';

function loadSavedPosition() {
  try {
    const raw = localStorage.getItem(LAST_POS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (typeof p?.lat === 'number' && typeof p?.lng === 'number') return p;
    }
  } catch {}
  return DEFAULT_POS;
}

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
  const [position, setPosition] = useState(() => loadSavedPosition());
  const [placeName, setPlaceName] = useState('위치 확인 중');
  const [mapMode, setMapMode] = useState('street'); // 'street' (깔끔한 기본 지도) | 'satellite' (위성) | 'dark' (야간 다크)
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

  useEffect(() => {
    try {
      if (position?.lat && position?.lng) {
        localStorage.setItem(LAST_POS_KEY, JSON.stringify(position));
      }
    } catch {}
  }, [position]);

  // When user logs in, migrate any locally drawn territories to their real account & upload to Supabase!
  useEffect(() => {
    if (!user?.id) return;
    const localUid = getLocalUid();
    let migrated = [];
    setTerritories((cur) => {
      let changed = false;
      const next = cur.map((t) => {
        if (t.ownerId === localUid && !t.isSeed) {
          changed = true;
          const updated = {
            ...t,
            ownerId: user.id,
            ownerName: myOwnerName,
            color: MY_TERRITORY_COLOR,
          };
          migrated.push(updated);
          return updated;
        }
        return t;
      });
      return changed ? next : cur;
    });
    if (migrated.length > 0) {
      migrated.forEach((m) => insertPolygonTerritory(m));
      showToast(`내 영토 ${migrated.length}개를 로그인 계정에 동기화했습니다`);
    }
  }, [user?.id]);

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
      try {
        localStorage.setItem(POLY_STORE_KEY, JSON.stringify({ weekKey, list: result.territories }));
      } catch {}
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
        insertPolygonTerritory(result.newTerritory).then((res) => {
          if (!res?.ok) {
            showToast('로컬에 영토가 저장되었습니다 (클라우드 동기화 대기)');
          }
        });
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
    if (!simMode) return;
    if (isPaused) {
      setIsPaused(false);
    }
    if (!isRunning) {
      beginRunTracking();
    }
    if (simAnimRef.current) clearInterval(simAnimRef.current);

    const start = lastFixRef.current;
    const dist = haversineMeters(start.lat, start.lng, targetLat, targetLng);
    const steps = Math.max(6, Math.min(28, Math.ceil(dist / 18)));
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
    const onSuccess = (pos) => {
      const { latitude, longitude, accuracy } = pos.coords;
      if (typeof accuracy === 'number') setGpsAccuracyM(accuracy);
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
    };
    const onFail = (err) => {
      setPlaceName('위치 권한 필요');
      if (!silent) {
        showToast(
          err.code === 1
            ? '위치 권한이 차단되어 있습니다'
            : '위치를 찾지 못했습니다. GPS를 확인해 주세요'
        );
      }
    };
    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        if (err.code === 1) {
          onFail(err);
        } else {
          navigator.geolocation.getCurrentPosition(onSuccess, onFail, {
            enableHighAccuracy: false,
            maximumAge: 60000,
            timeout: 7000,
          });
        }
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 5000 }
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
        mapMode={mapMode}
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
              {user && (
                <span className="inline-flex items-center gap-1 text-[#6C5CE7] font-bold shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {myOwnerName}
                </span>
              )}
              {user && <span className="text-[#D1D6DB]">·</span>}
              <span>{currentTier.name}</span>
              <span className="text-[#D1D6DB]">·</span>
              <span className="truncate max-w-[95px]">{placeName}</span>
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
            onClick={() => {
              const next = mapMode === 'satellite' ? 'street' : mapMode === 'street' ? 'dark' : 'satellite';
              setMapMode(next);
              showToast(
                next === 'satellite'
                  ? '위성 지도 (사실적 항공뷰)'
                  : next === 'street'
                  ? '일반 지도 (한글 도로·지명)'
                  : '야간 다크 지도'
              );
            }}
            className="w-10 h-10 text-[#4E5968] flex items-center justify-center active:bg-[#F2F4F6] transition"
            title="지도 모드 전환 (위성 · 일반 · 다크)"
          >
            {mapMode === 'satellite' ? (
              <Satellite className="w-[17px] h-[17px] text-[#6C5CE7]" />
            ) : mapMode === 'street' ? (
              <MapIcon className="w-[17px] h-[17px]" />
            ) : (
              <Moon className="w-[17px] h-[17px]" />
            )}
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

      {/* MODULAR BOTTOM SHEETS & SUMMARY MODAL */}
      <WeeklyLeagueSheet
        open={showLeague}
        onClose={() => setShowLeague(false)}
        currentTier={currentTier}
        timeLeftLabel={timeLeftLabel}
        myRank={myRank}
        areaToPromote={areaToPromote}
        leagueStandings={leagueStandings}
        territoryByOwnerId={territoryByOwnerId}
        onFlyToRival={flyToRivalTerritory}
      />

      <RunReportSheet
        open={showHistory}
        onClose={() => setShowHistory(false)}
        totalRunKm={totalRunKm}
        myAreaM2={myAreaM2}
        myRank={myRank}
        weeklyChart={weeklyChart}
        runningStreak={runningStreak}
        personalBests={personalBests}
        weeklyMissions={weeklyMissions}
        runHistory={runHistory}
      />

      <SettingsSheet
        open={showSettings}
        onClose={() => setShowSettings(false)}
        user={user}
        setUser={setUser}
        myOwnerName={myOwnerName}
        customNickname={customNickname}
        onNicknameChange={handleNicknameChange}
        voiceEnabled={voiceEnabled}
        onToggleVoiceCoach={toggleVoiceCoach}
        autoPauseEnabled={autoPauseEnabled}
        onToggleAutoPause={() => setAutoPauseEnabled((v) => !v)}
        simMode={simMode}
        onToggleSimMode={() => setSimMode((v) => !v)}
        simSpeedKmh={simSpeedKmh}
        onChangeSimSpeed={setSimSpeedKmh}
        onWatchGpxUpload={handleWatchGpxUpload}
        onOpenOnboarding={() => {
          setShowSettings(false);
          setShowOnboarding(true);
        }}
        onResetAll={resetAll}
        onToast={showToast}
      />

      <RunSummaryModal
        summary={runSummary}
        myAreaM2={myAreaM2}
        currentTier={currentTier}
        onClose={() => setRunSummary(null)}
        onToast={showToast}
      />
    </div>
  );
}