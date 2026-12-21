// Crisp Korean Voice Coach using Web Speech API (런데이 / Nike Run Club style)
// Safely no-ops on environments without speechSynthesis

class VoiceCoach {
  constructor() {
    this.enabled = true;
    try {
      const saved = localStorage.getItem('looprun_voice_coach');
      if (saved !== null) this.enabled = saved === '1';
    } catch {}
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
    try {
      localStorage.setItem('looprun_voice_coach', this.enabled ? '1' : '0');
    } catch {}
    if (!this.enabled) this.stop();
  }

  stop() {
    try {
      window.speechSynthesis?.cancel();
    } catch {}
  }

  speak(text) {
    if (!this.enabled || !text) return;
    try {
      if (!('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'ko-KR';
      utter.rate = 1.05;
      utter.pitch = 1.0;
      utter.volume = 0.95;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore unsupported TTS environments
    }
  }
}

export const voiceCoach = new VoiceCoach();
