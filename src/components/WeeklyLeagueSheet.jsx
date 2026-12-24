import React from 'react';
import { ArrowDown, ArrowUp, Clock, Navigation, X } from 'lucide-react';
import { formatArea } from '../geo/polygonTurf';
import { DEMOTE_START, PROMOTE_CUTOFF } from '../geo/weeklyLeague';

export default function WeeklyLeagueSheet({
  open,
  onClose,
  currentTier,
  timeLeftLabel,
  myRank,
  areaToPromote,
  leagueStandings,
  territoryByOwnerId,
  onFlyToRival,
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[700] bg-[#191F28]/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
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
            onClick={onClose}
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
                  onClick={() => hasMapTurf && onFlyToRival(row)}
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
  );
}
