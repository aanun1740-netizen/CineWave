import { useState } from "react";
import { client } from "../services/backend";

const copy = {
  hy: {
    title:"Rutube → KinoLab ավտոմատ ներմուծում",
    help:"Տեղադրիր Rutube-ի ֆիլմի կամ սերիալի հղումը։ Կստուգենք տեսանյութը և կփնտրենք համապատասխան վերնագրերը TMDB-ում։",
    placeholder:"https://rutube.ru/video/…",
    scan:"Ստուգել և գտնել տվյալները", loading:"Ստուգվում է…",
    matches:"Համընկնող ֆիլմեր և սերիալներ", choose:"Ընտրել",
    channel:"Ալիք", noMatches:"TMDB-ում համապատասխան արդյունք չգտնվեց։ Կարող ես տվյալները լրացնել ձեռքով։",
    draft:"Ընտրելուց հետո տվյալները կտեղադրվեն ձևում։ Պահպանելիս գրառումը կմնա սևագիր՝ չհրապարակված և դիտման իրավունքը չհաստատված։",
    error:"Ներմուծման սխալ"
  },
  ru: {
    title:"Автоимпорт Rutube → KinoLab",
    help:"Вставьте ссылку на фильм или сериал Rutube. Проверим видео и найдём совпадения в TMDB.",
    placeholder:"https://rutube.ru/video/…",
    scan:"Проверить и найти данные", loading:"Проверка…",
    matches:"Найденные фильмы и сериалы", choose:"Выбрать",
    channel:"Канал", noMatches:"Совпадений в TMDB не найдено. Данные можно заполнить вручную.",
    draft:"После выбора данные появятся в форме. Сохранение создаст черновик без публикации и подтверждения прав на показ.",
    error:"Ошибка импорта"
  },
  en: {
    title:"Rutube → KinoLab automatic import",
    help:"Paste a Rutube movie or series URL. We will check the video and search TMDB for matching titles.",
    placeholder:"https://rutube.ru/video/…",
    scan:"Check and find metadata", loading:"Checking…",
    matches:"Matching movies and series", choose:"Select",
    channel:"Channel", noMatches:"No TMDB matches found. You can complete the fields manually.",
    draft:"Selecting a match fills the form. Saving creates an unpublished draft with viewing rights unconfirmed.",
    error:"Import error"
  }
};
export default function RutubeImporter({language,onApply}) {
  const t=copy[language]||copy.en;
  const [url,setUrl]=useState("");
  const [loading,setLoading]=useState(false);
  const [notice,setNotice]=useState("");
  const [rutube,setRutube]=useState(null);
  const [matches,setMatches]=useState([]);
  async function scan(event) {
    event.preventDefault();
    if(loading)return;
    setLoading(true);setNotice("");setRutube(null);setMatches([]);
    try {
      const {data,error}=await client.functions.invoke("rutube-import",{body:{url:url.trim()}});
      if(error)throw error;
      if(data?.error)throw new Error(data.error);
      setRutube(data.rutube||null);setMatches(Array.isArray(data.matches)?data.matches:[]);
    } catch(error) {setNotice(t.error+": "+(error?.message||String(error)));}
    finally {setLoading(false);}
  }
  async function select(match) {
    if(loading)return;
    setLoading(true);setNotice("");
    try {
      const {data,error}=await client.functions.invoke("rutube-import",{body:{action:"details",id:match.id,media_type:match.media_type}});
      if(error)throw error;
      if(data?.error)throw new Error(data.error);
      if(!data?.details)throw new Error("TMDB details unavailable");
      onApply({...data.details,external_watch_url:rutube?.embed_url||"",rutube_id:rutube?.id||"",rutube_title:rutube?.title||""});
      setNotice(t.draft);
    } catch(error) {setNotice(t.error+": "+(error?.message||String(error)));}
    finally {setLoading(false);}
  }
  return <section className="panel" style={{borderColor:"#d4f45855"}}>
    <h2>{t.title}</h2><p className="hint">{t.help}</p>
    <form onSubmit={scan} className="form-grid" style={{alignItems:"end"}}>
      <label style={{gridColumn:"1 / -1"}}>Rutube URL
        <input type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder={t.placeholder} required maxLength={2048}/>
      </label>
      <div><button className="primary" type="submit" disabled={loading}>{loading?t.loading:t.scan}</button></div>
    </form>
    {notice&&<p role="status" className="hint">{notice}</p>}
    {rutube&&<div className="panel" style={{display:"flex",gap:16,alignItems:"flex-start",margin:"16px 0"}}>
      {rutube.thumbnail_url&&<img src={rutube.thumbnail_url} alt="" loading="lazy" style={{width:110,maxHeight:150,objectFit:"cover",borderRadius:8}}/>}
      <div><strong>{rutube.title}</strong><p className="hint">{t.channel}: {rutube.channel||"—"}</p>
      <p className="hint">{rutube.description?.slice(0,260)}</p>
      <a href={rutube.embed_url} target="_blank" rel="noopener noreferrer">Rutube player ↗</a></div>
    </div>}
    {matches.length>0&&<><h3>{t.matches}</h3><div className="table-wrap"><table style={{minWidth:460}}><thead><tr><th>{t.choose}</th><th>Title</th><th>Type</th><th>Year</th></tr></thead><tbody>
      {matches.map(item=><tr key={item.media_type+":"+item.id}>
        <td><button type="button" className="secondary" disabled={loading} onClick={()=>select(item)}>{t.choose}</button></td>
        <td>{item.title}{item.original_title&&item.original_title!==item.title?<small style={{display:"block"}}>{item.original_title}</small>:null}</td>
        <td>{item.media_type==="tv"?"TV":"Movie"}</td><td>{String(item.release_date||"").slice(0,4)||"—"}</td>
      </tr>)}
    </tbody></table></div></>}
    {rutube&&matches.length===0&&<p className="hint">{t.noMatches}</p>}
  </section>;
}
