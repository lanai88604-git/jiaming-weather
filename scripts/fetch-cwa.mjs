// 從中央氣象署開放資料抓取嘉明湖附近測站的即時觀測，整理成小的 JSON。
// 授權碼放在 GitHub 的 Secret（CWA_API_KEY），不會出現在網頁或程式碼裡。
// 用法：CWA_API_KEY=xxxx node scripts/fetch-cwa.mjs out/cwa.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const KEY = process.env.CWA_API_KEY;
const OUT = process.argv[2] || 'out/cwa.json';
const IDS = ['C0S750', 'C1S670', 'C0V930']; // 向陽、摩天、天池
if (!KEY) { console.error('缺少 CWA_API_KEY'); process.exit(1); }

const api = id => `https://opendata.cwa.gov.tw/api/v1/rest/datastore/${id}?Authorization=${encodeURIComponent(KEY)}&StationId=${IDS.join(',')}`;
async function get(id) {
  const res = await fetch(api(id));
  if (!res.ok) throw new Error(`${id} HTTP ${res.status}`);
  const j = await res.json();
  return j?.records?.Station ?? [];
}
// 氣象署用 -99、-999 等表示缺值
const num = v => { const n = Number(v); return Number.isFinite(n) && n > -90 ? n : null; };
const str = v => (typeof v === 'string' && v && !/^-?99/.test(v) ? v : null);

const [wx, rain] = await Promise.all([
  get('O-A0001-001').catch(e => { console.error(e.message); return []; }), // 自動氣象站
  get('O-A0002-001').catch(e => { console.error(e.message); return []; }), // 自動雨量站
]);
if (!wx.length && !rain.length) { console.error('兩個資料集都沒有回傳資料'); process.exit(1); }

const stations = {};
for (const s of wx) {
  const w = s.WeatherElement ?? {};
  const de = w.DailyExtreme ?? {};
  stations[s.StationId] = {
    name: s.StationName,
    time: s.ObsTime?.DateTime ?? null,
    temp: num(w.AirTemperature),
    hum: num(w.RelativeHumidity),
    wind: num(w.WindSpeed),
    windDir: num(w.WindDirection),
    gust: num(w.GustInfo?.PeakGustSpeed),
    pressure: num(w.AirPressure),
    weather: str(w.Weather),
    hi: num(de.DailyHigh?.TemperatureInfo?.AirTemperature),
    lo: num(de.DailyLow?.TemperatureInfo?.AirTemperature),
    rain: { now: num(w.Now?.Precipitation) },
  };
}
for (const s of rain) {
  const r = s.RainfallElement ?? {};
  const st = stations[s.StationId] ??= { name: s.StationName, time: s.ObsTime?.DateTime ?? null };
  st.rain = {
    ...(st.rain || {}),
    now: num(r.Now?.Precipitation) ?? st.rain?.now ?? null,
    m10: num(r.Past10Min?.Precipitation),
    h1: num(r.Past1hr?.Precipitation),
    h3: num(r.Past3hr?.Precipitation),
    h24: num(r.Past24hr?.Precipitation),
  };
  if (!st.time) st.time = s.ObsTime?.DateTime ?? null;
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), stations }, null, 1));
console.log('已寫入', OUT, Object.keys(stations).join(', '));
