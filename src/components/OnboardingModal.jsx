import React, { useState } from 'react';
import { Award, Layers, ShieldCheck, Swords } from 'lucide-react';

const SLIDES = [
  {
    icon: Layers,
    badge: 'STEP 01',
    title: '뛰어서 그리는\n나만의 동네 영토',
    desc: '한 바퀴 도형을 그리며 달리면\n안쪽 면적 전체가 내 영토로 확정됩니다.',
    accentBg: 'bg-[#F3F0FF]',
    accentText: 'text-[#6C5CE7]',
  },
  {
    icon: Swords,
    badge: 'STEP 02',
    title: '겹쳐 달리면\n그만큼 영토 탈취',
    desc: '다른 러너의 구역 위를 겹쳐 그리면\n겹친 조각만 깔끔하게 내 영토로 가져옵니다.',
    accentBg: 'bg-[#FFF0F3]',
    accentText: 'text-[#FF4769]',
  },
  {
    icon: Award,
    badge: 'STEP 03',
    title: '매주 월요일,\n동네 20인 주간 리그',
    desc: '비슷한 실력의 이웃 20명과 승급전을 펼쳐요.\n차량과 자전거는 속도로 자동 차단됩니다.',
    accentBg: 'bg-[#F3F0FF]',
    accentText: 'text-[#6C5CE7]',
  },
];

export default function OnboardingModal({ onFinish }) {
  const [step, setStep] = useState(0);
  const current = SLIDES[step];
  const Icon = current.icon;
  const isLast = step === SLIDES.length - 1;

  return (
    <div className="fixed inset-0 z-[900] bg-[#191F28]/55 backdrop-blur-sm flex items-center justify-center p-5">
      <div className="w-full max-w-[350px] rounded-[32px] bg-white p-7 shadow-2xl text-center">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <img src="/icon-192.png" alt="LOOPRUN" className="w-6 h-6 rounded-lg shadow-xs" />
            <span className="text-[12px] font-extrabold tracking-wider text-[#191F28]">
              LOOPRUN
            </span>
          </div>
          <button
            onClick={onFinish}
            className="text-xs font-semibold text-[#8B95A1] hover:text-[#4E5968]"
          >
            건너뛰기
          </button>
        </div>

        {/* Icon emblem */}
        <div
          className={`w-16 h-16 rounded-[22px] ${current.accentBg} ${current.accentText} flex items-center justify-center mx-auto mb-5`}
        >
          <Icon className="w-7 h-7" />
        </div>

        <div className="text-[11px] font-bold tracking-wider text-[#8B95A1] mb-2">
          {current.badge}
        </div>

        <h2 className="text-[22px] font-extrabold text-[#191F28] leading-snug tracking-tight whitespace-pre-line mb-3">
          {current.title}
        </h2>

        <p className="text-[13px] text-[#6B7684] leading-relaxed whitespace-pre-line mb-7">
          {current.desc}
        </p>

        {/* Progress dots */}
        <div className="flex items-center justify-center gap-1.5 mb-6">
          {SLIDES.map((_, idx) => (
            <button
              key={idx}
              onClick={() => setStep(idx)}
              className={`h-1.5 rounded-full transition-all ${
                idx === step ? 'w-6 bg-[#6C5CE7]' : 'w-1.5 bg-[#E5E8EB]'
              }`}
            />
          ))}
        </div>

        {/* Primary Action */}
        <button
          onClick={() => {
            if (isLast) onFinish();
            else setStep((s) => s + 1);
          }}
          className="w-full h-13 rounded-2xl bg-[#6C5CE7] hover:bg-[#5B4CE6] text-white font-bold text-[15px] shadow-[0_8px_22px_rgba(108,92,231,0.3)] active:scale-[0.98] transition"
        >
          {isLast ? '루프런 시작하기' : '다음'}
        </button>

        <div className="mt-4 flex items-center justify-center gap-1 text-[11px] text-[#8B95A1]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#6C5CE7]" />
          시속 5.5 ~ 19.5 km/h 러닝 전용 GPS 검증
        </div>
      </div>
    </div>
  );
}
