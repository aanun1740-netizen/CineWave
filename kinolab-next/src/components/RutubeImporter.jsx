import { useState } from "react";
import { client } from "../services/backend";

const copy = {
  hy: {
    title: "Rutube-ից ներմուծում",
    help: "Որոնիր ֆիլմի անունով, տեղադրիր տեսանյութի հղումը կամ ամբողջ ալիքի հղումը։ Ընտրած տեսանյութերը կավելացվեն որպես չհրապարակված սևագիր՝ մաքուր փլեյերով։",
    search: "Ֆիլմի անունով որոնում", link: "Տեսանյութի հղում", channel: "Ալիքի հղում",
    query: "Գրիր ֆիլմի անունը…", url: "Rutube տեսանյութի հղումը կամ iframe կոդը", channelUrl: "Rutube ալիքի հղումը",
    find: "Որոնել", load: "Բեռնել տեսանյութերը", loading: "Սպասիր…", import: "Ներմուծել որպես սևագիր",
    imported: "Ավելացվեց սևագիր։ Ստուգիր տվյալները և իրավունքները, հետո խմբագրիր/հրապարակիր։",
    empty: "Արդյունք չի գտնվել։", channelName: "Ալիք", error: "Չհաջողվեց կատարել գործողությունը",
    draft: "Սևագիր", count: "Տեսանյութեր", disclaimer: "Միայն հանրային տեսանյութերի տվյալներն ու embed հղումներն են ներմուծվում։ Տեսանյութը չի պատճենվում։ Հրապարակումից առաջ ստուգիր տարածման իրավունքները։",
    duplicate: "Այս Rutube հղումն արդեն կա կատալոգում։", source: "Բացել Rutube-ում"
  },
  ru: {
    title: "Импорт из Rutube",
    help: "Ищите по названию фильма, вставьте ссылку на видео или ссылку на весь канал. Выбранные видео добавляются как неопубликованные черновики с чистым плеером.",
    search: "Поиск по названию", link: "Ссылка на видео", channel: "Ссылка на канал",
    query: "Введите название фильма…", url: "Ссылка на видео Rutube или iframe-код", channelUrl: "Ссылка на канал Rutube",
    find: "Найти", load: "Загрузить видео", loading: "Загрузка…", import: "Импортировать как черновик",
    imported: "Черновик добавлен. Проверьте данные и права, затем отредактируйте/опубликуйте.",
    empty: "Ничего не найдено.", channelName: "Канал", error: "Не удалось выполнить действие",
    draft: "Черновик", count: "Видео", disclaimer: "Импортируются только данные и embed-ссылки публичных видео. Само видео не копируется. Перед публикацией проверьте права на распространение.",
    duplicate: "Эта ссылка Rutube уже есть в каталоге.", source: "Открыть Rutube"
  },
  en: {
    title: "Import from Rutube",
    help: "Search by movie title, paste a video URL, or provide a whole channel URL. Selected videos are added as unpublished clean-player drafts.",
    search: "Search by title", link: "Video URL", channel: "Channel URL",
    query: "Enter a movie title…", url: "Rutube video URL or iframe code", channelUrl: "Rutube channel URL",
    find: "Search", load: "Load videos", loading: "Loading…", import: "Import as draft",
    imported: "Draft added. Check metadata and rights, then edit/publish it.",
    empty: "No results found.", channelName: "Channel", error: "Could not complete the action",
    draft: "Draft", count: "Videos", disclaimer: "Only public video metadata and embed links are imported. The video itself is not copied. Verify distribution rights before publishing.",
    duplicate: "This Rutube link is already in the catalog.", source: "Open Rutube"
  }
};


function normalizeRutubeInput(raw) {
  const input = String(raw || "").trim();
  if (!input || input.length > 12000) return null;
  let candidate = input;
  if (/<iframe\\b/i.test(input)) {
    const match = input.match(/<iframe\\b[\\s\\S]*?\\bsrc\\s*=\\s*(["'])(https?:\\/\\/[^"'\\s]+)\\1[\\s\\S]*?>/i);
    if (!match) return null;
    candidate = match[2];
  }
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || !["rutube.ru", "www.rutube.ru"].includes(url.hostname)) return null;
    const match = url.pathname.match(/^\\/(?:video|play\\/embed)\\/([a-f0-9]{32})\\/?$/i);
    if (!match) return null;
    return "https://rutube.ru/play/embed/" + match[1].toLowerCase();
  } catch {
    return null;
  }
}
\nexport default function RutubeImporter({ language = "en", onImported }) {
  const t = copy[language] || copy.en;
  const [mode, setMode] = useState("search");
  const [value, setValue] = useState("");
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState(null);

  async function request(body) {
    const { data, error } = await client.functions.invoke("rutube-import", { body });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    return data;
  }
  async function runSearch(event) {
    event.preventDefault();
    if (busy || !value.trim()) return;
    setBusy(true); setStatus(""); setItems([]); setSelected(null);
    try {
      let data;
      if (mode === "search") {
        data = await request({ action: "archive_search", title: value.trim() });
        setItems((data.rutubeMatches || []).map(v => ({ ...v, source: "Rutube" })));
        if (data.rutubeError) setStatus(data.rutubeError);
      } else if (mode === "channel") {
        data = await request({ action: "rutube_channel", url: value.trim() });
        setItems((data.videos || []).map(v => ({ ...v, source: "Rutube" })));
      } else {
        const normalizedUrl = normalizeRutubeInput(value);\n        if (!normalizedUrl) throw new Error("Paste a Rutube video URL, embed URL, or complete iframe code.");\n        data = await request({ url: normalizedUrl });
        setItems(data.rutube ? [{ ...data.rutube, source: "Rutube" }] : []);
      }
      if (!((mode === "search" ? data.rutubeMatches : mode === "channel" ? data.videos : data.rutube) || []).length) setStatus(t.empty);
    } catch (error) { setStatus(error?.message || t.error); }
    finally { setBusy(false); }
  }
  async function importItem(item) {
    if (busy || !item?.embed_url || !item?.title) return;
    setBusy(true); setStatus("");
    try {
      const embed = "https://rutube.ru/play/embed/" + item.id;
      const { data: existing, error: lookupError } = await client.from("kinolab_external_catalog")
        .select("id").eq("external_watch_url", embed).maybeSingle();
      if (lookupError) throw lookupError;
      if (existing) throw new Error(t.duplicate);
      const { error } = await client.from("kinolab_external_catalog").insert({
        title_en: String(item.title).slice(0, 250),
        overview_en: String(item.description || "").slice(0, 5000) || null,
        poster_path: typeof item.thumbnail_url === "string" && item.thumbnail_url.startsWith("https://") ? item.thumbnail_url : null,
        release_date: null,
        genre_names: [],
        external_watch_url: embed,
        is_published: false,
        terms_confirmed: false,
        media_type: "movie",
        episode_links: [],
        playback_mode: "clean"
      });
      if (error) throw error;
      setStatus(t.imported);
      setSelected(null);
      onImported?.();
    } catch (error) { setStatus(error?.message || t.error); }
    finally { setBusy(false); }
  }

  return <section className="panel" style={{ marginBottom: 20 }}>
    <h2>{t.title}</h2>
    <p className="hint">{t.help}</p>
    <div className="form-actions" style={{ marginBottom: 12 }}>
      {["search", "link", "channel"].map(key => <button key={key} type="button" className={mode === key ? "primary" : "secondary"} onClick={() => { setMode(key); setItems([]); setStatus(""); setValue(""); }}>{t[key]}</button>)}
    </div>
    <form onSubmit={runSearch} className="form-grid">
      <label style={{ gridColumn: "1 / -1" }}>{mode === "search" ? t.query : mode === "link" ? t.url : t.channelUrl}
        <input value={value} onChange={e => setValue(e.target.value)} required maxLength={2048} placeholder={mode === "search" ? t.query : mode === "link" ? "Rutube URL կամ ամբողջական iframe կոդ" : "https://rutube.ru/channel/…/videos/"} />
      </label>
      <button className="primary" type="submit" disabled={busy}>{busy ? t.loading : mode === "channel" ? t.load : t.find}</button>
    </form>
    {status && <p className="hint" role="status" aria-live="polite">{status}</p>}
    {items.length > 0 && <div className="form-grid" style={{ marginTop: 18 }}>
      {items.map(item => <article key={item.id} className="panel" style={{ padding: 12 }}>
        {item.thumbnail_url && <img src={item.thumbnail_url} alt="" loading="lazy" style={{ width: "100%", maxHeight: 180, objectFit: "cover", borderRadius: 8 }} />}
        <strong>{item.title}</strong>
        {item.channel && <p className="hint">{t.channelName}: {item.channel}</p>}
        <div className="form-actions">
          <button type="button" className="primary" disabled={busy} onClick={() => importItem(item)}>{busy ? t.loading : t.import}</button>
          <a href={item.url || "https://rutube.ru/video/" + item.id + "/"} target="_blank" rel="noopener noreferrer">{t.source}</a>
        </div>
      </article>)}
    </div>}
    <p className="hint" style={{ marginTop: 12 }}>{t.disclaimer}</p>
  </section>;
}
