import { useMemo, useState } from "react";
import { client } from "../services/backend";

const copy = {
  hy: {
    heading:"Ավտոմատ ներմուծում · db.json",
    help:"Ընտրիր արխիվի ֆիլմը։ KinoLab-ը կփնտրի TMDB-ում տվյալները և Rutube-ում դիտման հղումը։ Դու կհաստատես ճիշտ համընկնումը, մնացածը կլրացվի ավտոմատ։",
    file:"Ընտրել db.json", load:"Բացել արխիվը", search:"Փնտրել TMDB + Rutube", searching:"Որոնվում է…",
    titles:"Արխիվի վերնագրեր", tmdb:"TMDB-ի համընկնումները", rutube:"Rutube-ի տեսանյութերը",
    pick:"Ընտրել", selected:"Ընտրված", save:"Ավելացնել մաքուր փլեյերով՝ որպես սևագիր",
    saving:"Պահպանվում է…", done:"Պահպանվեց որպես չհրապարակված սևագիր։",
    noTmdb:"TMDB-ում արդյունք չկա։", noRutube:"Rutube-ում համապատասխան տեսանյութ չգտնվեց։",
    chooseBoth:"Պահպանելու համար ընտրիր TMDB ֆիլմը և Rutube տեսանյութը։",
    choose:"Ընտրիր արխիվի վերնագիրը՝ սկսելու համար։", error:"Սխալ",
    movie:"Ֆիլմ", tv:"Սերիալ", year:"Տարի", channel:"Ալիք",
    count:"Վերնագրերի քանակը", rights:"Բոլոր գրառումները պահվում են չհրապարակված։ Հրապարակելուց առաջ ստուգիր դիտման և տարածման իրավունքները։",
    seriesNote:"Սերիալի Rutube հղումը ներմուծվում է որպես 1-ին սեզոնի 1-ին սերիա։ Մնացած սերիաների հղումները պետք է առանձին ստուգվեն և ավելացվեն. մեկ հղումից ամբողջ սեզոնը ենթադրել հնարավոր չէ։",
    missing:"Rutube-ի հղումը հասանելի չէ։ Չենք ստեղծի կոտրված գրառում։",
    duplicate:"Այս Rutube հղումն արդեն կա կատալոգում։",
    ready:"Տվյալները պատրաստ են։",
  },
  ru: {
    heading:"Автоимпорт · db.json",
    help:"Выберите фильм из архива. KinoLab найдёт данные в TMDB и ссылку просмотра в Rutube. Подтвердите совпадения — остальные поля заполнятся автоматически.",
    file:"Выбрать db.json", load:"Открыть архив", search:"Искать в TMDB + Rutube", searching:"Поиск…",
    titles:"Названия архива", tmdb:"Совпадения TMDB", rutube:"Видео Rutube",
    pick:"Выбрать", selected:"Выбрано", save:"Добавить с чистым плеером как черновик",
    saving:"Сохранение…", done:"Сохранено как неопубликованный черновик.",
    noTmdb:"В TMDB ничего не найдено.", noRutube:"Подходящее видео Rutube не найдено.",
    chooseBoth:"Для сохранения выберите фильм TMDB и видео Rutube.",
    choose:"Выберите название архива для начала.", error:"Ошибка",
    movie:"Фильм", tv:"Сериал", year:"Год", channel:"Канал",
    count:"Количество названий", rights:"Все записи сохраняются неопубликованными. Перед публикацией проверьте права на просмотр и распространение.",
    seriesNote:"Ссылка Rutube для сериала импортируется как сезон 1, серия 1. Остальные серии нужно отдельно проверить и добавить: по одной ссылке нельзя достоверно определить весь сезон.",
    missing:"Ссылка Rutube недоступна. Не будем создавать нерабочую запись.",
    duplicate:"Эта ссылка Rutube уже есть в каталоге.",
    ready:"Данные готовы.",
  },
  en: {
    heading:"Automatic import · db.json",
    help:"Choose a title from your archive. KinoLab searches TMDB for metadata and Rutube for a watch link. Confirm the correct matches; the remaining fields are filled automatically.",
    file:"Choose db.json", load:"Load archive", search:"Search TMDB + Rutube", searching:"Searching…",
    titles:"Archive titles", tmdb:"TMDB matches", rutube:"Rutube videos",
    pick:"Select", selected:"Selected", save:"Add with clean player as draft",
    saving:"Saving…", done:"Saved as an unpublished draft.",
    noTmdb:"No TMDB matches found.", noRutube:"No matching Rutube video found.",
    chooseBoth:"Select a TMDB title and a Rutube video before saving.",
    choose:"Choose an archive title to begin.", error:"Error",
    movie:"Movie", tv:"TV series", year:"Year", channel:"Channel",
    count:"Number of titles", rights:"All records are saved unpublished. Verify viewing and distribution rights before publication.",
    seriesNote:"A Rutube link for a series is imported as season 1, episode 1. Other episodes must be verified and added separately; one link cannot reliably identify an entire season.",
    missing:"Rutube link is unavailable. We will not create a broken entry.",
    duplicate:"This Rutube link already exists in the catalog.",
    ready:"Metadata is ready.",
  },
};

export default function ArchiveImporter({ language }) {
  const t=copy[language]||copy.en;
  const [films,setFilms]=useState([]);
  const [fileName,setFileName]=useState("");
  const [selected,setSelected]=useState(null);
  const [tmdbMatches,setTmdbMatches]=useState([]);
  const [rutubeMatches,setRutubeMatches]=useState([]);
  const [tmdb,setTmdb]=useState(null);
  const [rutube,setRutube]=useState(null);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [searchInfo,setSearchInfo]=useState("");
  const [progress,setProgress]=useState({done:0,total:0});
  const selectedFilm=useMemo(()=>films.find(f=>f.id===selected),[films,selected]);

  async function loadArchive(event) {
    const input=event.currentTarget;
    const file=input.files?.[0];
    if(!file)return;
    setStatus("");setSearchInfo("");
    try {
      if(file.size>30_000_000)throw Error("Maximum file size: 30 MB");
      const json=JSON.parse(await file.text());
      if(!Array.isArray(json?.films))throw Error("Expected { films: [{id,title}, ...] }");
      const seen=new Set();
      const rows=json.films.map((r,index)=>{
        const id=Number(r?.id),title=String(r?.title||"").trim();
        if(!Number.isSafeInteger(id)||id<=0||!title||title.length>300)throw Error("Invalid ID or title at row "+(index+1));
        return {id,title};
      }).filter(row=>{if(seen.has(row.id))return false;seen.add(row.id);return true;});
      if(!rows.length)throw Error("Archive is empty");
      setFilms(rows);setFileName(file.name);setSelected(null);setTmdb(null);setRutube(null);
      setTmdbMatches([]);setRutubeMatches([]);setProgress({done:0,total:rows.length});
      setStatus(rows.length+" titles loaded");
    }catch(error){setStatus(t.error+": "+(error?.message||String(error)));}
    input.value="";
  }

  async function searchTitle(row) {
    if(busy)return;
    setSelected(row.id);setTmdb(null);setRutube(null);setTmdbMatches([]);setRutubeMatches([]);
    setSearchInfo(t.searching);setStatus("");setBusy(true);
    try {
      const {data,error}=await client.functions.invoke("rutube-import",{body:{action:"archive_search",title:row.title}});
      if(error)throw error;
      if(data?.error)throw Error(data.error);
      setTmdbMatches(Array.isArray(data?.tmdbMatches)?data.tmdbMatches:[]);
      setRutubeMatches(Array.isArray(data?.rutubeMatches)?data.rutubeMatches:[]);
      setSearchInfo((data?.rutubeError?data.rutubeError+" · ":"")+
        ((data?.tmdbMatches?.length||0)+" TMDB · "+(data?.rutubeMatches?.length||0)+" Rutube"));
    }catch(error){setSearchInfo(t.error+": "+(error?.message||String(error)));}
    finally{setBusy(false);}
  }

  async function chooseRutube(item) {
    if(busy)return;
    setBusy(true);setStatus("");
    try {
      const {data,error}=await client.functions.invoke("rutube-import",{body:{action:"rutube_details",id:item.id}});
      if(error)throw error;
      if(data?.error||!data?.rutube?.embed_url)throw Error(data?.error||t.missing);
      setRutube(data.rutube);
    }catch(error){setStatus(t.error+": "+(error?.message||String(error)));}
    finally{setBusy(false);}
  }

  async function saveDraft() {
    if(busy||!tmdb||!rutube){setStatus(t.chooseBoth);return;}
    setBusy(true);setStatus(t.saving);
    try {
      const url=rutube.embed_url;
      if(!/^https:\/\/rutube\.ru\/play\/embed\/[a-f0-9]{32}$/.test(url))throw Error(t.missing);
      const {data:existing,error:lookupError}=await client.from("kinolab_external_catalog")
        .select("id,title_en").eq("external_watch_url",url).maybeSingle();
      if(lookupError)throw lookupError;
      if(existing)throw Error(t.duplicate);
      const date=String(tmdb.release_date||"").slice(0,10);
      const year=date.slice(0,4);
      if(!/^\d{4}$/.test(year))throw Error("TMDB release year is missing");
      const type=tmdb.media_type==="tv"?"tv":"movie";
      const episodeLinks=type==="tv"?[{season:1,episode:1,url}]:[];
      const payload={
        title_en:String(tmdb.title_en||"").trim(),
        title_ru:String(tmdb.title_ru||"").trim()||null,
        title_hy:String(tmdb.title_hy||"").trim()||null,
        overview_en:String(tmdb.overview_en||"").trim()||null,
        overview_ru:String(tmdb.overview_ru||"").trim()||null,
        overview_hy:String(tmdb.overview_hy||"").trim()||null,
        release_date:/^\d{4}-\d{2}-\d{2}$/.test(date)?date:year+"-01-01",
        genre_names:Array.isArray(tmdb.genres)?tmdb.genres.filter(x=>typeof x==="string").slice(0,30):[],
        poster_path:tmdb.poster_path||null,
        trailer_url:tmdb.trailer_url||null,
        external_watch_url:url,
        media_type:type,
        episode_links:episodeLinks,
        playback_mode:"clean",
        is_published:false,
        terms_confirmed:false
      };
      if(!payload.title_en)throw Error("TMDB English title is missing");
      const {data,error}=await client.from("kinolab_external_catalog").insert(payload).select("id").single();
      if(error)throw error;
      setStatus(t.done+" ID "+data.id);
      setProgress(p=>({...p,done:p.done+1}));
      setFilms(rows=>rows.filter(row=>row.id!==selected));
      setSelected(null);setTmdb(null);setRutube(null);setTmdbMatches([]);setRutubeMatches([]);
    }catch(error){setStatus(t.error+": "+(error?.message||String(error)));}
    finally{setBusy(false);}
  }

  return <section className="panel">
    <h2>{t.heading}</h2>
    <p className="hint">{t.help}</p>
    <div className="form-grid">
      <label>{t.file}<input type="file" accept=".json,application/json" onChange={loadArchive}/></label>
      {fileName&&<p className="hint">{fileName} · {t.count}: {films.length}</p>}
    </div>
    {films.length>0&&<div style={{marginTop:18}}>
      <div className="panel-head"><h3>{t.titles} ({films.length})</h3>
        <span className="hint">{progress.done} / {progress.total}</span></div>
      <div className="table-wrap"><table style={{minWidth:520}}>
        <thead><tr><th>ID</th><th>{t.titles}</th><th>{t.pick}</th></tr></thead>
        <tbody>{films.map(row=><tr key={row.id} style={{background:selected===row.id?"#d4f45812":undefined}}>
          <td>{row.id}</td><td>{row.title}</td>
          <td><button type="button" className="secondary" disabled={busy} onClick={()=>searchTitle(row)}>{selected===row.id?t.selected:t.search}</button></td>
        </tr>)}</tbody>
      </table></div>
    </div>}
    {selectedFilm&&<section className="panel" style={{marginTop:18}}>
      <h3>{selectedFilm.title}</h3>
      {searchInfo&&<p className="hint" role="status">{searchInfo}</p>}
      <div className="form-grid">
        <div><h4>{t.tmdb}</h4>
          {tmdbMatches.length===0?<p className="hint">{t.noTmdb}</p>:tmdbMatches.map(item=><button key={item.media_type+":"+item.id} type="button" className={tmdb?.id===item.id&&tmdb?.media_type===item.media_type?"primary":"secondary"} style={{display:"block",width:"100%",textAlign:"left",marginBottom:8}} disabled={busy} onClick={async()=>{
            setBusy(true);setStatus("");
            try{
              const {data,error}=await client.functions.invoke("rutube-import",{body:{action:"details",id:item.id,media_type:item.media_type}});
              if(error)throw error;if(data?.error||!data?.details)throw Error(data?.error||"TMDB details unavailable");
              setTmdb(data.details);
            }catch(error){setStatus(t.error+": "+(error?.message||String(error)));}
            finally{setBusy(false);}
          }}>
            <strong>{item.title}</strong><small style={{display:"block"}}>{item.media_type==="tv"?t.tv:t.movie} · {String(item.release_date||"").slice(0,4)||"—"} · TMDB #{item.id}</small>
          </button>)}
        </div>
        <div><h4>{t.rutube}</h4>
          {rutubeMatches.length===0?<p className="hint">{t.noRutube}</p>:rutubeMatches.map(item=><button key={item.id} type="button" className={rutube?.id===item.id?"primary":"secondary"} style={{display:"block",width:"100%",textAlign:"left",marginBottom:8}} disabled={busy} onClick={()=>chooseRutube(item)}>
            <strong>{item.title}</strong><small style={{display:"block"}}>{t.channel}: {item.channel||"—"}</small>
          </button>)}
        </div>
      </div>
      {tmdb&&<div className="panel" style={{marginTop:12}}>
        <strong>{t.selected}: {tmdb.title_en} ({tmdb.media_type==="tv"?t.tv:t.movie})</strong>
        <p className="hint">{tmdb.title_ru} · {tmdb.title_hy} · {String(tmdb.release_date||"").slice(0,4)}</p>
        {tmdb.poster_path&&<img src={tmdb.poster_path} alt="" loading="lazy" style={{width:90,borderRadius:8}}/>}
        {tmdb.media_type==="tv"&&<p className="hint">{t.seriesNote}</p>}
      </div>}
      {rutube&&<div className="panel" style={{marginTop:12}}>
        <strong>{t.selected}: {rutube.title}</strong><p className="hint">{rutube.channel||""}</p>
        <a href={rutube.embed_url} target="_blank" rel="noopener noreferrer">Rutube ↗</a>
      </div>}
      <button type="button" className="primary" style={{marginTop:12}} disabled={busy||!tmdb||!rutube} onClick={saveDraft}>{busy?t.saving:t.save}</button>
      <p className="hint">{t.rights}</p>
    </section>}
    {status&&<p role="status" className="hint">{status}</p>}
  </section>;
}
