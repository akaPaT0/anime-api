import express from 'express';
import cors from 'cors';
import { HiAnime } from 'aniwatch';

const app = express();
const hianime = new HiAnime.Scraper();
const PORT = process.env.PORT || 4000;

// Allow all origins (browser fetches from your Vercel frontend)
app.use(cors());
app.use(express.json());

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'Anime API server is running' });
});

// ─────────────────────────────────────────────────────────────
// GET /api/search?q={title}
// Search HiAnime for an anime title, returns list with slug IDs
// ─────────────────────────────────────────────────────────────
app.get('/api/search', async (req, res) => {
  const q = req.query.q;
  if (!q) return res.status(400).json({ error: 'Missing query param: q' });

  try {
    const data = await hianime.search(q);
    res.json(data);
  } catch (err) {
    console.error('[/api/search]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// GET /api/episodes?id={animeSlug}
// Get full episode list for a HiAnime slug (e.g. "one-piece-100")
// ─────────────────────────────────────────────────────────────
app.get('/api/episodes', async (req, res) => {
  const id = req.query.id;
  if (!id) return res.status(400).json({ error: 'Missing query param: id' });

  try {
    const data = await hianime.getEpisodes(id);
    res.json(data);
  } catch (err) {
    console.error('[/api/episodes]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// GET /api/sources?episodeId={id}&category={sub|dub}
// Get streaming sources for a specific episode ID
// episodeId format: "one-piece-100?ep=12345"
// ─────────────────────────────────────────────────────────────
app.get('/api/sources', async (req, res) => {
  const { episodeId, category = 'sub' } = req.query;
  if (!episodeId) return res.status(400).json({ error: 'Missing query param: episodeId' });

  try {
    // Try hd-1 first, fall back to hd-2
    let data;
    try {
      data = await hianime.getEpisodeSources(episodeId, 'hd-1', category);
    } catch {
      data = await hianime.getEpisodeSources(episodeId, 'hd-2', category);
    }
    res.json(data);
  } catch (err) {
    console.error('[/api/sources]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// GET /api/stream?title={title}&episode={number}&category={sub|dub}
// One-shot convenience endpoint: search → match episode → return m3u8
// This is what WatchPlayer calls with a single fetch
// ─────────────────────────────────────────────────────────────
app.get('/api/stream', async (req, res) => {
  const { title, episode, category = 'sub' } = req.query;
  if (!title || !episode) {
    return res.status(400).json({ error: 'Missing params: title and episode are required' });
  }

  const epNum = Number(episode);

  try {
    // 1. Search for anime by title
    const searchData = await hianime.search(title);
    if (!searchData?.animes?.length) {
      return res.status(404).json({ error: `No results found for: "${title}"` });
    }

    // Try to find best match (exact name match preferred)
    const normalizedTitle = title.toLowerCase().trim();
    const match =
      searchData.animes.find((a) =>
        a.name.toLowerCase().trim() === normalizedTitle
      ) || searchData.animes[0];

    // 2. Get episode list for matched anime
    const episodesData = await hianime.getEpisodes(match.id);
    if (!episodesData?.episodes?.length) {
      return res.status(404).json({ error: `No episodes found for: "${match.name}"` });
    }

    // 3. Find the specific episode by number
    const ep = episodesData.episodes.find((e) => e.number === epNum);
    if (!ep) {
      return res.status(404).json({
        error: `Episode ${epNum} not found. Total episodes: ${episodesData.episodes.length}`,
      });
    }

    // 4. Get streaming sources
    let sourcesData;
    try {
      sourcesData = await hianime.getEpisodeSources(ep.episodeId, 'hd-1', category);
    } catch {
      sourcesData = await hianime.getEpisodeSources(ep.episodeId, 'hd-2', category);
    }

    if (!sourcesData?.sources?.length) {
      return res.status(404).json({ error: 'No sources returned for this episode' });
    }

    // 5. Pick best source (prefer first HLS source)
    const source = sourcesData.sources[0];

    res.json({
      url: source.url,
      isM3U8: source.type === 'hls' || source.url.includes('.m3u8'),
      quality: source.quality || 'auto',
      tracks: sourcesData.tracks || [],
      animeTitle: match.name,
      episodeId: ep.episodeId,
    });
  } catch (err) {
    console.error('[/api/stream]', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Anime API server listening on port ${PORT}`);
});
