import React, { useRef } from 'react';
import {
  BookOpen,
  Cloud,
  Footprints,
  LogOut,
  Pause,
  Trash2,
  Upload,
  User,
  Volume2,
  Watch,
  X,
} from 'lucide-react';
import { isSupabaseConfigured, signInWithOAuth, signOutUser } from '../lib/supabase';

export default function SettingsSheet({
  open,
  onClose,
  user,
  setUser,
  myOwnerName,
  customNickname,
  onNicknameChange,
  voiceEnabled,
  onToggleVoiceCoach,
  autoPauseEnabled,
  onToggleAutoPause,
  simMode,
  onToggleSimMode,
  simSpeedKmh,
  onChangeSimSpeed,
  onWatchGpxUpload,
  onOpenOnboarding,
  onResetAll,
  onToast,
}) {
  const gpxInputRef = useRef(null);
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[700] bg-[#191F28]/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[420px] max-h-[85dvh] overflow-y-auto rounded-t-[30px] sm:rounded-[30px] bg-white px-5 pt-3 pb-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-[#E5E8EB] mx-auto mb-4" />
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[18px] font-extrabold text-[#191F28] tracking-tight">설정</h2>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#F2F4F6] text-[#6B7684] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={gpxInputRef}
          type="file"
          accept=".gpx,application/gpx+xml,text/xml"
          onChange={onWatchGpxUpload}
          className="hidden"
        />

        {/* Watch Sync Card */}
        <div className="rounded-2xl bg-[#F8F6FF] border border-[#6C5CE7]/15 p-4 mb-3">
          <div className="text-xs font-extrabold text-[#191F28] flex items-center gap-1.5 mb-1">
            <Watch className="w-4 h-4 text-[#6C5CE7]" />
            워치 러닝 기록 가져오기 (.GPX)
          </div>
          <p className="text-[11px] text-[#6B7684] leading-relaxed mb-2.5">
            갤럭시 워치(삼성 헬스) · 가민 · 스트라바 · 애플 워치에서 내보낸 GPX 파일을 올리면 바로 내 영토로 점령됩니다.
          </p>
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
            onChange={(e) => onNicknameChange(e.target.value)}
            placeholder="지도와 리그에 표시될 닉네임 (예: 성수러너)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E5E8EB] text-xs font-semibold text-[#191F28] placeholder:text-[#B0B8C1] focus:outline-none focus:border-[#6C5CE7]"
          />
        </div>

        {/* Voice Coach & Auto-Pause */}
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
              onClick={onToggleVoiceCoach}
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
              onClick={onToggleAutoPause}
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
              onClick={onToggleSimMode}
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
                    onClick={() => onChangeSimSpeed(opt.v)}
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
                onClick={() => signInWithOAuth('kakao').then((r) => r.error && onToast(r.error.message))}
                className="w-full py-2.5 rounded-xl bg-[#FEE500] text-[#191919] font-bold text-xs"
              >
                카카오로 시작하기
              </button>
              <button
                onClick={() => signInWithOAuth('google').then((r) => r.error && onToast(r.error.message))}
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
            onClick={onOpenOnboarding}
            className="py-3 rounded-2xl bg-[#F3F0FF] text-[#6C5CE7] text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5" /> 가이드 다시 보기
          </button>
          <button
            onClick={onResetAll}
            className="py-3 rounded-2xl bg-[#FFF0F3] text-[#FF4769] text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" /> 기록 초기화
          </button>
        </div>
      </div>
    </div>
  );
}
