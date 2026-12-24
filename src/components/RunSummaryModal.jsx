import React from 'react';
import { ArrowUp, CheckCircle2, Download, MapPin, Swords } from 'lucide-react';
import { formatArea } from '../geo/polygonTurf';
import { downloadRunShareCard } from '../geo/shareCard';

export default function RunSummaryModal({ summary, myAreaM2, currentTier, onClose, onToast }) {
  if (!summary) return null;

  return (
    <div
      className="fixed inset-0 z-[750] bg-[#191F28]/50 backdrop-blur-xs flex items-center justify-center p-5"
      onClick={onClose}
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
          <MapPin className="w-3 h-3" /> {summary.placeName} · {summary.date}
        </p>

        {summary.prevRank > summary.nextRank && (
          <div className="mt-3 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F3F0FF] text-[#6C5CE7] text-xs font-bold">
            <ArrowUp className="w-3.5 h-3.5" />
            주간 리그 순위 상승 #{summary.prevRank} → #{summary.nextRank}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 my-5">
          <div className="rounded-2xl bg-[#F7F8FA] p-3.5">
            <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider">
              DISTANCE
            </div>
            <div className="text-base font-extrabold text-[#191F28] tabular-nums mt-1">
              {summary.distanceKm.toFixed(2)} km
            </div>
            <div className="text-[11px] text-[#6B7684] tabular-nums">{summary.avgPace}/km</div>
          </div>
          <div className="rounded-2xl bg-[#F8F6FF] p-3.5">
            <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider">
              CLAIMED
            </div>
            <div className="text-base font-extrabold text-[#6C5CE7] tabular-nums mt-1">
              +{formatArea(summary.claimedAreaM2)}
            </div>
            <div className="text-[11px] text-[#6B7684]">
              {summary.shapeType === 'LOOP' ? '폐곡선 루프' : '코스 영토'}
            </div>
          </div>
          <div className="rounded-2xl bg-[#FFF5F7] p-3.5">
            <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider">
              CARVED
            </div>
            <div className="text-base font-extrabold text-[#FF4769] tabular-nums mt-1 inline-flex items-center gap-1">
              <Swords className="w-3.5 h-3.5" />
              {formatArea(summary.stolenAreaM2)}
            </div>
            {summary.stolenFrom?.length > 0 && (
              <div className="text-[10px] text-[#6B7684] truncate mt-0.5">
                {summary.stolenFrom.join(', ')}
              </div>
            )}
          </div>
          <div className="rounded-2xl bg-[#F7F8FA] p-3.5">
            <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider">
              LEAGUE
            </div>
            <div className="text-base font-extrabold text-[#191F28] tabular-nums mt-1">
              #{summary.nextRank} <span className="text-xs text-[#8B95A1]">/ 20</span>
            </div>
            <div className="text-[11px] text-[#6C5CE7] font-semibold">{currentTier.name}</div>
          </div>
        </div>

        {summary.splits?.length > 0 && (
          <div className="mb-4 rounded-2xl bg-[#F7F8FA] p-3 text-left">
            <div className="text-[10px] font-bold text-[#8B95A1] uppercase tracking-wider mb-1.5">
              1KM SPLITS
            </div>
            <div className="flex flex-wrap gap-1.5">
              {summary.splits.map((s) => (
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
              downloadRunShareCard(summary, myAreaM2, summary.nextRank);
              onToast('인증 카드가 저장되었습니다');
            }}
            className="w-full h-12 rounded-2xl bg-[#6C5CE7] text-white font-bold text-sm flex items-center justify-center gap-1.5 active:scale-98 transition"
          >
            <Download className="w-4 h-4" />
            인증 카드 저장
          </button>
          <button
            onClick={onClose}
            className="w-full h-11 rounded-2xl bg-[#F2F4F6] text-[#4E5968] font-bold text-sm active:scale-98 transition"
          >
            지도로 돌아가기
          </button>
        </div>
      </div>
    </div>
  );
}
