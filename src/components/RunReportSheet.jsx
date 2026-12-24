import React from 'react';
import { Download, Flame, X } from 'lucide-react';
import { formatArea } from '../geo/polygonTurf';
import { formatDuration } from '../geo/runGuard';
import { downloadRunShareCard } from '../geo/shareCard';

export default function RunReportSheet({
  open,
  onClose,
  totalRunKm,
  myAreaM2,
  myRank,
  weeklyChart,
  runningStreak,
  personalBests,
  weeklyMissions,
  runHistory,
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[700] bg-[#191F28]/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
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
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#F2F4F6] text-[#6B7684] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 pr-1 space-y-4">
          {/* 7-Day Activity Bar Chart */}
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

          {/* Weekly Micro-Missions */}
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
  );
}
