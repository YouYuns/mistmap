// Geospatial utilities: Haversine spherical distance & Korean reverse geocoding

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Free OpenStreetMap Nominatim reverse geocoding for Korean gu/dong label
export async function fetchKoreanPlaceName(lat, lng) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=14&accept-language=ko`
    );
    if (!res.ok) return null;
    const json = await res.json();
    const addr = json.address || {};
    const city = addr.city || addr.province || '';
    const gu = addr.borough || addr.county || addr.suburb || '';
    const dong = addr.quarter || addr.neighbourhood || addr.town || addr.village || '';
    const parts = [gu, dong].filter(Boolean);
    if (parts.length > 0) return parts.join(' ');
    return city || '대한민국';
  } catch {
    return null;
  }
}
