import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Camera,
  LocateFixed,
  Navigation,
  Plane,
  Trash2,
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
import { LANDMARK_CATEGORIES, LANDMARKS } from './geo/landmarks';
import { fogSound } from './geo/sound';

const DEFAULT_POS = { lat: 37.5445, lng: 127.056 };

function compressPhotoFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 420;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.8));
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
  const [followUser, setFollowUser] = useState(true);
  const [toast, setToast] = useState(null);

  // Clean unified sheet: null | 'dex' | 'flight'
  const [activeSheet, setActiveSheet] = useState(null);
  const [dexTab, setDexTab] = useState('hangang');
  const [fromAirport, setFromAirport] = useState('GMP');
  const [toAirport, setToAirport] = useState('CJU');

  // Photo pin modal
  const [showPhotoCreate, setShowPhotoCreate] = useState(false);
  const [draftPhotoUrl, setDraftPhotoUrl] = useState(null);
  const [draftMemo, setDraftMemo] = useState('');
  const [selectedPin, setSelectedPin] = useState(null);

  const mapRef = useRef(null);
  const watchIdRef = useRef(null);
  const lastFixRef = useRef({ lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng, t: Date.now() });
  const lastGeoRef = useRef({ lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng });
  const walkAnimRef = useRef(null);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2400);
  };

  const maybeUpdatePlaceName = async (lat, lng, force = false) => {
    const d = haversineMeters(lastGeoRef.current.lat, lastGeoRef.current.lng, lat, lng);
    if (!force && d < 280) return;
    lastGeoRef.current = { lat, lng };
    const name = await fetchKoreanPlaceName(lat, lng);
    if (name) setPlaceName(name);
  };

  const visitPoint = (lat, lng, options = { countDist: true, startNewSegment: false }) => {
    const now = Date.now();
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
      showToast('GPS 기록을 잠시 멈췄습니다');
      return;
    }

    if (!navigator.geolocation) {
      showToast('이 브라우저에서는 GPS를 지원하지 않습니다');
      return;
    }

    setGpsActive(true);
    setFollowUser(true);
    showToast('현재 위치를 찾는 중...');

    let firstFix = true;
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (firstFix) {
          firstFix = false;
          visitPoint(latitude, longitude, { countDist: false, startNewSegment: true });
          maybeUpdatePlaceName(latitude, longitude, true);
          mapRef.current?.setView([latitude, longitude], 15, { animate: true });
          showToast('실제 위치 기록을 시작했습니다');
        } else {
          visitPoint(latitude, longitude, { countDist: true, startNewSegment: false });
        }
      },
      (err) => {
        setGpsActive(false);
        showToast(err.code === 1 ? '위치 권한을 허용해 주세요' : 'GPS 신호를 잡지 못했습니다');
      },
      { enableHighAccuracy: true, maximumAge: 1500, timeout: 12000 }
    );
  };

  // Tap map to smoothly preview movement when GPS is off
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
        [a1.lat, a1.lng],
        [a2.lat, a2.lng],
      ],
      { padding: [64, 64], animate: true }
    );
    showToast(`${a1.code} → ${a2.code} 비행 항로가 기록되었습니다`);
  };

  const handlePhotoFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressPhotoFile(file);
      setDraftPhotoUrl(compressed);
    } catch {
      showToast('사진을 불러오지 못했습니다');
    }
  };

  const handleSavePhotoPin = () => {
    if (!draftPhotoUrl) {
      showToast('사진을 먼저 선택해 주세요');
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const newPin = {
      id: Date.now(),
      lat: position.lat,
      lng: position.lng,
      dataUrl: draftPhotoUrl,
      memo: draftMemo.trim() || `${placeName}`,
      placeName,
      date: today,
    };
    fogSound.chest();
    setData((cur) => {
      const updated = {
        ...cur,
        photoPins: [...(cur.photoPins || []), newPin],
      };
      saveFogData(updated);
      return updated;
    });
    setDraftPhotoUrl(null);
    setDraftMemo('');
    setShowPhotoCreate(false);
    showToast('사진이 지도에 기록되었습니다');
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
  };

  const resetProgress = () => {
    if (!window.confirm('탐험 기록을 초기화할까요?')) return;
    const empty = {
      cells: [],
      paths: [],
      flights: [],
      unlockedLandmarks: [],
      photoPins: [],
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
  const areaLabel =
    stats.areaKm2 >= 0.1
      ? `${stats.areaKm2.toFixed(2)} km²`
      : `${Math.round(stats.areaM2).toLocaleString()} m²`;
  const unlockedCount = (data.unlockedLandmarks || []).length;

  return (
    <div className="relative h-[100dvh] w-full bg-[#0b1120] overflow-hidden">
      {/* FULL-BLEED MAP + NATURAL ORGANIC MIST */}
      <FogMap
        position={position}
        cells={data.cells}
        paths={data.paths}
        flights={data.flights}
        unlockedLandmarks={data.unlockedLandmarks}
        photoPins={data.photoPins}
        walkMode={!gpsActive}
        followUser={followUser}
        onMapTapWalk={handleMapTapWalk}
        onSelectPhotoPin={(pin) => setSelectedPin(pin)}
        mapRefOut={mapRef}
      />

      {/* SINGLE MINIMAL TOP PILL (Apple Maps style) */}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[500]">
        <button
          onClick={() => setActiveSheet('dex')}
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
        <div className="fixed top-16 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-slate-950/90 backdrop-blur-md border border-white/15 text-white text-xs font-semibold shadow-xl z-[650] whitespace-nowrap">
          {toast}
        </div>
      )}

      {/* SINGLE RIGHT-SIDE RECENTER BUTTON */}
      <button
        onClick={() => {
          setFollowUser(true);
          mapRef.current?.setView([position.lat, position.lng], 15, { animate: true });
        }}
        className="fixed right-4 bottom-24 w-11 h-11 rounded-full bg-slate-950/80 backdrop-blur-xl border border-white/15 text-white flex items-center justify-center shadow-lg active:scale-90 z-[500]"
        title="내 위치로"
      >
        <LocateFixed className="w-5 h-5" />
      </button>

      {/* CLEAN 3-TAB FLOATING BAR (Zero clutter!) */}
      <nav className="fixed bottom-5 left-1/2 -translate-x-1/2 w-[calc(100%-32px)] max-w-[340px] z-[500]">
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
            onClick={() => setActiveSheet('dex')}
            className="py-2.5 rounded-full text-xs font-bold text-slate-200 hover:bg-white/10 flex items-center justify-center gap-1.5 transition active:scale-95"
          >
            <Award className="w-4 h-4" />
            <span>도감 · 기록</span>
          </button>
        </div>
      </nav>

      {/* UNIFIED DEX + RECAP + FLIGHT SHEET */}
      {activeSheet === 'dex' && (
        <div
          className="fixed inset-0 z-[700] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full max-w-[440px] max-h-[84dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0e1424] border-t sm:border border-white/12 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4 sm:hidden" />

            {/* Compact Recap Header */}
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-extrabold text-white">내 대한민국 탐험</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {areaLabel} · {stats.distanceKm.toFixed(1)}km 이동 · 도감 {unlockedCount}/{LANDMARKS.length}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setActiveSheet('flight')}
                  className="px-3 py-1.5 rounded-full bg-white/10 text-xs font-bold text-amber-300 flex items-center gap-1 active:scale-95"
                >
                  <Plane className="w-3.5 h-3.5" /> 비행 추가
                </button>
                <button onClick={() => setActiveSheet(null)} className="p-1.5 text-slate-400">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Category Tabs */}
            <div className="grid grid-cols-3 gap-1.5 mb-3">
              {LANDMARK_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setDexTab(c.id)}
                  className={`py-2 rounded-xl text-xs font-bold transition ${
                    dexTab === c.id
                      ? 'bg-white text-slate-950'
                      : 'bg-white/5 text-slate-300'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            {/* Landmark List */}
            <div className="overflow-y-auto grid grid-cols-2 gap-2 pr-0.5 flex-1">
              {LANDMARKS.filter((l) => l.cat === dexTab).map((lm) => {
                const isUnlocked = (data.unlockedLandmarks || []).includes(lm.id);
                return (
                  <button
                    key={lm.id}
                    onClick={() => {
                      setActiveSheet(null);
                      setFollowUser(false);
                      mapRef.current?.setView([lm.lat, lm.lng], 15, { animate: true });
                    }}
                    className={`text-left p-3 rounded-2xl border transition active:scale-97 ${
                      isUnlocked
                        ? 'bg-emerald-500/12 border-emerald-400/40'
                        : 'bg-white/[0.03] border-white/8'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className={`text-xl ${isUnlocked ? '' : 'grayscale opacity-35'}`}>{lm.emoji}</span>
                      {isUnlocked && (
                        <span className="text-[10px] font-bold text-emerald-300">방문함</span>
                      )}
                    </div>
                    <div className="text-xs font-bold text-white truncate">{lm.name}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{lm.region}</div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400">
              <span>사진 핀 {(data.photoPins || []).length}장 · 비행 {stats.flightKm}km</span>
              <button onClick={resetProgress} className="text-rose-400 font-semibold flex items-center gap-1">
                <Trash2 className="w-3.5 h-3.5" /> 초기화
              </button>
            </div>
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

            <label className="w-full h-44 rounded-2xl border border-dashed border-white/20 bg-white/[0.03] overflow-hidden cursor-pointer flex flex-col items-center justify-center mb-3">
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

            <input
              type="text"
              maxLength={40}
              value={draftMemo}
              onChange={(e) => setDraftMemo(e.target.value)}
              placeholder={`${placeName}에서의 한 줄 기록`}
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

      {/* POLAROID PHOTO VIEWER */}
      {selectedPin && (
        <div
          className="fixed inset-0 z-[750] bg-black/75 backdrop-blur-xs flex items-center justify-center p-5"
          onClick={() => setSelectedPin(null)}
        >
          <div
            className="w-full max-w-[320px] bg-white rounded-2xl p-3 pb-5 shadow-2xl text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={selectedPin.dataUrl}
              alt={selectedPin.memo}
              className="w-full aspect-square object-cover rounded-xl bg-slate-100"
            />
            <div className="mt-3 px-1">
              <div className="text-sm font-bold text-slate-900">{selectedPin.memo}</div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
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
