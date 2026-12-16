export const LANDMARK_CATEGORIES = [
  { id: 'hangang', name: '한강 · 공원', emoji: '🌉' },
  { id: 'seoul', name: '서울 핫플 · 명소', emoji: '🏙️' },
  { id: 'korea', name: '전국 대표 여행지', emoji: '🇰🇷' },
];

export const LANDMARKS = [
  // 한강 & 공원 (성수동 바로 옆 명소 포함 -> 지금 바로 체험 가능!)
  { id: 'seoul_forest', cat: 'hangang', name: '서울숲', region: '서울 성동구', emoji: '🌳', lat: 37.5444, lng: 127.0374, reward: 100 },
  { id: 'seongsu_bridge', cat: 'hangang', name: '성수대교', region: '서울 한강', emoji: '🌉', lat: 37.5372, lng: 127.0352, reward: 100 },
  { id: 'ttukseom', cat: 'hangang', name: '뚝섬 한강공원', region: '서울 광진구', emoji: '⛵', lat: 37.5293, lng: 127.0699, reward: 100 },
  { id: 'banpo_bridge', cat: 'hangang', name: '반포대교 무지개분수', region: '서울 서초구', emoji: '🌈', lat: 37.5146, lng: 126.9959, reward: 120 },
  { id: 'yeouido_park', cat: 'hangang', name: '여의도 한강공원', region: '서울 영등포구', emoji: '🧺', lat: 37.5284, lng: 126.9343, reward: 100 },
  { id: 'mapo_bridge', cat: 'hangang', name: '마포대교', region: '서울 한강', emoji: '🌉', lat: 37.5332, lng: 126.9367, reward: 100 },
  { id: 'jamsil_bridge', cat: 'hangang', name: '잠실대교', region: '서울 한강', emoji: '🌉', lat: 37.5249, lng: 127.0914, reward: 100 },
  { id: 'namsan_park', cat: 'hangang', name: '남산 둘레길', region: '서울 중구', emoji: '⛰️', lat: 37.5512, lng: 126.9882, reward: 120 },

  // 서울 핵심 명소 & 핫플
  { id: 'seongsu_street', cat: 'seoul', name: '성수 연무장길', region: '서울 성동구', emoji: '☕', lat: 37.5445, lng: 127.056, reward: 80 },
  { id: 'gwanghwamun', cat: 'seoul', name: '광화문광장', region: '서울 종로구', emoji: '🏛️', lat: 37.5724, lng: 126.9769, reward: 120 },
  { id: 'gyeongbokgung', cat: 'seoul', name: '경복궁', region: '서울 종로구', emoji: '🏯', lat: 37.5796, lng: 126.977, reward: 120 },
  { id: 'lotte_tower', cat: 'seoul', name: '롯데월드타워', region: '서울 송파구', emoji: '🗼', lat: 37.5125, lng: 127.1025, reward: 120 },
  { id: 'coex', cat: 'seoul', name: '코엑스 별마당', region: '서울 강남구', emoji: '📚', lat: 37.5116, lng: 127.0595, reward: 100 },
  { id: 'hongdae', cat: 'seoul', name: '홍대 걷고싶은거리', region: '서울 마포구', emoji: '🎸', lat: 37.5563, lng: 126.9236, reward: 100 },
  { id: 'bukchon', cat: 'seoul', name: '북촌 한옥마을', region: '서울 종로구', emoji: '🏘️', lat: 37.5826, lng: 126.983, reward: 120 },
  { id: 'itaewon', cat: 'seoul', name: '이태원 경리단길', region: '서울 용산구', emoji: '🌃', lat: 37.5345, lng: 126.9946, reward: 100 },

  // 전국 대표 여행지
  { id: 'haeundae', cat: 'korea', name: '부산 해운대', region: '부산 해운대구', emoji: '🏖️', lat: 35.1587, lng: 129.1604, reward: 200 },
  { id: 'gwangalli', cat: 'korea', name: '부산 광안대교', region: '부산 수영구', emoji: '🎆', lat: 35.1532, lng: 129.1186, reward: 200 },
  { id: 'seongsan', cat: 'korea', name: '제주 성산일출봉', region: '제주 서귀포시', emoji: '🌋', lat: 33.4581, lng: 126.9426, reward: 250 },
  { id: 'aewol', cat: 'korea', name: '제주 애월 카페거리', region: '제주 제주시', emoji: '🍊', lat: 33.4623, lng: 126.3114, reward: 220 },
  { id: 'gyeongpo', cat: 'korea', name: '강릉 경포해변', region: '강원 강릉시', emoji: '🌊', lat: 37.8056, lng: 128.9076, reward: 200 },
  { id: 'hwangridan', cat: 'korea', name: '경주 황리단길', region: '경북 경주시', emoji: '🏺', lat: 35.8376, lng: 129.2096, reward: 200 },
  { id: 'jeonju', cat: 'korea', name: '전주 한옥마을', region: '전북 전주시', emoji: '🥘', lat: 35.815, lng: 127.153, reward: 200 },
  { id: 'yeosu', cat: 'korea', name: '여수 밤바다', region: '전남 여수시', emoji: '🌙', lat: 34.7393, lng: 127.7434, reward: 200 },
  { id: 'songdo', cat: 'korea', name: '송도 센트럴파크', region: '인천 연수구', emoji: '🏙️', lat: 37.3925, lng: 126.6396, reward: 150 },
];
