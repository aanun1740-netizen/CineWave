import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}
function rutubeId(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 2048) return null;
  try {
    const url = new URL(input.trim());
    if (url.protocol !== "https:" || !["rutube.ru", "www.rutube.ru"].includes(url.hostname) || url.username || url.password || url.port) return null;
    const match = url.pathname.match(/^\/(?:video\/|play\/embed\/)([a-f0-9]{32})\/?$/i);
    return match?.[1]?.toLowerCase() ?? null;
  } catch { return null; }
}
async function tmdb(path: string, token: string, params: Record<string,string> = {}) {
  const url = new URL("https://api.themoviedb.org/3" + path);
  for (const [key,value] of Object.entries(params)) url.searchParams.set(key,value);
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("TMDB request failed (" + response.status + ")");
  return await response.json();
}
async function requireAdmin(req: Request) {
  const authHeader = req.headers.get("authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  if (!jwt || jwt === authHeader) throw Object.assign(new Error("Authentication required"), { status: 401 });
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !key) throw Object.assign(new Error("Importer is not configured"), { status: 503 });
  const supabase = createClient(url,key,{global:{headers:{Authorization:"Bearer "+jwt}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await supabase.auth.getUser(jwt);
  if(userError||!userData.user) throw Object.assign(new Error("Invalid session"),{status:401});
  const {data,error:adminError}=await supabase.rpc("cinewave_is_admin");
  if(adminError||data!==true) throw Object.assign(new Error("Administrator access required"),{status:403});
}
Deno.serve(async (req: Request) => {
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return reply(405,{error:"Method not allowed"});
  const origin=req.headers.get("origin");
  if(origin && origin!=="https://www.kinolabmovies.com" && origin!=="https://kinolabmovies.com") return reply(403,{error:"Origin not allowed"});
  try {
    await requireAdmin(req);
    const token=Deno.env.get("TMDB_READ_ACCESS_TOKEN");
    if(!token) return reply(503,{error:"TMDB token is not configured"});
    const body=await req.json();
    if(body?.action==="archive_search") {
      const title=typeof body.title==="string"?body.title.trim().slice(0,180):"";
      if(title.length<2) return reply(400,{error:"Enter a title with at least 2 characters"});
      const [moviesEn,showsEn,moviesRu,showsRu,moviesHy,showsHy,rutubeResponse]=await Promise.all([
        tmdb("/search/movie",token,{query:title,include_adult:"false",language:"en-US",page:"1"}),
        tmdb("/search/tv",token,{query:title,include_adult:"false",language:"en-US",page:"1"}),
        tmdb("/search/movie",token,{query:title,include_adult:"false",language:"ru-RU",page:"1"}).catch(()=>({results:[]})),
        tmdb("/search/tv",token,{query:title,include_adult:"false",language:"ru-RU",page:"1"}).catch(()=>({results:[]})),
        tmdb("/search/movie",token,{query:title,include_adult:"false",language:"hy-AM",page:"1"}).catch(()=>({results:[]})),
        tmdb("/search/tv",token,{query:title,include_adult:"false",language:"hy-AM",page:"1"}).catch(()=>({results:[]})),
        fetch("https://rutube.ru/api/search/video/?query="+encodeURIComponent(title)+"&page=1&limit=20&format=json",{
          headers:{Accept:"application/json","User-Agent":"Mozilla/5.0 KinoLab metadata importer"},
          signal:AbortSignal.timeout(12000)
        }).catch(()=>null)
      ]);
      const normalized=(items:Record<string,unknown>[],kind:"movie"|"tv")=>items.map(item=>({
        id:item.id,media_type:kind,title:item.title??item.name??"",
        original_title:item.original_title??item.original_name??"",
        overview:item.overview??"",release_date:item.release_date??item.first_air_date??"",
        poster_path:item.poster_path??null,vote_average:item.vote_average??0,
        popularity:item.popularity??0
      }));
      const uniqueTmdb=new Map<string,Record<string,unknown>>();
      for(const item of [
        ...normalized(moviesEn.results||[],"movie"),...normalized(showsEn.results||[],"tv"),
        ...normalized(moviesRu.results||[],"movie"),...normalized(showsRu.results||[],"tv"),
        ...normalized(moviesHy.results||[],"movie"),...normalized(showsHy.results||[],"tv")
      ]) uniqueTmdb.set(item.media_type+":"+item.id,item);
      const tmdbMatches=[...uniqueTmdb.values()]
        .sort((a,b)=>Number(b.popularity||0)-Number(a.popularity||0)).slice(0,12);
      let rutubeMatches:Record<string,unknown>[]=[];
      let rutubeError:string|null=null;
      if(rutubeResponse?.ok) {
        const data=await rutubeResponse.json().catch(()=>({}));
        const results=Array.isArray(data?.results)?data.results:[];
        const seen=new Set<string>();
        rutubeMatches=results.map((item:Record<string,unknown>)=>{
          const raw=String(item.video_url||item.url||"");
          const fromUrl=raw.match(/rutube\.ru\/(?:video|play\/embed)\/([a-f0-9]{32})/i)?.[1];
          const candidateId=[item.id,item.video_id,fromUrl].find(value=>typeof value==="string"&&/^[a-f0-9]{32}$/i.test(value));
          const id=String(candidateId||"").toLowerCase();
          const safeId=/^[a-f0-9]{32}$/.test(id)?id:null;
          if(!safeId||seen.has(safeId)) return null;
          seen.add(safeId);
          return {
            id:safeId,title:String(item.title||"").slice(0,240),
            description:String(item.description||"").slice(0,500),
            thumbnail_url:typeof item.thumbnail_url==="string"&&item.thumbnail_url.startsWith("https://")?item.thumbnail_url:null,
            channel:String(item.author?.name||item.author_name||"").slice(0,160),
            url:"https://rutube.ru/video/"+safeId+"/",
            embed_url:"https://rutube.ru/play/embed/"+safeId
          };
        }).filter(Boolean).slice(0,12);
      } else {
        rutubeError="Rutube search is temporarily unavailable. Try again or use the Rutube URL importer.";
      }
      return reply(200,{tmdbMatches,rutubeMatches,rutubeError});
    }
    if(body?.action==="rutube_details") {
      const id=String(body.id||"").toLowerCase();
      if(!/^[a-f0-9]{32}$/.test(id)) return reply(400,{error:"Invalid Rutube video ID"});
      const response=await fetch("https://rutube.ru/api/video/"+id+"/?format=json",{
        headers:{Accept:"application/json","User-Agent":"Mozilla/5.0 KinoLab metadata importer"},
        signal:AbortSignal.timeout(10000)
      });
      if(!response.ok) return reply(422,{error:"Rutube video is unavailable or private"});
      const video=await response.json();
      const title=typeof video?.title==="string"?video.title.trim().slice(0,240):"";
      if(!title) return reply(422,{error:"Rutube did not return a valid video title"});
      return reply(200,{rutube:{
        id,title,description:typeof video.description==="string"?video.description.slice(0,5000):"",
        embed_url:"https://rutube.ru/play/embed/"+id,
        thumbnail_url:typeof video.thumbnail_url==="string"&&video.thumbnail_url.startsWith("https://")?video.thumbnail_url:null,
        channel:typeof video.author?.name==="string"?video.author.name.slice(0,160):null
      }});
    }
    if(body?.action==="details") {
      const kind=body.media_type==="tv"?"tv":"movie";
      const id=Number(body.id);
      if(!Number.isSafeInteger(id)||id<=0) return reply(400,{error:"Invalid TMDB ID"});
      const en=await tmdb("/"+kind+"/"+id,token,{language:"en-US"});
      const [ru,hy,videos]=await Promise.all([
        tmdb("/"+kind+"/"+id,token,{language:"ru-RU"}).catch(()=>en),
        tmdb("/"+kind+"/"+id,token,{language:"hy-AM"}).catch(()=>en),
        tmdb("/"+kind+"/"+id+"/videos",token,{language:"en-US"}).catch(()=>({results:[]})),
      ]);
      const genres=Array.isArray(en.genres)?en.genres.map((g:Record<string,unknown>)=>g.name).filter((v:unknown)=>typeof v==="string"):[];
      const release=String(en.release_date||en.first_air_date||"");
      return reply(200,{details:{
        media_type:kind,title_en:en.title||en.name||"",
        title_ru:ru.title||ru.name||en.title||en.name||"",
        title_hy:hy.title||hy.name||en.title||en.name||"",
        overview_en:en.overview||"",overview_ru:ru.overview||"",overview_hy:hy.overview||"",
        release_date:release,genres,poster_path:en.poster_path? "https://image.tmdb.org/t/p/w500"+en.poster_path:"",
        backdrop_path:en.backdrop_path? "https://image.tmdb.org/t/p/w1280"+en.backdrop_path:"",
        trailer_url:(videos.results||[]).find((v:Record<string,unknown>)=>v.site==="YouTube"&&v.type==="Trailer"&&v.official)?.key
          ? "https://www.youtube.com/watch?v="+(videos.results||[]).find((v:Record<string,unknown>)=>v.site==="YouTube"&&v.type==="Trailer"&&v.official).key : "",
        tmdb_id:id,
      }});
    }
    const id=rutubeId(body?.url);
    if(!id) return reply(400,{error:"Enter a valid public Rutube video URL"});
    const response=await fetch("https://rutube.ru/api/video/"+id+"/?format=json",{headers:{Accept:"application/json","User-Agent":"KinoLab metadata importer"},signal:AbortSignal.timeout(10000)});
    if(!response.ok) return reply(422,{error:"Rutube video is unavailable or private"});
    const video=await response.json();
    const title=typeof video?.title==="string"?video.title.trim().slice(0,250):"";
    if(!title) return reply(422,{error:"Rutube did not return a video title"});
    const [moviesEn,showsEn,moviesRu,showsRu]=await Promise.all([
      tmdb("/search/movie",token,{query:title,include_adult:"false",language:"en-US",page:"1"}),
      tmdb("/search/tv",token,{query:title,include_adult:"false",language:"en-US",page:"1"}),
      tmdb("/search/movie",token,{query:title,include_adult:"false",language:"ru-RU",page:"1"}).catch(()=>({results:[]})),
      tmdb("/search/tv",token,{query:title,include_adult:"false",language:"ru-RU",page:"1"}).catch(()=>({results:[]})),
    ]);
    const normalize=(items:Record<string,unknown>[],kind:"movie"|"tv")=>items.map(item=>({
      id:item.id,media_type:kind,title:item.title??item.name??"",
      original_title:item.original_title??item.original_name??"",
      overview:item.overview??"",release_date:item.release_date??item.first_air_date??"",
      poster_path:item.poster_path??null,
    }));
    const unique=new Map<string,Record<string,unknown>>();
    for(const item of [
      ...normalize(moviesEn.results||[],"movie"),...normalize(showsEn.results||[],"tv"),
      ...normalize(moviesRu.results||[],"movie"),...normalize(showsRu.results||[],"tv"),
    ]) unique.set(item.media_type+":"+item.id,item);
    const matches=[...unique.values()].slice(0,12);
    return reply(200,{rutube:{
      id,title,description:typeof video.description==="string"?video.description.slice(0,5000):"",
      thumbnail_url:typeof video.thumbnail_url==="string"&&video.thumbnail_url.startsWith("https://")?video.thumbnail_url:null,
      duration_seconds:Number.isFinite(Number(video.duration))?Number(video.duration):null,
      published_at:video.created_ts??video.publication_ts??null,
      channel:typeof video.author?.name==="string"?video.author.name.slice(0,200):null,
      embed_url:"https://rutube.ru/play/embed/"+id,
    },matches,
    notice:"Metadata suggestions only. Imported entries must remain drafts until rights are verified."});
  }catch(error){
    const e=error as Error & {status?:number};
    return reply(e.status||502,{error:(e.message||"Unexpected importer error").slice(0,240)});
  }
});
