import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://www.kinolabmovies.com",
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
    if (url.protocol !== "https:" || !["rutube.ru", "www.rutube.ru"].includes(url.hostname) ||
        url.username || url.password || url.port) return null;
    const match = url.pathname.match(/^\/(?:video\/|play\/embed\/)([a-f0-9]{32})\/?$/i);
    return match?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

async function tmdbSearch(token: string, query: string, kind: "movie" | "tv") {
  const url = new URL(`https://api.themoviedb.org/3/search/${kind}`);
  url.searchParams.set("query", query);
  url.searchParams.set("include_adult", "false");
  url.searchParams.set("language", "en-US");
  url.searchParams.set("page", "1");
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`TMDB search failed (${response.status})`);
  const data = await response.json();
  return (Array.isArray(data.results) ? data.results : []).slice(0, 5).map((item: Record<string, unknown>) => ({
    id: item.id,
    media_type: kind,
    title: item.title ?? item.name ?? "",
    original_title: item.original_title ?? item.original_name ?? "",
    overview: item.overview ?? "",
    release_date: item.release_date ?? item.first_air_date ?? "",
    poster_path: item.poster_path ?? null,
    backdrop_path: item.backdrop_path ?? null,
    genre_ids: Array.isArray(item.genre_ids) ? item.genre_ids : [],
  }));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });

  const origin = req.headers.get("origin");
  if (origin && origin !== "https://www.kinolabmovies.com" && origin !== "https://kinolabmovies.com") {
    return reply(403, { error: "Origin not allowed" });
  }

  try {
    const authHeader = req.headers.get("authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt || jwt === authHeader) return reply(401, { error: "Authentication required" });

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const tmdbToken = Deno.env.get("TMDB_READ_ACCESS_TOKEN");
    if (!supabaseUrl || !anonKey || !tmdbToken) {
      return reply(503, { error: "Importer is not configured" });
    }

    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    if (userError || !userData.user) return reply(401, { error: "Invalid session" });
    const { data: isAdmin, error: adminError } = await supabase.rpc("cinewave_is_admin");
    if (adminError || isAdmin !== true) return reply(403, { error: "Administrator access required" });

    const body = await req.json();
    const id = rutubeId(body?.url);
    if (!id) return reply(400, { error: "Enter a valid public Rutube video URL" });

    const rutubeResponse = await fetch(`https://rutube.ru/api/video/${id}/?format=json`, {
      headers: { Accept: "application/json", "User-Agent": "KinoLab metadata importer" },
      signal: AbortSignal.timeout(10000),
    });
    if (!rutubeResponse.ok) return reply(422, { error: "Rutube video is unavailable or private" });
    const video = await rutubeResponse.json();
    const title = typeof video?.title === "string" ? video.title.trim().slice(0, 250) : "";
    if (!title) return reply(422, { error: "Rutube did not return a video title" });

    const [movies, shows] = await Promise.all([
      tmdbSearch(tmdbToken, title, "movie"),
      tmdbSearch(tmdbToken, title, "tv"),
    ]);

    return reply(200, {
      rutube: {
        id,
        title,
        description: typeof video.description === "string" ? video.description.slice(0, 5000) : "",
        thumbnail_url: typeof video.thumbnail_url === "string" && video.thumbnail_url.startsWith("https://")
          ? video.thumbnail_url : null,
        duration_seconds: Number.isFinite(Number(video.duration)) ? Number(video.duration) : null,
        published_at: video.created_ts ?? video.publication_ts ?? null,
        channel: typeof video.author?.name === "string" ? video.author.name.slice(0, 200) : null,
        embed_url: `https://rutube.ru/play/embed/${id}`,
      },
      matches: [...movies, ...shows],
      notice: "Metadata suggestions only. Verify the match and publication rights before saving or publishing.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected importer error";
    return reply(502, { error: message.slice(0, 240) });
  }
});
