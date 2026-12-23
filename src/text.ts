/** Both languages. English page text lives in index.html; everything else is here. */
export type Lang = "en" | "id";
export const LOCALE: Record<Lang, string> = { en: "en-GB", id: "id-ID" };

let lang: Lang = "en";
export const getLang = () => lang;
export const setLang = (l: Lang) => { lang = l; };

/** The link wins over the saved choice. Without either, the page is in English. */
export function pickLang(search: string, saved: string | null): Lang {
  const asked = new URLSearchParams(search).get("lang") ?? saved;
  return asked === "id" ? "id" : "en";
}

export const num = (n: number) => n.toLocaleString(LOCALE[lang]);

const en = {
  explore: "Explore", back: "Back to the story", scroll: "Scroll to go under",
  failed: "The data didn’t load. Check your connection and reload the page.",
  no3d: "This browser can’t draw 3D. Turn on hardware acceleration, or try another browser.",
  play: "Play the years", pause: "Pause", allYears: "All years", all: "All years", last30: "Last 30 days",
  block: "Whole block", above: "Above", java: "Java", aceh: "Aceh", banda: "Banda Sea", below: "Below",
  everywhere: "Near a city",
  soFar: (n: string) => `${n} quakes so far`,
  shown: (n: number): string => (n === 1 ? "earthquake shown" : "earthquakes shown"),
  near: (n: number, km: number, city: string) => `${n === 1 ? "earthquake" : "earthquakes"} within ${km} km of ${city}`,
  recent: "in the last 30 days.",
  recentNear: (km: number, city: string) => `in the last 30 days within ${km} km of ${city}.`,
  checking: "Checking USGS for new ones.",
  live: (t: string) => `Live from USGS, checked at ${t}.`,
  saved: (d: string) => `The live feed can’t be reached, so this is the copy saved on ${d}.`,
  strongest: (m: string) => `See the strongest, magnitude ${m}`,
  magnitude: (m: string) => `Magnitude ${m}`,
  energy: (t: string) => `About ${t} times a magnitude 5`,
  at: (c: string) => `At ${c}`,
  from: (km: number, dir: string, c: string) => `${km} km ${dir} of ${c}`,
  compass: ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"],
};
const id: typeof en = {
  explore: "Jelajahi", back: "Kembali ke cerita", scroll: "Gulir untuk turun ke bawah",
  failed: "Data gagal dimuat. Periksa koneksi, lalu muat ulang halaman.",
  no3d: "Browser ini tidak bisa menampilkan 3D. Aktifkan akselerasi perangkat keras, atau coba browser lain.",
  play: "Putar tahun", pause: "Jeda", allYears: "Semua tahun", all: "Semua", last30: "30 hari terakhir",
  block: "Seluruh blok", above: "Dari atas", java: "Jawa", aceh: "Aceh", banda: "Laut Banda", below: "Dari bawah",
  everywhere: "Dekat kota",
  soFar: (n) => `${n} gempa sejauh ini`,
  shown: () => "gempa ditampilkan",
  near: (_n, km, city) => `gempa dalam radius ${km} km dari ${city}`,
  recent: "gempa dalam 30 hari terakhir.",
  recentNear: (km, city) => `gempa dalam 30 hari terakhir, radius ${km} km dari ${city}.`,
  checking: "Memeriksa gempa baru di USGS.",
  live: (t) => `Langsung dari USGS, diperiksa pukul ${t}.`,
  saved: (d) => `Data langsung tidak bisa dijangkau, jadi ini salinan per ${d}.`,
  strongest: (m) => `Lihat yang terkuat, magnitudo ${m}`,
  magnitude: (m) => `Magnitudo ${m}`,
  energy: (t) => `Sekitar ${t} kali gempa magnitudo 5`,
  at: (c) => `Di ${c}`,
  from: (km, dir, c) => `${km} km di ${dir} ${c}`,
  compass: ["utara", "timur laut", "timur", "tenggara", "selatan", "barat daya", "barat", "barat laut"],
};
const WORDS = { en, id };
export const t = () => WORDS[lang];

/** Indonesian for each element marked data-t in index.html. Our own fixed text, so it is safe as HTML. */
export const PAGE_ID: Record<string, string> = {
  lead: `Tanah di bawah Indonesia punya bentuk yang tidak terlihat dari permukaan. <span data-fact="count"></span> gempa menggambarnya.`,
  "above-h": "Dari atas, tampak acak",
  "above-p": "Setiap manik adalah gempa bermagnitudo 4,5 atau lebih yang tercatat sejak 1973. Manik yang lebih besar berarti gempa yang lebih kuat, dan warnanya menunjukkan kedalaman sumbernya.",
  surface: "Permukaan",
  "side-h": "Dari samping, itu lempeng",
  "side-p1": "Ini irisan yang menembus Jawa, dilihat dari timur. Di kiri, lempeng Australia menekuk turun di palung lalu menyusup ke bawah pulau, sekitar 5 sampai 7 cm per tahun.",
  "side-p2": "Lempengnya sendiri tidak terlihat di sini. Gempa di dalamnya yang menunjukkan bentuknya.",
  "quiet-h": "Lalu menjadi sunyi",
  "quiet-p1": `Di antara dua garis, pada kedalaman 300 sampai 480 km, irisan ini hanya berisi <b data-fact="javaGap"></b> gempa. Ada <span data-fact="javaAbove"></span> di atasnya dan <span data-fact="javaBelow"></span> di bawahnya.`,
  "quiet-p2": "USGS menafsirkan celah di sekitar kedalaman ini sebagai peralihan lempeng dari tertarik menjadi tertekan.",
  "aceh-h": "Aceh, 26 Desember 2004",
  "aceh-p1": `Terus gulir untuk melewati 180 hari. Dalam 90 hari sebelum gempa magnitudo 9,1, wilayah ini mencatat <span data-fact="acehBefore"></span> gempa. Dalam 90 hari sesudahnya, tercatat <b data-fact="acehAfter"></b>.`,
  "aceh-p2": "Tsunami yang menyusul menewaskan lebih dari 220.000 orang di sekitar Samudra Hindia.",
  "banda-h": "Di bawah Laut Banda, ia terlipat",
  "banda-p": "Di dekat Maluku, gempa melengkung seperti cekungan sendok. Salah satu penjelasannya adalah satu lempeng yang tertekuk 180 derajat saat palungnya bergeser mundur.",
  "below-h": "Sekarang lihat sendiri",
  "below-p": "Putar bloknya, jalankan tahunnya, dan ketuk manik mana pun untuk melihat gempa apa itu.",
  open2: "Jelajahi peta",
  "strong-h": "Yang terkuat sejak 1973",
  "about-h": "Tentang datanya",
  "about-1": `Data gempa berasal dari <a href="https://earthquake.usgs.gov/fdsnws/event/1/">katalog USGS</a>, diperbarui <span data-fact="updated"></span>. Gempa terbaru dimuat langsung dari USGS saat kamu menjelajah. Relief berasal dari <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a>.`,
  "about-2": "Kedalaman digambar sesuai skala sebenarnya. Gunung dan palung dibuat sepuluh kali lebih tinggi supaya terlihat.",
  "about-3": `<span data-fact="fixedDepth"></span> gempa tercatat tepat pada kedalaman 10 atau 33 km. Itu nilai standar yang dipakai saat kedalaman aslinya tidak pasti, dan membentuk lapisan tipis datar di dekat permukaan. Gempa kecil juga dicatat kurang lengkap pada tahun-tahun awal.`,
  "about-4": `Bacaan lanjutan: <a href="https://www.usgs.gov/publications/seismicity-earth-1900-2012-java-and-vicinity">USGS tentang Jawa dan sekitarnya</a> dan <a href="https://doi.org/10.1038/ngeo917">Spakman dan Hall tentang busur Banda</a>.`,
  "about-5": `Ini bukan layanan peringatan. Untuk peringatan terkini di Indonesia, gunakan <a href="https://www.bmkg.go.id/">BMKG</a>.`,
  close: "Tutup", depth: "Kedalaman", date: "Tanggal", power: "Energi",
};
