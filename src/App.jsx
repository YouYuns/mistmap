import React, { useEffect, useMemo, useRef, useState } from 'react';
import exifr from 'exifr';
import {
  Award,
  Calendar,
  Camera,
  Check,
  Cloud,
  FileUp,
  Images,
  LocateFixed,
  LogOut,
  MapPin,
  Navigation,
  Palette,
  Pencil,
  Plane,
  Trash2,
  User,
  X,
} from 'lucide-react';
import FogMap from './components/FogMap';
import {
  AIRPORTS,
  cellsAlongSegment,
  computeStats,
  detectTransportMode,
  fetchKoreanPlaceName,
  haversineMeters,
  loadFogData,
  saveFogData,
} from './geo/fogStore';
import { importPhotosWithExif, importTimelineOrGpx } from './geo/importers';
import { LANDMARK_CATEGORIES, LANDMARKS } from './geo/landmarks';
import { MIST_THEME_LIST, evaluateMissions } from './geo/missions';
import { fogSound } from './geo/sound';
import {
  fetchCloudFogData,
  isSupabaseConfigured,
  mergeFogData,
  saveCloudFogData,
  signInWithOAuth,
  signOutUser,
  supabase,
} from './lib/supabase';

const DEFAULT_POS = { lat: 37.5445, lng: 127.056 };

function compressPhotoFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [data, setData] = useState(() => loadFogData());
  const [position, setPosition] = useState(DEFAULT_POS);
  const [placeName, setPlaceName] = useState('성동구 성수동');
  const [gpsActive, setGpsActive] = useState(false);
  const [is3D, setIs3D] = useState(true);
  const [followUser, setFollowUser] = useState(true);
  const [toast, setToast] = useState(null);

  // Auth & Cloud Sync state
  const [user, setUser] = useState(null);
  const [syncState, setSyncState] = useState('로컬 저장');

  // Unified Bottom Sheet: null | 'menu' | 'flight'
  const [activeSheet, setActiveSheet] = useState(null);
  const [menuTab, setMenuTab] = useState('missions'); // 'missions' | 'photos' | 'import' | 'account'
  const [missionSubTab, setMissionSubTab] = useState('challenges'); // 'challenges' | 'dex' | 'themes'
  const [dexTab, setDexTab] = useState('hangang');

  // Import sinceDate filter
  const [sinceDate, setSinceDate] = useState('2025-01-01');
  const [importing, setImporting] = useState(false);

  // Flight modal
  const [fromAirport, setFromAirport] = useState('GMP');
  const [toAirport, setToAirport] = useState('CJU');

  // Photo pin create modal
  const [showPhotoCreate, setShowPhotoCreate] = useState(false);
  const [draftPhotoUrl, setDraftPhotoUrl] = useState(null);
  const [draftMemo, setDraftMemo] = useState('');
  const [draftPhotoMeta, setDraftPhotoMeta] = useState(null);
  const [usePhotoLocation, setUsePhotoLocation] = useState(true);

  // Polaroid viewer + inline memo editing
  const [selectedPin, setSelectedPin] = useState(null);
  const [editingMemo, setEditingMemo] = useState(false);
  const [editMemoText, setEditMemoText] = useState('');

  const mapRef = useRef(null);
  const watchIdRef = useRef(null);
  const lastFixRef = useRef({ lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng, t: Date.now() });
  const lastGeoRef = useRef({ lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng });
  const walkAnimRef = useRef(null);
  const syncTimerRef = useRef(null);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2600);
  };

  // Subscribe to Supabase Auth
  useEffect(() => {
    if (!supabase) return;
    const handleSession = async (session) => {
      const u = session?.user || null;
      setUser(u);
      if (u) {
        setSyncState('동기화 중...');
        const cloud = await fetchCloudFogData(u.id);
        setData((local) => {
          const merged = mergeFogData(local, cloud);
          saveFogData(merged);
          saveCloudFogData(u.id, merged).then((res) => {
            setSyncState(res.ok ? '클라우드 동기화됨' : '로컬 저장');
          });
          return merged;
        });
      } else {
        setSyncState('로컬 저장');
      }
    };
    supabase.auth.getSession().then(({ data: s }) => handleSession(s.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, session) => handleSession(session));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Debounced cloud backup
  useEffect(() => {
    if (!user || !supabase) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(async () => {
      setSyncState('백업 중...');
      const res = await saveCloudFogData(user.id, data);
      setSyncState(res.ok ? '클라우드 동기화됨' : '백업 대기');
    }, 1800);
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [data, user]);

  const maybeUpdatePlaceName = async (lat, lng, force = false) => {
    const d = haversineMeters(lastGeoRef.current.lat, lastGeoRef.current.lng, lat, lng);
    if (!force && d < 280) return;
    lastGeoRef.current = { lat, lng };
    const name = await fetchKoreanPlaceName(lat, lng);
    if (name) setPlaceName(name);
  };

  const visitPoint = (lat, lng, options = { countDist: true, startNewSegment: false }) => {
    const now = Date.now();
    const hour = new Date(now).getHours();
    const prev = lastFixRef.current;
    const distM = options.countDist && prev ? haversineMeters(prev.lat, prev.lng, lat, lng) : 0;
    const dtSec = Math.max(0.2, (now - prev.t) / 1000);
    const speedKmh = options.countDist ? (distM / dtSec) * 3.6 : 0;
    const mode = detectTransportMode(speedKmh);

    lastFixRef.current = { lat, lng, t: now };
    setPosition({ lat, lng });
    maybeUpdatePlaceName(lat, lng, false);

    const segmentCells =
      !options.startNewSegment && distM > 0 && distM < 5000
        ? cellsAlongSegment(prev.lat, prev.lng, lat, lng)
        : cellsAlongSegment(lat, lng, lat, lng);

    setData((cur) => {
      const cellSet = new Set(cur.cells);
      for (const k of segmentCells) cellSet.add(k);

      const hourSet = new Set(cur.visitedHours || []);
      if (options.countDist) hourSet.add(hour);

      const unlockedSet = new Set(cur.unlockedLandmarks || []);
      let newlyUnlocked = null;
      for (const lm of LANDMARKS) {
        if (!unlockedSet.has(lm.id) && haversineMeters(lat, lng, lm.lat, lm.lng) <= 280) {
          unlockedSet.add(lm.id);
          newlyUnlocked = lm;
        }
      }
      if (newlyUnlocked) {
        fogSound.chest();
        showToast(`도감 해금 · ${newlyUnlocked.name}`);
      }

      const nextPaths = cur.paths.map((seg) => seg);
      const shouldStartNew = options.startNewSegment || nextPaths.length === 0 || distM > 1200;
      if (shouldStartNew) {
        nextPaths.push([{ lat, lng, mode: mode.id }]);
      } else {
        nextPaths[nextPaths.length - 1] = [...nextPaths[nextPaths.length - 1], { lat, lng, mode: mode.id }];
      }

      const updated = {
        ...cur,
        cells: Array.from(cellSet),
        paths: nextPaths,
        visitedHours: Array.from(hourSet),
        unlockedLandmarks: Array.from(unlockedSet),
        distanceM: cur.distanceM + (distM < 5000 ? distM : 0),
      };
      saveFogData(updated);
      return updated;
    });
  };

  useEffect(() => {
    visitPoint(DEFAULT_POS.lat, DEFAULT_POS.lng, { countDist: false, startNewSegment: true });
  }, []);

  const toggleRealGps = () => {
    fogSound.ensure();
    if (gpsActive) {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setGpsActive(false);
      showToast('GPS 기록을 멈췄습니다');
      return;
    }

    if (!navigator.geolocation) {
      showToast('이 브라우저에서는 위치 기능을 지원하지 않습니다');
      return;
    }

    setGpsActive(true);
    setFollowUser(true);
    showToast('현재 위치를 찾는 중...');

    let firstFix = true;
    const onPos = (pos) => {
      const { latitude, longitude } = pos.coords;
      if (firstFix) {
        firstFix = false;
        visitPoint(latitude, longitude, { countDist: false, startNewSegment: true });
        maybeUpdatePlaceName(latitude, longitude, true);
        mapRef.current?.flyTo({ center: [longitude, latitude], zoom: 15.5, duration: 900 });
        showToast('내 위치를 찾았습니다!');
      } else {
        visitPoint(latitude, longitude, { countDist: true, startNewSegment: false });
      }
    };

    navigator.geolocation.getCurrentPosition(
      onPos,
      () => {},
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 7000 }
    );

    const startWatch = (highAccuracy) => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      watchIdRef.current = navigator.geolocation.watchPosition(
        onPos,
        (err) => {
          if (err.code === 1) {
            setGpsActive(false);
            showToast('위치 권한이 차단되어 있습니다 (주소창 왼쪽 아이콘에서 허용)');
          } else if (highAccuracy) {
            startWatch(false);
          } else {
            showToast('위치 신호가 약합니다. 창가나 실외에서 다시 시도해 주세요');
          }
        },
        {
          enableHighAccuracy: highAccuracy,
          maximumAge: highAccuracy ? 5000 : 30000,
          timeout: 25000,
        }
      );
    };

    startWatch(true);
  };

  const handleMapTapWalk = (targetLat, targetLng) => {
    if (gpsActive) return;
    fogSound.ensure();
    if (walkAnimRef.current) clearInterval(walkAnimRef.current);

    const start = lastFixRef.current;
    const dist = haversineMeters(start.lat, start.lng, targetLat, targetLng);
    const steps = Math.max(5, Math.min(34, Math.ceil(dist / 22)));
    let step = 0;

    walkAnimRef.current = setInterval(() => {
      step += 1;
      const t = step / steps;
      visitPoint(start.lat + (targetLat - start.lat) * t, start.lng + (targetLng - start.lng) * t, {
        countDist: true,
        startNewSegment: false,
      });
      if (step >= steps) {
        clearInterval(walkAnimRef.current);
        walkAnimRef.current = null;
      }
    }, 40);
  };

  const handleBatchPhotoImport = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setImporting(true);
    try {
      const res = await importPhotosWithExif(files, sinceDate);
      if (res.points.length === 0) {
        showToast(
          res.skippedBeforeDate > 0
            ? `${sinceDate} 이후 GPS 사진이 없습니다`
            : '사진에 위치(GPS) 정보가 없습니다'
        );
        return;
      }

      fogSound.chest();
      setData((cur) => {
        const cellSet = new Set([...cur.cells, ...res.cells]);
        const unlockedSet = new Set(cur.unlockedLandmarks || []);
        for (const pt of res.points) {
          for (const lm of LANDMARKS) {
            if (!unlockedSet.has(lm.id) && haversineMeters(pt.lat, pt.lng, lm.lat, lm.lng) <= 320) {
              unlockedSet.add(lm.id);
            }
          }
        }
        const extraPaths = res.points.map((pt) => [{ lat: pt.lat, lng: pt.lng, mode: 'photo' }]);
        const updated = {
          ...cur,
          cells: Array.from(cellSet),
          paths: [...cur.paths, ...extraPaths],
          unlockedLandmarks: Array.from(unlockedSet),
          photoPins: [...(cur.photoPins || []), ...res.pins],
        };
        saveFogData(updated);
        return updated;
      });

      const first = res.points[0];
      setActiveSheet(null);
      setFollowUser(false);
      mapRef.current?.flyTo({ center: [first.lng, first.lat], zoom: 13, duration: 1000 });
      showToast(`사진 ${res.points.length}곳의 안개를 한 번에 걷었습니다!`);
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const handleTimelineImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const res = await importTimelineOrGpx(file, sinceDate);
      if (res.pointCount === 0) {
        showToast(`${sinceDate || '선택 기간'} 이후 이동 기록을 찾지 못했습니다`);
        return;
      }

      fogSound.chest();
      setData((cur) => {
        const cellSet = new Set([...cur.cells, ...res.cells]);
        const unlockedSet = new Set(cur.unlockedLandmarks || []);
        for (const seg of res.segments) {
          for (const pt of seg) {
            for (const lm of LANDMARKS) {
              if (!unlockedSet.has(lm.id) && haversineMeters(pt.lat, pt.lng, lm.lat, lm.lng) <= 300) {
                unlockedSet.add(lm.id);
              }
            }
          }
        }
        const updated = {
          ...cur,
          cells: Array.from(cellSet),
          paths: [...cur.paths, ...res.segments],
          unlockedLandmarks: Array.from(unlockedSet),
          distanceM: cur.distanceM + res.totalDistM,
        };
        saveFogData(updated);
        return updated;
      });

      setActiveSheet(null);
      setFollowUser(false);
      if (res.firstPoint) {
        mapRef.current?.flyTo({ center: [res.firstPoint.lng, res.firstPoint.lat], zoom: 12, duration: 1000 });
      }
      showToast(`과거 이동 경로 ${res.pointCount.toLocaleString()}개 지점을 불러왔습니다!`);
    } catch {
      showToast('파일 형식을 읽지 못했습니다 (구글 타임라인 JSON / GPX 지원)');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const handleOAuthLogin = async (provider) => {
    const { error } = await signInWithOAuth(provider);
    if (error) showToast(error.message);
  };

  const handleLogout = async () => {
    await signOutUser();
    setUser(null);
    showToast('로그아웃되었습니다');
  };

  const handleAddFlight = () => {
    if (fromAirport === toAirport) {
      showToast('출발지와 도착지를 다르게 선택해 주세요');
      return;
    }
    const a1 = AIRPORTS.find((a) => a.code === fromAirport);
    const a2 = AIRPORTS.find((a) => a.code === toAirport);
    if (!a1 || !a2) return;

    const km = Math.round(haversineMeters(a1.lat, a1.lng, a2.lat, a2.lng) / 1000);
    fogSound.chest();
    setData((cur) => {
      const updated = {
        ...cur,
        flights: [...cur.flights, { id: Date.now(), from: a1.code, to: a2.code, km }],
        flightKm: (cur.flightKm || 0) + km,
      };
      saveFogData(updated);
      return updated;
    });
    setActiveSheet(null);
    setFollowUser(false);
    mapRef.current?.fitBounds(
      [
        [Math.min(a1.lng, a2.lng), Math.min(a1.lat, a2.lat)],
        [Math.max(a1.lng, a2.lng), Math.max(a1.lat, a2.lat)],
      ],
      { padding: 64, duration: 900 }
    );
    showToast(`${a1.code} → ${a2.code} 비행 항로가 기록되었습니다`);
  };

  const handlePhotoFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const [compressed, exif] = await Promise.all([
        compressPhotoFile(file),
        exifr.parse(file, ['latitude', 'longitude', 'DateTimeOriginal', 'CreateDate']).catch(() => null),
      ]);
      setDraftPhotoUrl(compressed);
      if (exif && typeof exif.latitude === 'number' && typeof exif.longitude === 'number') {
        const rawDate = exif.DateTimeOriginal || exif.CreateDate;
        const d = rawDate instanceof Date ? rawDate.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
        setDraftPhotoMeta({ lat: exif.latitude, lng: exif.longitude, date: d });
        setUsePhotoLocation(true);
      } else {
        setDraftPhotoMeta(null);
        setUsePhotoLocation(false);
      }
    } catch {
      showToast('사진을 불러오지 못했습니다');
    }
  };

  const handleSavePhotoPin = async () => {
    if (!draftPhotoUrl) {
      showToast('사진을 먼저 선택해 주세요');
      return;
    }

    const useExif = Boolean(draftPhotoMeta && usePhotoLocation);
    const pinLat = useExif ? draftPhotoMeta.lat : position.lat;
    const pinLng = useExif ? draftPhotoMeta.lng : position.lng;
    const pinDate = useExif ? draftPhotoMeta.date : new Date().toISOString().slice(0, 10);

    let pinPlace = placeName;
    if (useExif) {
      const fetched = await fetchKoreanPlaceName(pinLat, pinLng);
      if (fetched) pinPlace = fetched;
    }

    const newPin = {
      id: Date.now(),
      lat: pinLat,
      lng: pinLng,
      dataUrl: draftPhotoUrl,
      memo: draftMemo.trim() || `${pinPlace}의 기록`,
      placeName: pinPlace,
      date: pinDate,
    };

    fogSound.chest();
    setData((cur) => {
      const cellSet = new Set(cur.cells);
      cellsAlongSegment(pinLat, pinLng, pinLat, pinLng).forEach((k) => cellSet.add(k));
      const updated = {
        ...cur,
        cells: Array.from(cellSet),
        paths: useExif ? [...cur.paths, [{ lat: pinLat, lng: pinLng, mode: 'photo' }]] : cur.paths,
        photoPins: [newPin, ...(cur.photoPins || [])],
      };
      saveFogData(updated);
      return updated;
    });

    setDraftPhotoUrl(null);
    setDraftMemo('');
    setDraftPhotoMeta(null);
    setShowPhotoCreate(false);
    if (useExif) {
      setFollowUser(false);
      mapRef.current?.flyTo({ center: [pinLng, pinLat], zoom: 15.5, duration: 900 });
    }
    showToast('사진과 메모가 지도에 기록되었습니다');
  };

  const openPinViewer = (pin) => {
    setSelectedPin(pin);
    setEditMemoText(pin.memo || '');
    setEditingMemo(false);
  };

  const handleUpdatePinMemo = () => {
    if (!selectedPin) return;
    const trimmed = editMemoText.trim() || selectedPin.placeName;
    setData((cur) => {
      const nextPins = (cur.photoPins || []).map((p) =>
        p.id === selectedPin.id ? { ...p, memo: trimmed } : p
      );
      const updated = { ...cur, photoPins: nextPins };
      saveFogData(updated);
      return updated;
    });
    setSelectedPin((prev) => (prev ? { ...prev, memo: trimmed } : null));
    setEditingMemo(false);
    showToast('메모가 수정되었습니다');
  };

  const handleDeletePhotoPin = (pinId) => {
    setData((cur) => {
      const updated = {
        ...cur,
        photoPins: (cur.photoPins || []).filter((p) => p.id !== pinId),
      };
      saveFogData(updated);
      return updated;
    });
    setSelectedPin(null);
    showToast('사진 핀을 삭제했습니다');
  };

  const selectMistTheme = (theme) => {
    if (completedMissionCount < theme.reqMissions) {
      showToast(`미션 ${theme.reqMissions}개 달성 시 해금됩니다!`);
      return;
    }
    setData((cur) => {
      const updated = { ...cur, mistThemeId: theme.id };
      saveFogData(updated);
      return updated;
    });
    showToast(`안개 테마 변경 · ${theme.name}`);
  };

  const resetProgress = () => {
    if (!window.confirm('탐험 기록을 초기화할까요?')) return;
    const empty = {
      cells: [],
      paths: [],
      flights: [],
      unlockedLandmarks: [],
      photoPins: [],
      visitedHours: [],
      mistThemeId: 'midnight',
      distanceM: 0,
      flightKm: 0,
      points: 0,
      chestsFound: 0,
    };
    saveFogData(empty);
    setData(empty);
    visitPoint(position.lat, position.lng, { countDist: false, startNewSegment: true });
    setActiveSheet(null);
  };

  const stats = useMemo(() => computeStats(data), [data]);
  const missions = useMemo(() => evaluateMissions(data), [data]);
  const completedMissionCount = missions.filter((m) => m.done).length;
  const areaLabel =
    stats.areaKm2 >= 0.1
      ? `${stats.areaKm2.toFixed(2)} km²`
      : `${Math.round(stats.areaM2).toLocaleString()} m²`;
  const unlockedCount = (data.unlockedLandmarks || []).length;
  const photoPinsSorted = useMemo(
    () => [...(data.photoPins || [])].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [data.photoPins]
  );

  return (
    <div className="relative h-[100dvh] w-full bg-[#070b14] overflow-hidden">
      {/* 60FPS MAPLIBRE 3D VECTOR MAP + LIVING DRIFTING CLOUD MIST */}
      <FogMap
        position={position}
        cells={data.cells}
        paths={data.paths}
        flights={data.flights}
        unlockedLandmarks={data.unlockedLandmarks}
        photoPins={data.photoPins}
        mistThemeId={data.mistThemeId || 'midnight'}
        is3D={is3D}
        walkMode={!gpsActive}
        followUser={followUser}
        onMapTapWalk={handleMapTapWalk}
        onSelectPhotoPin={openPinViewer}
        mapRefOut={mapRef}
      />

      {/* SINGLE MINIMAL TOP PILL */}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[500]">
        <button
          onClick={() => {
            setMenuTab('missions');
            setActiveSheet('menu');
          }}
          className="flex items-center gap-2 px-4 py-2 rounded-full bg-slate-950/75 backdrop-blur-xl border border-white/15 shadow-lg active:scale-95 transition"
        >
          <span className={`w-2 h-2 rounded-full ${gpsActive ? 'bg-emerald-400 animate-pulse' : 'bg-blue-400'}`} />
          <span className="text-xs font-bold text-white whitespace-nowrap">{placeName}</span>
          <span className="text-white/25">·</span>
          <span className="text-xs font-semibold text-slate-300 whitespace-nowrap">{areaLabel}</span>
        </button>
      </div>

      {/* SUBTLE TOAST */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-slate-950/92 backdrop-blur-md border border-white/15 text-white text-xs font-semibold shadow-xl z-[650] whitespace-nowrap">
          {toast}
        </div>
      )}

      {/* RIGHT-SIDE COMPACT CONTROLS: 3D Tilt + Recenter */}
      <div className="fixed right-4 bottom-24 flex flex-col gap-2 z-[500]">
        <button
          onClick={() => setIs3D((v) => !v)}
          className={`w-11 h-11 rounded-full backdrop-blur-xl border text-xs font-black flex items-center justify-center shadow-lg active:scale-90 transition ${
            is3D
              ? 'bg-white text-slate-950 border-white'
              : 'bg-slate-950/80 text-white border-white/15'
          }`}
          title="3D 건물 뷰 전환"
        >
          {is3D ? '3D' : '2D'}
        </button>
        <button
          onClick={() => {
            setFollowUser(true);
            if (!gpsActive) {
              toggleRealGps();
            } else {
              mapRef.current?.flyTo({ center: [position.lng, position.lat], zoom: 15.5, duration: 700 });
            }
          }}
          className="w-11 h-11 rounded-full bg-slate-950/80 backdrop-blur-xl border border-white/15 text-white flex items-center justify-center shadow-lg active:scale-90"
          title="내 위치로"
        >
          <LocateFixed className="w-5 h-5" />
        </button>
      </div>

      {/* CLEAN 3-TAB FLOATING BAR */}
      <nav className="fixed bottom-5 left-1/2 -translate-x-1/2 w-[calc(100%-32px)] max-w-[350px] z-[500]">
        <div className="grid grid-cols-3 gap-1 p-1.5 rounded-full bg-slate-950/82 backdrop-blur-xl border border-white/15 shadow-2xl">
          <button
            onClick={toggleRealGps}
            className={`py-2.5 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-95 ${
              gpsActive ? 'bg-white text-slate-950' : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Navigation className="w-4 h-4" />
            <span>{gpsActive ? '기록 중' : 'GPS 시작'}</span>
          </button>

          <button
            onClick={() => setShowPhotoCreate(true)}
            className="py-2.5 rounded-full text-xs font-bold text-slate-200 hover:bg-white/10 flex items-center justify-center gap-1.5 transition active:scale-95"
          >
            <Camera className="w-4 h-4" />
            <span>사진 핀</span>
          </button>

          <button
            onClick={() => setActiveSheet('menu')}
            className="py-2.5 rounded-full text-xs font-bold text-slate-200 hover:bg-white/10 flex items-center justify-center gap-1.5 transition active:scale-95"
          >
            <Award className="w-4 h-4" />
            <span>미션 · 앨범</span>
          </button>
        </div>
      </nav>

      {/* UNIFIED SHEET: 미션·도감·테마 | 앨범 | 가져오기 | 계정 */}
      {activeSheet === 'menu' && (
        <div
          className="fixed inset-0 z-[700] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full max-w-[440px] max-h-[85dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0e1424] border-t sm:border border-white/12 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-3 sm:hidden" />

            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-lg font-extrabold text-white">미스트맵 (MISTMAP)</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {areaLabel} · 미션 {completedMissionCount}/{missions.length} · 도감 {unlockedCount}/{LANDMARKS.length}
                </p>
              </div>
              <button onClick={() => setActiveSheet(null)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 4-Section Switcher */}
            <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-white/5 mb-3">
              {[
                { id: 'missions', label: '미션·도감' },
                { id: 'photos', label: `앨범 ${photoPinsSorted.length}` },
                { id: 'import', label: '가져오기' },
                { id: 'account', label: user ? '계정' : '로그인' },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setMenuTab(t.id)}
                  className={`py-2 rounded-xl text-[11px] font-bold transition ${
                    menuTab === t.id ? 'bg-white text-slate-950' : 'text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* TAB 1: CREATIVE MISSIONS + DEX + MIST THEMES */}
            {menuTab === 'missions' && (
              <>
                <div className="grid grid-cols-3 gap-1.5 mb-3">
                  {[
                    { id: 'challenges', label: `색다른 미션` },
                    { id: 'dex', label: `현실 도감` },
                    { id: 'themes', label: `안개 테마` },
                  ].map((s) => (
                    <button
                      key={s.id}
                      onClick={() => setMissionSubTab(s.id)}
                      className={`py-1.5 rounded-xl text-[11px] font-bold transition ${
                        missionSubTab === s.id ? 'bg-cyan-400 text-slate-950' : 'bg-white/5 text-slate-300'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {missionSubTab === 'challenges' && (
                  <div className="overflow-y-auto space-y-2 pr-0.5 flex-1">
                    {missions.map((m) => (
                      <div
                        key={m.id}
                        className={`p-3.5 rounded-2xl border ${
                          m.done
                            ? 'bg-emerald-500/12 border-emerald-400/45'
                            : 'bg-white/[0.03] border-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2">
                            <span className="text-lg">{m.emoji}</span>
                            <span className="text-xs font-extrabold text-white">{m.title}</span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              m.done
                                ? 'bg-emerald-400 text-slate-950'
                                : 'bg-white/10 text-slate-300'
                            }`}
                          >
                            {m.progressText}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">{m.desc}</p>
                        <div className="text-[10px] font-bold text-cyan-300 mt-1.5">
                          보상 · {m.reward}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {missionSubTab === 'dex' && (
                  <>
                    <div className="grid grid-cols-3 gap-1.5 mb-2.5">
                      {LANDMARK_CATEGORIES.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => setDexTab(c.id)}
                          className={`py-1.5 rounded-lg text-[10px] font-bold transition ${
                            dexTab === c.id ? 'bg-emerald-400 text-slate-950' : 'bg-white/5 text-slate-300'
                          }`}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                    <div className="overflow-y-auto grid grid-cols-2 gap-2 pr-0.5 flex-1">
                      {LANDMARKS.filter((l) => l.cat === dexTab).map((lm) => {
                        const isUnlocked = (data.unlockedLandmarks || []).includes(lm.id);
                        return (
                          <button
                            key={lm.id}
                            onClick={() => {
                              setActiveSheet(null);
                              setFollowUser(false);
                              mapRef.current?.flyTo({ center: [lm.lng, lm.lat], zoom: 15.5, duration: 900 });
                            }}
                            className={`text-left p-3 rounded-2xl border transition active:scale-97 ${
                              isUnlocked
                                ? 'bg-emerald-500/12 border-emerald-400/40'
                                : 'bg-white/[0.03] border-white/8'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className={`text-xl ${isUnlocked ? '' : 'grayscale opacity-35'}`}>{lm.emoji}</span>
                              {isUnlocked && <span className="text-[10px] font-bold text-emerald-300">방문함</span>}
                            </div>
                            <div className="text-xs font-bold text-white truncate">{lm.name}</div>
                            <div className="text-[10px] text-slate-400 mt-0.5">{lm.region}</div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {missionSubTab === 'themes' && (
                  <div className="overflow-y-auto space-y-2.5 flex-1">
                    <p className="text-[11px] text-slate-400">
                      색다른 미션을 달성할수록 새로운 감성의 안개 테마가 해금됩니다.
                    </p>
                    {MIST_THEME_LIST.map((theme) => {
                      const unlocked = completedMissionCount >= theme.reqMissions;
                      const active = (data.mistThemeId || 'midnight') === theme.id;
                      return (
                        <button
                          key={theme.id}
                          onClick={() => selectMistTheme(theme)}
                          className={`w-full text-left p-3.5 rounded-2xl border flex items-center gap-3 transition active:scale-98 ${
                            active
                              ? 'border-white bg-white/10'
                              : unlocked
                              ? 'border-white/12 bg-white/[0.04]'
                              : 'border-white/5 bg-white/[0.02] opacity-60'
                          }`}
                        >
                          <div
                            className={`w-10 h-10 rounded-xl bg-gradient-to-br ${theme.swatch} border border-white/20 shrink-0 flex items-center justify-center`}
                          >
                            <Palette className="w-4 h-4 text-white/90" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-extrabold text-white">{theme.name}</span>
                              <span className="text-[10px] font-bold text-cyan-300">
                                {active ? '적용 중' : unlocked ? '사용 가능' : `미션 ${theme.reqMissions}개 필요`}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">{theme.desc}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {/* TAB 2: PHOTO ALBUM TIMELINE */}
            {menuTab === 'photos' && (
              <div className="overflow-y-auto flex-1 pr-0.5">
                {photoPinsSorted.length === 0 ? (
                  <div className="py-10 text-center">
                    <Camera className="w-10 h-10 text-slate-500 mx-auto mb-2.5" />
                    <div className="text-sm font-bold text-slate-200">아직 지도에 남긴 사진이 없어요</div>
                    <p className="text-xs text-slate-400 mt-1 mb-4">
                      방문한 곳의 사진과 한 줄 메모를 폴라로이드 핀으로 남겨보세요
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        onClick={() => {
                          setActiveSheet(null);
                          setShowPhotoCreate(true);
                        }}
                        className="px-4 py-2 rounded-xl bg-white text-slate-950 text-xs font-extrabold active:scale-95"
                      >
                        첫 사진 핀 남기기
                      </button>
                      <button
                        onClick={() => setMenuTab('import')}
                        className="px-4 py-2 rounded-xl bg-white/10 text-white text-xs font-bold active:scale-95"
                      >
                        사진첩 일괄 가져오기
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {photoPinsSorted.map((pin) => (
                      <button
                        key={pin.id}
                        onClick={() => {
                          setActiveSheet(null);
                          setFollowUser(false);
                          mapRef.current?.flyTo({ center: [pin.lng, pin.lat], zoom: 15.5, duration: 900 });
                          setTimeout(() => openPinViewer(pin), 350);
                        }}
                        className="text-left rounded-2xl overflow-hidden bg-white/[0.04] border border-white/10 active:scale-97 transition"
                      >
                        <img
                          src={pin.dataUrl}
                          alt={pin.memo}
                          className="w-full h-28 object-cover bg-slate-900"
                        />
                        <div className="p-2.5">
                          <div className="text-xs font-bold text-white truncate">{pin.memo}</div>
                          <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
                            <span className="truncate max-w-[90px]">{pin.placeName}</span>
                            <span>{pin.date}</span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: PAST RECORD IMPORT */}
            {menuTab === 'import' && (
              <div className="space-y-3 overflow-y-auto">
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-cyan-400" />
                      특정 날짜 이후 기록만 걷기
                    </label>
                    {sinceDate && (
                      <button onClick={() => setSinceDate('')} className="text-[11px] font-semibold text-cyan-300">
                        전체 기간으로
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={sinceDate}
                    onChange={(e) => setSinceDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-sm font-semibold text-white"
                  />
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    {sinceDate
                      ? `${sinceDate} 이후에 촬영된 사진 · 이동 경로만 안개에 반영됩니다.`
                      : '날짜 제한 없이 선택한 파일의 모든 과거 기록을 반영합니다.'}
                  </p>
                </div>

                <label className="block w-full p-3.5 rounded-2xl bg-white/[0.05] border border-white/12 cursor-pointer active:scale-98 transition">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center shrink-0">
                      <Images className="w-5 h-5" />
                    </div>
                    <div className="flex-1">
                      <div className="text-sm font-bold text-white">
                        {importing ? '불러오는 중...' : '사진첩 GPS 일괄 가져오기'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        여행 사진 여러 장 선택 → 촬영 위치 안개 한 방에 걷기
                      </div>
                    </div>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={importing}
                    onChange={handleBatchPhotoImport}
                    className="hidden"
                  />
                </label>

                <label className="block w-full p-3.5 rounded-2xl bg-white/[0.05] border border-white/12 cursor-pointer active:scale-98 transition">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                      <FileUp className="w-5 h-5" />
                    </div>
                    <div className="flex-1">
                      <div className="text-sm font-bold text-white">구글 타임라인(JSON) · GPX 가져오기</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        구글 지도 내보내기 · 스트라바 · 삼성헬스 경로 지원
                      </div>
                    </div>
                  </div>
                  <input
                    type="file"
                    accept=".json,.gpx,application/json,application/gpx+xml"
                    disabled={importing}
                    onChange={handleTimelineImport}
                    className="hidden"
                  />
                </label>

                <button
                  onClick={() => setActiveSheet('flight')}
                  className="w-full text-left p-3.5 rounded-2xl bg-white/[0.05] border border-white/12 flex items-center gap-3 active:scale-98 transition"
                >
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                    <Plane className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">비행기 항로 추가</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      누적 비행 거리 {stats.flightKm.toLocaleString()}km
                    </div>
                  </div>
                </button>
              </div>
            )}

            {/* TAB 4: ACCOUNT */}
            {menuTab === 'account' && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                      <Cloud className="w-4 h-4 text-cyan-400" /> 클라우드 동기화 상태
                    </span>
                    <span className="text-xs font-bold text-emerald-300">{syncState}</span>
                  </div>

                  {user ? (
                    <div className="mt-3 flex items-center justify-between">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-cyan-500/20 text-cyan-300 flex items-center justify-center">
                          <User className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">
                            {user.user_metadata?.name || user.email || '로그인 사용자'}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            폰을 바꿔도 기록이 안전하게 유지됩니다
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={handleLogout}
                        className="px-3 py-1.5 rounded-xl bg-white/10 text-xs font-bold text-slate-200 flex items-center gap-1"
                      >
                        <LogOut className="w-3.5 h-3.5" /> 로그아웃
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2 mt-3">
                      <p className="text-xs text-slate-400 mb-3 leading-relaxed">
                        로그인하면 내가 밝힌 대한민국 지도·도감·사진 핀이 클라우드에 자동 저장되어 초기화되지 않습니다.
                      </p>
                      <button
                        onClick={() => handleOAuthLogin('kakao')}
                        className="w-full py-3 rounded-xl bg-[#FEE500] text-[#191919] font-extrabold text-sm active:scale-98 transition"
                      >
                        카카오로 시작하기
                      </button>
                      <button
                        onClick={() => handleOAuthLogin('google')}
                        className="w-full py-3 rounded-xl bg-white text-slate-900 font-extrabold text-sm active:scale-98 transition"
                      >
                        Google로 계속하기
                      </button>
                      {!isSupabaseConfigured && (
                        <p className="text-[11px] text-amber-300/80 pt-1">
                          ※ Supabase 환경변수를 연결하면 카카오·구글 로그인이 즉시 활성화됩니다.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span>사진 핀 {photoPinsSorted.length}장 · 비행 {stats.flightKm}km</span>
                  <button onClick={resetProgress} className="text-rose-400 font-semibold flex items-center gap-1">
                    <Trash2 className="w-3.5 h-3.5" /> 기록 초기화
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* FLIGHT ROUTE SHEET */}
      {activeSheet === 'flight' && (
        <div
          className="fixed inset-0 z-[700] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full max-w-[400px] rounded-t-3xl sm:rounded-3xl bg-[#0e1424] border-t sm:border border-white/12 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-extrabold text-white">비행 항로 기록</h3>
              <button onClick={() => setActiveSheet(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <select
                value={fromAirport}
                onChange={(e) => setFromAirport(e.target.value)}
                className="w-full px-3.5 py-3 rounded-xl bg-white/5 border border-white/10 text-sm font-semibold text-white"
              >
                {AIRPORTS.map((a) => (
                  <option key={a.code} value={a.code} className="bg-slate-900">
                    출발 · {a.code} ({a.name})
                  </option>
                ))}
              </select>
              <select
                value={toAirport}
                onChange={(e) => setToAirport(e.target.value)}
                className="w-full px-3.5 py-3 rounded-xl bg-white/5 border border-white/10 text-sm font-semibold text-white"
              >
                {AIRPORTS.map((a) => (
                  <option key={a.code} value={a.code} className="bg-slate-900">
                    도착 · {a.code} ({a.name})
                  </option>
                ))}
              </select>
              <button
                onClick={handleAddFlight}
                className="w-full py-3.5 rounded-2xl bg-white text-slate-950 font-extrabold text-sm active:scale-95 transition"
              >
                항로 추가하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PHOTO PIN CREATE MODAL */}
      {showPhotoCreate && (
        <div
          className="fixed inset-0 z-[700] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowPhotoCreate(false)}
        >
          <div
            className="w-full max-w-[390px] rounded-t-3xl sm:rounded-3xl bg-[#0e1424] border-t sm:border border-white/12 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-extrabold text-white">사진 핀 남기기</h3>
              <button onClick={() => setShowPhotoCreate(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <label className="w-full h-48 rounded-2xl border border-dashed border-white/20 bg-white/[0.03] overflow-hidden cursor-pointer flex flex-col items-center justify-center mb-3">
              {draftPhotoUrl ? (
                <img src={draftPhotoUrl} alt="미리보기" className="w-full h-full object-cover" />
              ) : (
                <div className="text-center text-slate-400">
                  <Camera className="w-7 h-7 mx-auto mb-1.5 text-slate-300" />
                  <div className="text-xs font-semibold text-slate-300">사진 촬영 또는 앨범 선택</div>
                </div>
              )}
              <input type="file" accept="image/*" onChange={handlePhotoFileChange} className="hidden" />
            </label>

            {draftPhotoMeta && (
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-500/12 border border-emerald-400/30 mb-3 text-xs">
                <span className="text-emerald-300 font-semibold flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> 사진 촬영 위치 감지됨 ({draftPhotoMeta.date})
                </span>
                <button
                  onClick={() => setUsePhotoLocation((v) => !v)}
                  className="text-[11px] font-bold text-white underline"
                >
                  {usePhotoLocation ? '촬영 위치에 꽂기' : '현재 위치에 꽂기'}
                </button>
              </div>
            )}

            <input
              type="text"
              maxLength={60}
              value={draftMemo}
              onChange={(e) => setDraftMemo(e.target.value)}
              placeholder={`${placeName}에서의 한 줄 메모`}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder-slate-500 mb-3"
            />

            <button
              onClick={handleSavePhotoPin}
              className="w-full py-3.5 rounded-2xl bg-white text-slate-950 font-extrabold text-sm active:scale-95 transition"
            >
              지도에 남기기
            </button>
          </div>
        </div>
      )}

      {/* POLAROID PHOTO VIEWER + INLINE MEMO EDITOR */}
      {selectedPin && (
        <div
          className="fixed inset-0 z-[750] bg-black/75 backdrop-blur-xs flex items-center justify-center p-5"
          onClick={() => setSelectedPin(null)}
        >
          <div
            className="w-full max-w-[330px] bg-white rounded-2xl p-3 pb-4 shadow-2xl text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={selectedPin.dataUrl}
              alt={selectedPin.memo}
              className="w-full aspect-square object-cover rounded-xl bg-slate-100"
            />

            <div className="mt-3 px-1">
              {editingMemo ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={60}
                    value={editMemoText}
                    onChange={(e) => setEditMemoText(e.target.value)}
                    autoFocus
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-900"
                  />
                  <button onClick={handleUpdatePinMemo} className="p-2 rounded-lg bg-slate-900 text-white">
                    <Check className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-bold text-slate-900 leading-snug">{selectedPin.memo}</div>
                  <button
                    onClick={() => {
                      setEditMemoText(selectedPin.memo || '');
                      setEditingMemo(true);
                    }}
                    className="p-1 text-slate-400 hover:text-slate-700 shrink-0"
                    title="메모 수정"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5">
                <span>{selectedPin.placeName}</span>
                <span>{selectedPin.date}</span>
              </div>
            </div>

            <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-200">
              <button
                onClick={() => handleDeletePhotoPin(selectedPin.id)}
                className="text-xs font-semibold text-rose-500"
              >
                삭제
              </button>
              <button
                onClick={() => setSelectedPin(null)}
                className="px-4 py-1.5 rounded-full bg-slate-900 text-white text-xs font-bold"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
