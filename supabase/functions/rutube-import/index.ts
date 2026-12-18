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
    if(body?.action==="details") {
      const kind=body.media_type==="tv"?"tv":"movie";
      const id=Number(body.id);
      if(!Number.isSafeInteger(id)||id<=0) return reply(400,{error:"Invalid TMDB ID"});
      const en=await tmdb("/"+kind+"/"+id,token,{language:"en-US"});
      const [ru,hy]=await Promise.all([
        tmdb("/"+kind+"/"+id,token,{language:"ru-RU"}).catch(()=>en),
        tmdb("/"+kind+"/"+id,token,{language:"hy-AM"}).catch(()=>en),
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
