(function () {
  const feedList = document.getElementById('g1FeedList');
  const feedStatus = document.getElementById('g1FeedStatus');
  const isNovidadesPage = document.body.classList.contains('page-novidades-local');

  if (!feedList || !feedStatus) {
    return;
  }

  function buildPaginatedFeedUrls(baseUrl, totalPages) {
    const urls = [baseUrl];
    for (let page = 2; page <= totalPages; page += 1) {
      urls.push(`${baseUrl.replace(/\/$/, '')}/index/feed/pagina-${page}.ghtml`);
    }
    return urls;
  }

  const FEED_SOURCES = [
    {
      id: 'poa',
      label: 'Porto Alegre',
      rssUrl: 'https://g1.globo.com/rss/g1/rs/rio-grande-do-sul/cidade/porto-alegre/',
      pageUrls: buildPaginatedFeedUrls('https://g1.globo.com/rs/rio-grande-do-sul/cidade/porto-alegre/', 8),
      priority: 1
    },
    {
      id: 'rs',
      label: 'Rio Grande do Sul',
      rssUrl: 'https://g1.globo.com/rss/g1/rs/rio-grande-do-sul/',
      pageUrls: buildPaginatedFeedUrls('https://g1.globo.com/rs/rio-grande-do-sul/', 8),
      priority: 2
    }
  ];
  const SUCCESS_REFRESH_MS = 20 * 1000;
  const FAILURE_RETRY_MS = 15 * 1000;
  const FAST_FETCH_TIMEOUT_MS = 7000;
  const FEATURED_ITEMS = 5;
  const EXTRA_ITEMS = 48;
  const MAX_ITEMS = FEATURED_ITEMS + EXTRA_ITEMS;
  const CACHE_ITEMS_LIMIT = MAX_ITEMS;
  const SOURCE_POOL_LIMIT = Math.max(MAX_ITEMS * 4, 160);
  const FEED_CACHE_KEY = 'dw2_g1_feed_cache_v7';
  const FEED_INDEX_KEY = 'dw2_novidades_news_index_v1';
  const FEED_CACHE_HARD_MAX_AGE_MS = 6 * 60 * 60 * 1000;
  const MEDIA_CACHE_KEY = 'dw2_g1_article_media_cache_v1';
  const MEDIA_CACHE_MAX_ITEMS = 260;
  const FAILED_MEDIA_RETRY_MS = 5 * 60 * 1000;
  const ARTICLE_DETAILS_CACHE_KEY = 'dw2_g1_article_details_cache_v1';
  const ARTICLE_DETAILS_SESSION_KEY = 'dw2_current_article_payload_v1';
  const ARTICLE_DETAILS_CACHE_MAX_ITEMS = 24;
  const ARTICLE_DETAILS_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;
  const ARTICLE_PREFETCH_COUNT = isNovidadesPage ? 24 : 12;
  const ARTICLE_PREFETCH_CONCURRENCY = 3;
  const MEDIA_ENRICH_CONCURRENCY = 6;
  const BLOCKED_IMAGE_HOSTS = ['radio104.com.br', 'www.radio104.com.br'];
  const ALLOWED_NEWS_MEDIA_HOSTS = ['globo.com', 'glbimg.com', 'globoimg.com'];
  const GENERIC_MEDIA_TOKENS = [
    'pox/g1.png',
    'g1.png',
    'logo',
    'marca',
    'brand',
    'sprite',
    'icon',
    'favicon',
    'avatar',
    'placeholder',
    'thumb-default'
  ];

  const ARTICLE_MEDIA_CACHE = new Map();
  const ARTICLE_DETAILS_CACHE = new Map();
  const FAILED_MEDIA_LOOKUPS = new Map();

  let refreshTimer = null;
  let isLoading = false;
  let hasRenderedItems = false;
  let latestRenderedItems = [];
  let mediaCachePersistTimer = null;
  let articleDetailsPersistTimer = null;
  let articlePrefetchRunning = false;
  let extraFeedList = isNovidadesPage ? document.getElementById('g1FeedExtraList') : null;

  function ensureExtraFeedList() {
    if (!isNovidadesPage) return null;
    if (extraFeedList && document.body.contains(extraFeedList)) {
      return extraFeedList;
    }

    let host = document.getElementById('g1FeedExtraList');
    if (!host) {
      host = document.createElement('ul');
      host.id = 'g1FeedExtraList';
      host.className = 'g1-feed-extra-list';
      host.setAttribute('aria-live', 'polite');
      feedList.insertAdjacentElement('afterend', host);
    }

    extraFeedList = host;
    return extraFeedList;
  }

  function readLocalStorageJson(key) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  function writeLocalStorageJson(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      // Ignora indisponibilidade de storage e segue com feed online.
    }
  }

  function writeSessionStorageJson(key, value) {
    try {
      window.sessionStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      // Ignore indisponibilidade de sessionStorage.
    }
  }

  function isStorableArticleHtml(htmlText) {
    const html = String(htmlText || '');
    return html.includes('<html') && html.length > 600;
  }

  function persistArticleDetailsCache() {
    const ordered = Array.from(ARTICLE_DETAILS_CACHE.entries())
      .filter(([link, entry]) => {
        if (!link || !entry) return false;
        return isStorableArticleHtml(entry.html);
      })
      .sort((a, b) => {
        const aWeight = Number(a?.[1]?.lastAccessedAt || a?.[1]?.savedAt || 0);
        const bWeight = Number(b?.[1]?.lastAccessedAt || b?.[1]?.savedAt || 0);
        return aWeight - bWeight;
      });

    const trimmed = ordered.slice(-ARTICLE_DETAILS_CACHE_MAX_ITEMS).map(([link, entry]) => [
      link,
      {
        html: entry.html,
        savedAt: Number(entry.savedAt || Date.now()),
        lastAccessedAt: Number(entry.lastAccessedAt || entry.savedAt || Date.now())
      }
    ]);

    writeLocalStorageJson(ARTICLE_DETAILS_CACHE_KEY, {
      savedAt: Date.now(),
      entries: trimmed
    });
  }

  function persistArticleDetailsCacheSoon() {
    if (articleDetailsPersistTimer) {
      return;
    }

    articleDetailsPersistTimer = setTimeout(() => {
      articleDetailsPersistTimer = null;
      persistArticleDetailsCache();
    }, 700);
  }

  function ensureArticleDetailsCacheLimit() {
    if (ARTICLE_DETAILS_CACHE.size <= ARTICLE_DETAILS_CACHE_MAX_ITEMS) {
      return;
    }

    const orderedKeys = Array.from(ARTICLE_DETAILS_CACHE.entries())
      .sort((a, b) => {
        const aWeight = Number(a?.[1]?.lastAccessedAt || a?.[1]?.savedAt || 0);
        const bWeight = Number(b?.[1]?.lastAccessedAt || b?.[1]?.savedAt || 0);
        return aWeight - bWeight;
      })
      .map(([key]) => key);

    const toRemove = ARTICLE_DETAILS_CACHE.size - ARTICLE_DETAILS_CACHE_MAX_ITEMS;
    for (let i = 0; i < toRemove; i += 1) {
      const key = orderedKeys[i];
      if (key) ARTICLE_DETAILS_CACHE.delete(key);
    }
  }

  function hydrateArticleDetailsCache() {
    const payload = readLocalStorageJson(ARTICLE_DETAILS_CACHE_KEY);
    if (!payload || !Array.isArray(payload.entries)) return;

    payload.entries.forEach((entry) => {
      if (!Array.isArray(entry) || entry.length < 2) return;
      const link = normalizeUrl(String(entry[0] || ''));
      if (!link) return;
      const raw = entry[1] || {};
      const html = String(raw.html || '');
      if (!isStorableArticleHtml(html)) return;

      ARTICLE_DETAILS_CACHE.set(link, {
        html,
        savedAt: Number(raw.savedAt || Date.now()),
        lastAccessedAt: Number(raw.lastAccessedAt || raw.savedAt || Date.now())
      });
    });

    ensureArticleDetailsCacheLimit();
  }

  function getCachedArticleHtml(link, maxAgeMs) {
    const key = normalizeUrl(link || '');
    if (!key) return '';
    const entry = ARTICLE_DETAILS_CACHE.get(key);
    if (!entry || !isStorableArticleHtml(entry.html)) return '';

    const ageMs = Date.now() - Number(entry.savedAt || 0);
    const cacheMaxAge = Number.isFinite(maxAgeMs) ? Number(maxAgeMs) : ARTICLE_DETAILS_CACHE_MAX_AGE_MS;
    if (ageMs > cacheMaxAge) return '';

    entry.lastAccessedAt = Date.now();
    ARTICLE_DETAILS_CACHE.set(key, entry);
    persistArticleDetailsCacheSoon();
    return entry.html;
  }

  function setCachedArticleHtml(link, htmlText) {
    const key = normalizeUrl(link || '');
    if (!key) return;
    if (!isStorableArticleHtml(htmlText)) return;

    const now = Date.now();
    ARTICLE_DETAILS_CACHE.set(key, {
      html: htmlText,
      savedAt: now,
      lastAccessedAt: now
    });
    ensureArticleDetailsCacheLimit();
    persistArticleDetailsCacheSoon();
  }

  function persistArticleMediaCache() {
    const entries = Array.from(ARTICLE_MEDIA_CACHE.entries())
      .filter(([link, media]) => link && media && (media.image || media.video))
      .slice(-MEDIA_CACHE_MAX_ITEMS);

    writeLocalStorageJson(MEDIA_CACHE_KEY, {
      savedAt: Date.now(),
      entries
    });
  }

  function persistArticleMediaCacheSoon() {
    if (mediaCachePersistTimer) {
      return;
    }

    mediaCachePersistTimer = setTimeout(() => {
      mediaCachePersistTimer = null;
      persistArticleMediaCache();
    }, 600);
  }

  function hydrateArticleMediaCache() {
    const payload = readLocalStorageJson(MEDIA_CACHE_KEY);
    if (!payload || !Array.isArray(payload.entries)) return;

    payload.entries.forEach((entry) => {
      if (!Array.isArray(entry) || entry.length < 2) return;
      const link = normalizeUrl(String(entry[0] || ''));
      const mediaRaw = entry[1] && typeof entry[1] === 'object'
        ? entry[1]
        : { image: String(entry[1] || ''), video: '' };
      const image = normalizeImageUrl(String(mediaRaw.image || ''));
      const video = normalizeVideoUrl(String(mediaRaw.video || ''));
      if (!link) return;

      const normalizedMedia = {
        image: !isLocalOrInvalidImage(image) ? image : '',
        video: !isInvalidVideoUrl(video) ? video : ''
      };

      if (!normalizedMedia.image && !normalizedMedia.video) return;
      ARTICLE_MEDIA_CACHE.set(link, normalizedMedia);
    });

    if (ARTICLE_MEDIA_CACHE.size > MEDIA_CACHE_MAX_ITEMS) {
      const toRemove = ARTICLE_MEDIA_CACHE.size - MEDIA_CACHE_MAX_ITEMS;
      for (let i = 0; i < toRemove; i += 1) {
        const firstKey = ARTICLE_MEDIA_CACHE.keys().next().value;
        if (firstKey) ARTICLE_MEDIA_CACHE.delete(firstKey);
      }
    }
  }

  function saveFeedCache(items) {
    const normalized = normalizeItems(items).slice(0, CACHE_ITEMS_LIMIT);
    if (!normalized.length) return;

    writeLocalStorageJson(FEED_CACHE_KEY, {
      savedAt: Date.now(),
      items: normalized
    });
  }

  function persistFeedIndex(items) {
    const normalized = normalizeItems(items)
      .filter((item) => item && item.link && !String(item.link).startsWith('dw2-placeholder-'))
      .slice(0, SOURCE_POOL_LIMIT)
      .map((item) => ({
        title: item.title,
        description: item.description || '',
        date: item.date || '',
        link: item.link,
        image: !isLocalOrInvalidImage(item.image || '') ? item.image : '',
        video: !isInvalidVideoUrl(item.video || '') ? item.video : ''
      }));

    if (!normalized.length) return;
    writeLocalStorageJson(FEED_INDEX_KEY, {
      savedAt: Date.now(),
      items: normalized
    });
  }

  function loadFeedCache() {
    const payload = readLocalStorageJson(FEED_CACHE_KEY);
    if (!payload || !Array.isArray(payload.items)) return [];

    const ageMs = Date.now() - Number(payload.savedAt || 0);
    if (ageMs > FEED_CACHE_HARD_MAX_AGE_MS) return [];

    return normalizeItems(payload.items).slice(0, CACHE_ITEMS_LIMIT);
  }

  function pruneArticleMediaCacheByLinks(links) {
    const allowedLinks = new Set((links || []).map((link) => normalizeUrl(link)).filter(Boolean));
    const currentKeys = Array.from(ARTICLE_MEDIA_CACHE.keys());

    let changed = false;
    currentKeys.forEach((key) => {
      if (!allowedLinks.has(key)) {
        ARTICLE_MEDIA_CACHE.delete(key);
        changed = true;
      }
    });

    if (changed) {
      persistArticleMediaCacheSoon();
    }

    const failedKeys = Array.from(FAILED_MEDIA_LOOKUPS.keys());
    failedKeys.forEach((key) => {
      if (!allowedLinks.has(key)) {
        FAILED_MEDIA_LOOKUPS.delete(key);
      }
    });
  }

  function pruneArticleDetailsCacheByLinks(links) {
    const allowedLinks = new Set((links || []).map((link) => normalizeUrl(link)).filter(Boolean));
    let changed = false;
    Array.from(ARTICLE_DETAILS_CACHE.keys()).forEach((key) => {
      if (!allowedLinks.has(key)) {
        ARTICLE_DETAILS_CACHE.delete(key);
        changed = true;
      }
    });

    if (changed) {
      persistArticleDetailsCacheSoon();
    }
  }

  function hasValidMedia(media) {
    if (!media || typeof media !== 'object') return false;
    const hasImage = media.image && !isLocalOrInvalidImage(media.image);
    const hasVideo = media.video && !isInvalidVideoUrl(media.video);
    return Boolean(hasImage || hasVideo);
  }

  function hasCachedMedia(link) {
    const key = normalizeUrl(link || '');
    if (!key) return false;
    return hasValidMedia(ARTICLE_MEDIA_CACHE.get(key));
  }

  function shouldSkipFailedLookup(link) {
    const key = normalizeUrl(link || '');
    if (!key) return true;
    const meta = FAILED_MEDIA_LOOKUPS.get(key);
    if (!meta) return false;
    const lastFailedAt = Number(meta.lastFailedAt || 0);
    return Date.now() - lastFailedAt < FAILED_MEDIA_RETRY_MS;
  }

  function scheduleNext(ms) {
    if (refreshTimer) {
      clearTimeout(refreshTimer);
    }

    refreshTimer = setTimeout(loadFeed, ms);
  }

  function formatClock(date) {
    return date.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatNewsDate(rawDate) {
    if (!rawDate) return '';
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) return '';

    return parsed.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }

  function stripHtml(html) {
    if (!html) return '';
    const holder = document.createElement('div');
    holder.innerHTML = html;
    return (holder.textContent || holder.innerText || '').replace(/\s+/g, ' ').trim();
  }

  function normalizeUrl(url) {
    if (!url) return '';
    return url.replace(/#.*/, '').replace(/\?.*/, '').trim();
  }

  function withCacheBuster(url) {
    if (!url) return '';
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}dw2cb=${Date.now()}`;
  }

  function inferDateFromUrl(url) {
    const clean = normalizeUrl(url);
    const match = clean.match(/\/(20\d{2})\/(\d{2})\/(\d{2})\//);
    if (!match) return '';
    return `${match[3]}/${match[2]}/${match[1]}`;
  }

  function pickImageFromDescription(descriptionHtml) {
    if (!descriptionHtml) return '';
    const holder = document.createElement('div');
    holder.innerHTML = descriptionHtml;
    const img = holder.querySelector('img');
    if (!img) return '';

    return (
      img.getAttribute('src') ||
      img.getAttribute('data-src') ||
      img.getAttribute('data-lazy-src') ||
      ''
    ).trim();
  }

  function normalizeImageUrl(url) {
    if (!url) return '';
    const trimmed = url.trim();
    if (trimmed.startsWith('//')) return `https:${trimmed}`;
    if (trimmed.startsWith('http://')) return trimmed.replace('http://', 'https://');
    return trimmed;
  }

  function normalizeVideoUrl(url) {
    if (!url) return '';
    const trimmed = url.trim();
    if (trimmed.startsWith('//')) return `https:${trimmed}`;
    if (trimmed.startsWith('http://')) return trimmed.replace('http://', 'https://');
    return trimmed;
  }

  function toAbsoluteUrl(url) {
    try {
      return new URL(url, window.location.origin);
    } catch (error) {
      return null;
    }
  }

  function isBlockedHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    if (!host) return true;

    const currentHost = String(window.location.hostname || '').toLowerCase();
    if (currentHost && (host === currentHost || host.endsWith(`.${currentHost}`))) {
      return true;
    }

    return BLOCKED_IMAGE_HOSTS.some(
      (blocked) => host === blocked || host.endsWith(`.${blocked}`)
    );
  }

  function isAllowedNewsMediaHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    if (!host) return false;
    return ALLOWED_NEWS_MEDIA_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
  }

  function isGenericMediaUrl(url) {
    const lower = String(url || '').toLowerCase();
    if (!lower) return true;
    return GENERIC_MEDIA_TOKENS.some((token) => lower.includes(token));
  }

  function isLocalOrInvalidImage(url) {
    if (!url) return true;
    const trimmed = url.trim();
    if (!trimmed) return true;

    const lower = trimmed.toLowerCase();
    if (lower.startsWith('images/')) return true;
    if (lower.startsWith('/images/')) return true;
    if (lower.startsWith('./images/')) return true;
    if (lower.startsWith('../images/')) return true;
    if (lower.startsWith('data:')) return true;
    if (lower.startsWith('blob:')) return true;

    const absolute = toAbsoluteUrl(trimmed);
    if (!absolute) return true;
    if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') return true;
    if (isBlockedHost(absolute.hostname)) return true;
    if (!isAllowedNewsMediaHost(absolute.hostname)) return true;
    if (isGenericMediaUrl(absolute.href)) return true;

    return false;
  }

  function isInvalidVideoUrl(url) {
    if (!url) return true;
    const trimmed = url.trim();
    if (!trimmed) return true;
    if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return true;
    if (trimmed.startsWith('images/') || trimmed.startsWith('/images/')) return true;

    const absolute = toAbsoluteUrl(trimmed);
    if (!absolute) return true;
    if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') return true;
    if (isBlockedHost(absolute.hostname)) return true;
    if (!isAllowedNewsMediaHost(absolute.hostname)) return true;

    const lower = absolute.href.toLowerCase();
    const isLikelyVideo = isLikelyVideoUrl(lower);
    if (!isLikelyVideo) return true;

    return false;
  }

  function isLikelyVideoUrl(url) {
    const lower = String(url || '').toLowerCase();
    return (
      lower.includes('.mp4') ||
      lower.includes('.m3u8') ||
      lower.includes('.webm') ||
      lower.includes('/video/')
    );
  }

  function safeText(text, fallback) {
    const cleaned = stripHtml(text || '');
    if (!cleaned) return fallback;
    return cleaned;
  }

  function sanitizeHeadline(title) {
    let clean = safeText(title, '');
    if (!clean) return '';

    clean = clean.replace(/…/g, '').replace(/\.{3,}/g, '');
    clean = clean.replace(/\s*[|–—-]\s*(g1|globo\.com|porto alegre)\s*$/i, '');
    clean = clean.replace(/\s+/g, ' ').trim();
    return clean;
  }

  function shortenHeadline(title, maxChars) {
    const clean = sanitizeHeadline(title);
    if (!clean) return '';
    if (clean.length <= maxChars) return clean;

    const chunk = clean.slice(0, maxChars + 1);
    const lastSpace = chunk.lastIndexOf(' ');
    const cutPoint = lastSpace > Math.floor(maxChars * 0.7) ? lastSpace : maxChars;
    return chunk.slice(0, cutPoint).trim().replace(/[.,;:!?-]+$/, '');
  }

  function fitTitleToCard(titleEl, cardEl, minWords) {
    if (!titleEl || !cardEl) return;
    const raw = titleEl.textContent || '';
    const words = raw.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return;

    const safeMinWords = Math.max(4, minWords || 6);
    if (words.length <= safeMinWords) return;

    let currentWords = words.slice();
    const overflowSafetyPx = 8;

    while (cardEl.scrollHeight + overflowSafetyPx > cardEl.clientHeight && currentWords.length > safeMinWords) {
      currentWords.pop();
      titleEl.textContent = currentWords.join(' ').replace(/[.,;:!?-]+$/, '');
    }
  }

  function normalizeItems(items) {
    return (items || [])
      .map((item) => ({
        title: safeText(item.title, 'Sem manchete'),
        description: safeText(item.description, ''),
        date: item.date || '',
        link: normalizeUrl(item.link || ''),
        image: normalizeImageUrl(item.image || ''),
        video: normalizeVideoUrl(item.video || '')
      }))
      .filter((item) => item.title && item.link)
      .slice(0, SOURCE_POOL_LIMIT);
  }

  function buildPlaceholderItem(index) {
    return {
      title: index < FEATURED_ITEMS ? 'Aguardando nova manchete em destaque' : 'Aguardando nova manchete',
      description: '',
      date: '',
      link: `dw2-placeholder-${index + 1}`,
      image: '',
      video: '',
      isPlaceholder: true
    };
  }

  function ensureFixedSlots(items) {
    if (!isNovidadesPage) {
      return items.slice(0, FEATURED_ITEMS);
    }

    const normalized = Array.isArray(items) ? items.slice(0, MAX_ITEMS) : [];
    while (normalized.length < MAX_ITEMS) {
      normalized.push(buildPlaceholderItem(normalized.length));
    }
    return normalized;
  }

  function ensurePlaceholderMedia(items) {
    const pool = buildReusableMediaPool((items || []).filter((item) => !item?.isPlaceholder));
    if (!pool.length) return items;

    let cursor = 0;
    return (items || []).map((item) => {
      if (!item?.isPlaceholder) return item;
      const media = pool[cursor % pool.length] || {};
      cursor += 1;
      return {
        ...item,
        image: media.image || '',
        video: media.video || ''
      };
    });
  }

  async function fetchTextWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  function fetchFirstValidText(endpoints, timeoutMs, validator) {
    const urls = Array.isArray(endpoints) ? endpoints.filter(Boolean) : [];
    if (!urls.length) {
      return Promise.reject(new Error('Nenhum endpoint disponível'));
    }

    return new Promise((resolve, reject) => {
      let pending = urls.length;
      let lastError = null;
      let settled = false;

      urls.forEach((endpoint) => {
        fetchTextWithTimeout(endpoint, timeoutMs)
          .then((text) => {
            if (settled) return;
            if (validator && !validator(text)) {
              pending -= 1;
              if (pending <= 0) {
                reject(lastError || new Error('Nenhum endpoint retornou payload válido'));
              }
              return;
            }
            settled = true;
            resolve(text);
          })
          .catch((error) => {
            lastError = error;
            pending -= 1;
            if (!settled && pending <= 0) {
              reject(lastError || new Error('Falha ao consultar endpoints'));
            }
          });
      });
    });
  }

  async function runTasksWithConcurrency(values, concurrency, worker) {
    const list = Array.isArray(values) ? values : [];
    if (!list.length) return [];

    const maxWorkers = Math.max(1, Math.min(Number(concurrency) || 1, list.length));
    const results = new Array(list.length);
    let cursor = 0;

    const workers = Array.from({ length: maxWorkers }, async () => {
      while (true) {
        const index = cursor;
        if (index >= list.length) return;
        cursor += 1;

        try {
          results[index] = await worker(list[index], index);
        } catch (error) {
          results[index] = null;
        }
      }
    });

    await Promise.all(workers);
    return results;
  }

  function appendCandidate(list, value) {
    if (!value) return;
    list.push(String(value).trim());
  }

  function collectLdJsonObjects(doc) {
    const blocks = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
    const objects = [];

    blocks.forEach((block) => {
      try {
        const parsed = JSON.parse(block.textContent || '{}');
        if (Array.isArray(parsed)) {
          parsed.forEach((entry) => objects.push(entry));
        } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed['@graph'])) {
          parsed['@graph'].forEach((entry) => objects.push(entry));
        } else if (parsed && typeof parsed === 'object') {
          objects.push(parsed);
        }
      } catch (error) {
        // Ignora JSON-LD inválido.
      }
    });

    return objects;
  }

  function pickFirstValidImage(candidates) {
    for (const candidate of candidates) {
      const normalized = normalizeImageUrl(candidate);
      if (!normalized || isLocalOrInvalidImage(normalized)) continue;
      return normalized;
    }
    return '';
  }

  function pickFirstValidVideo(candidates) {
    for (const candidate of candidates) {
      const normalized = normalizeVideoUrl(candidate);
      if (!normalized || isInvalidVideoUrl(normalized)) continue;
      return normalized;
    }
    return '';
  }

  function extractMediaFromArticleHtml(htmlText) {
    const doc = new DOMParser().parseFromString(htmlText, 'text/html');
    const imageCandidates = [];
    const videoCandidates = [];

    appendCandidate(imageCandidates, doc.querySelector('meta[property="og:image:secure_url"]')?.getAttribute('content'));
    appendCandidate(imageCandidates, doc.querySelector('meta[property="og:image"]')?.getAttribute('content'));
    appendCandidate(imageCandidates, doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content'));
    appendCandidate(imageCandidates, doc.querySelector('meta[name="twitter:image:src"]')?.getAttribute('content'));
    appendCandidate(imageCandidates, doc.querySelector('link[rel="image_src"]')?.getAttribute('href'));

    appendCandidate(videoCandidates, doc.querySelector('meta[property="og:video:secure_url"]')?.getAttribute('content'));
    appendCandidate(videoCandidates, doc.querySelector('meta[property="og:video"]')?.getAttribute('content'));
    appendCandidate(videoCandidates, doc.querySelector('meta[name="twitter:player:stream"]')?.getAttribute('content'));
    appendCandidate(videoCandidates, doc.querySelector('video[src]')?.getAttribute('src'));
    appendCandidate(videoCandidates, doc.querySelector('video source[src]')?.getAttribute('src'));

    const articleImages = Array.from(
      doc.querySelectorAll('main article img[src], article img[src], figure img[src], .content-text img[src], .mc-column-content img[src]')
    );
    articleImages.forEach((img) => {
      appendCandidate(imageCandidates, img.getAttribute('src'));
      appendCandidate(imageCandidates, img.getAttribute('data-src'));
      appendCandidate(imageCandidates, img.getAttribute('data-lazy-src'));
      appendCandidate(imageCandidates, img.getAttribute('data-original'));
      const srcset = img.getAttribute('srcset') || '';
      appendCandidate(imageCandidates, srcset.split(',')[0]?.trim().split(' ')[0] || '');
    });

    const articleSources = Array.from(doc.querySelectorAll('picture source[srcset], source[srcset]'));
    articleSources.forEach((source) => {
      const srcset = source.getAttribute('srcset') || '';
      appendCandidate(imageCandidates, srcset.split(',')[0]?.trim().split(' ')[0] || '');
    });

    const ldJsonObjects = collectLdJsonObjects(doc);
    ldJsonObjects.forEach((entry) => {
      if (!entry || typeof entry !== 'object') return;
      const entryType = String(entry['@type'] || '').toLowerCase();

      const imageValue =
        entry?.image?.url ||
        entry?.image?.[0]?.url ||
        entry?.image?.[0] ||
        entry?.image ||
        entry?.thumbnailUrl?.[0] ||
        entry?.thumbnailUrl ||
        '';
      appendCandidate(imageCandidates, imageValue);

      if (entryType.includes('video')) {
        appendCandidate(videoCandidates, entry?.contentUrl);
        appendCandidate(videoCandidates, entry?.embedUrl);
        appendCandidate(videoCandidates, entry?.url);
      }
    });

    const htmlTextLower = String(htmlText || '');
    const mediaRegex = /https?:\/\/[^\s"'<>]+?\.(?:jpg|jpeg|png|webp|gif|mp4|m3u8|webm)(?:\?[^\s"'<>]*)?/gi;
    const mediaMatches = htmlTextLower.match(mediaRegex) || [];
    mediaMatches.forEach((url) => {
      if (isLikelyVideoUrl(url)) {
        appendCandidate(videoCandidates, url);
      } else {
        appendCandidate(imageCandidates, url);
      }
    });

    return {
      image: pickFirstValidImage(imageCandidates),
      video: pickFirstValidVideo(videoCandidates)
    };
  }

  function buildReusableMediaPool(items) {
    const pool = [];
    const seen = new Set();

    function pushMediaCandidate(media) {
      if (!hasValidMedia(media)) return;
      const image = !isLocalOrInvalidImage(media.image || '') ? media.image : '';
      const video = !isInvalidVideoUrl(media.video || '') ? media.video : '';
      const key = `${image}|${video}`;
      if (!image && !video) return;
      if (seen.has(key)) return;
      seen.add(key);
      pool.push({ image, video });
    }

    (items || []).forEach((item) => {
      pushMediaCandidate({
        image: item?.image || '',
        video: item?.video || ''
      });
    });

    Array.from(ARTICLE_MEDIA_CACHE.values()).forEach((media) => {
      pushMediaCandidate(media);
    });

    return pool;
  }

  function applyBestAvailableMedia(items) {
    const mediaPool = buildReusableMediaPool(items);
    let fallbackCursor = 0;

    return items.map((item) => {
      const media = ARTICLE_MEDIA_CACHE.get(item.link) || {};
      const articleImage = !isLocalOrInvalidImage(media.image || '') ? media.image : '';
      const articleVideo = !isInvalidVideoUrl(media.video || '') ? media.video : '';
      const fallbackImage = !isLocalOrInvalidImage(item.image) ? item.image : '';
      const fallbackVideo = !isInvalidVideoUrl(item.video || '') ? item.video : '';

      let resolvedImage = articleImage || fallbackImage || '';
      let resolvedVideo = articleVideo || fallbackVideo || '';

      if (!resolvedImage && !resolvedVideo && mediaPool.length) {
        const poolItem = mediaPool[fallbackCursor % mediaPool.length] || {};
        fallbackCursor += 1;
        resolvedImage = poolItem.image || '';
        resolvedVideo = poolItem.video || '';
      }

      return {
        ...item,
        image: resolvedImage,
        video: resolvedVideo
      };
    });
  }

  function hasVisualFeedChange(currentItems, nextItems) {
    if (!Array.isArray(currentItems) || !Array.isArray(nextItems)) return true;
    if (currentItems.length !== nextItems.length) return true;

    for (let i = 0; i < currentItems.length; i += 1) {
      const a = currentItems[i] || {};
      const b = nextItems[i] || {};
      if (a.title !== b.title || a.link !== b.link || a.image !== b.image || a.video !== b.video) {
        return true;
      }
    }

    return false;
  }

  async function fetchArticleHtmlForCache(link, timeoutMs) {
    const cleanedLink = normalizeUrl(link);
    if (!cleanedLink) throw new Error('Link inválido');

    const pageUrl = withCacheBuster(cleanedLink);
    const endpoints = [
      'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(pageUrl),
      'https://api.allorigins.win/raw?url=' + encodeURIComponent(pageUrl)
    ];

    return fetchFirstValidText(
      endpoints,
      Number(timeoutMs || 12000),
      (payload) => Boolean(payload && payload.includes('<html'))
    );
  }

  function cacheMediaFromHtml(link, htmlText) {
    if (!isStorableArticleHtml(htmlText)) return;
    const cleanedLink = normalizeUrl(link);
    if (!cleanedLink) return;

    const media = extractMediaFromArticleHtml(htmlText);
    if (!media.image && !media.video) return;

    ARTICLE_MEDIA_CACHE.set(cleanedLink, {
      image: media.image || '',
      video: media.video || ''
    });

    if (ARTICLE_MEDIA_CACHE.size > MEDIA_CACHE_MAX_ITEMS) {
      const firstKey = ARTICLE_MEDIA_CACHE.keys().next().value;
      if (firstKey) ARTICLE_MEDIA_CACHE.delete(firstKey);
    }

    FAILED_MEDIA_LOOKUPS.delete(cleanedLink);
    persistArticleMediaCacheSoon();
  }

  async function warmArticleDetailsForLink(link, options) {
    const opts = options || {};
    const cleanedLink = normalizeUrl(link || '');
    if (!cleanedLink) return false;

    const force = Boolean(opts.force);
    const cachedHtml = getCachedArticleHtml(cleanedLink, ARTICLE_DETAILS_CACHE_MAX_AGE_MS);
    if (cachedHtml && !force) {
      cacheMediaFromHtml(cleanedLink, cachedHtml);
      return true;
    }

    try {
      const htmlText = await fetchArticleHtmlForCache(cleanedLink, opts.timeoutMs || 11000);
      if (!isStorableArticleHtml(htmlText)) return false;
      setCachedArticleHtml(cleanedLink, htmlText);
      cacheMediaFromHtml(cleanedLink, htmlText);
      return true;
    } catch (error) {
      return false;
    }
  }

  async function prefetchArticleDetails(items) {
    if (articlePrefetchRunning) return;
    const links = Array.from(
      new Set(
        (items || [])
          .filter((item) => item && !item.isPlaceholder)
          .map((item) => normalizeUrl(item.link || ''))
          .filter(Boolean)
      )
    ).slice(0, ARTICLE_PREFETCH_COUNT);

    if (!links.length) return;

    articlePrefetchRunning = true;
    try {
      await runTasksWithConcurrency(links, ARTICLE_PREFETCH_CONCURRENCY, async (link) => {
        await warmArticleDetailsForLink(link, { timeoutMs: 10000 });
      });
    } finally {
      articlePrefetchRunning = false;
    }
  }

  function buildWarmArticlePayload(link, fallbackItem) {
    const cleanedLink = normalizeUrl(link || '');
    if (!cleanedLink) return;

    const cachedHtml = getCachedArticleHtml(cleanedLink, ARTICLE_DETAILS_CACHE_MAX_AGE_MS);
    const safeFallback = fallbackItem
      ? {
        title: String(fallbackItem.title || ''),
        description: String(fallbackItem.description || ''),
        date: String(fallbackItem.date || ''),
        link: cleanedLink,
        image: String(fallbackItem.image || ''),
        video: String(fallbackItem.video || '')
      }
      : null;

    writeSessionStorageJson(ARTICLE_DETAILS_SESSION_KEY, {
      savedAt: Date.now(),
      link: cleanedLink,
      html: cachedHtml || '',
      item: safeFallback
    });
  }

  async function fetchMediaFromArticleLink(link, options) {
    const opts = options || {};
    const forceRetry = Boolean(opts.forceRetry);
    const timeoutMs = Number(opts.timeoutMs || 12000);
    const cleanedLink = normalizeUrl(link);
    if (!cleanedLink) return { image: '', video: '' };
    if (hasCachedMedia(cleanedLink) && !forceRetry) {
      const cached = ARTICLE_MEDIA_CACHE.get(cleanedLink) || {};
      return {
        image: cached.image || '',
        video: cached.video || ''
      };
    }
    if (!forceRetry && shouldSkipFailedLookup(cleanedLink)) {
      return { image: '', video: '' };
    }

    const cachedHtml = getCachedArticleHtml(cleanedLink, ARTICLE_DETAILS_CACHE_MAX_AGE_MS);
    if (cachedHtml) {
      const mediaFromCache = extractMediaFromArticleHtml(cachedHtml);
      if (mediaFromCache.image || mediaFromCache.video) {
        ARTICLE_MEDIA_CACHE.set(cleanedLink, {
          image: mediaFromCache.image || '',
          video: mediaFromCache.video || ''
        });
        FAILED_MEDIA_LOOKUPS.delete(cleanedLink);
        persistArticleMediaCacheSoon();
        return mediaFromCache;
      }
    }

    const endpoints = [
      'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(cleanedLink),
      'https://api.allorigins.win/raw?url=' + encodeURIComponent(cleanedLink)
    ];

    let resolvedMedia = { image: '', video: '' };

    for (const endpoint of endpoints) {
      try {
        const htmlText = await fetchTextWithTimeout(endpoint, timeoutMs);
        if (isStorableArticleHtml(htmlText)) {
          setCachedArticleHtml(cleanedLink, htmlText);
        }
        const media = extractMediaFromArticleHtml(htmlText);
        if (media.image || media.video) {
          resolvedMedia = media;
          break;
        }
      } catch (error) {
        // Tenta próximo endpoint.
      }
    }

    if (resolvedMedia.image || resolvedMedia.video) {
      ARTICLE_MEDIA_CACHE.set(cleanedLink, {
        image: resolvedMedia.image || '',
        video: resolvedMedia.video || ''
      });

      if (ARTICLE_MEDIA_CACHE.size > MEDIA_CACHE_MAX_ITEMS) {
        const firstKey = ARTICLE_MEDIA_CACHE.keys().next().value;
        if (firstKey) ARTICLE_MEDIA_CACHE.delete(firstKey);
      }

      FAILED_MEDIA_LOOKUPS.delete(cleanedLink);
      persistArticleMediaCacheSoon();
    } else {
      FAILED_MEDIA_LOOKUPS.set(cleanedLink, {
        lastFailedAt: Date.now()
      });
    }

    return resolvedMedia;
  }

  async function enrichItemsWithArticleMedia(items) {
    const links = Array.from(
      new Set(
        items
          .map((item) => item.link)
          .filter((link) => link && !hasCachedMedia(link))
      )
    );

    if (links.length) {
      await runTasksWithConcurrency(links, MEDIA_ENRICH_CONCURRENCY, async (link) => {
        await fetchMediaFromArticleLink(link);
      });
    }

    return applyBestAvailableMedia(items);
  }

  function pickItemsMissingMedia(items) {
    return (items || []).filter((item) => {
      if (!item || item.isPlaceholder) return false;
      const hasImage = item.image && !isLocalOrInvalidImage(item.image);
      const hasVideo = item.video && !isInvalidVideoUrl(item.video);
      return !(hasImage || hasVideo);
    });
  }

  async function reinforceMissingMedia(items) {
    const missing = pickItemsMissingMedia(items).slice(0, 20);
    if (!missing.length) {
      return applyBestAvailableMedia(items);
    }

    await runTasksWithConcurrency(missing, MEDIA_ENRICH_CONCURRENCY, async (item) => {
      await fetchMediaFromArticleLink(item.link, {
        forceRetry: true,
        timeoutMs: 15000
      });
    });

    return applyBestAvailableMedia(items);
  }

  async function fetchRssItems(sourceRssUrl) {
    const rssUrl = withCacheBuster(sourceRssUrl || FEED_SOURCES[0].rssUrl);
    const endpoints = [
      `https://api.allorigins.win/raw?url=${encodeURIComponent(rssUrl)}`,
      `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(rssUrl)}`
    ];

    let xmlText = '';
    try {
      xmlText = await fetchFirstValidText(
        endpoints,
        FAST_FETCH_TIMEOUT_MS,
        (payload) => Boolean(payload && payload.includes('<rss'))
      );
    } catch (error) {
      xmlText = '';
    }

    if (!xmlText) {
      throw new Error('RSS indisponível no momento');
    }

    if (!xmlText || !xmlText.includes('<rss')) {
      return [];
    }

    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
    if (xmlDoc.querySelector('parsererror')) {
      return [];
    }

    const items = Array.from(xmlDoc.querySelectorAll('item')).map((item) => {
      const title = item.querySelector('title')?.textContent || '';
      const descriptionHtml = item.querySelector('description')?.textContent || '';
      const description = stripHtml(descriptionHtml);
      const link = item.querySelector('link')?.textContent || '';
      const pubDate = item.querySelector('pubDate')?.textContent || '';

      const mediaContent = item.getElementsByTagName('media:content')[0];
      const enclosure = item.getElementsByTagName('enclosure')[0];

      const mediaUrl =
        mediaContent?.getAttribute('url') ||
        enclosure?.getAttribute('url') ||
        '';
      const mediaType =
        mediaContent?.getAttribute('type') ||
        enclosure?.getAttribute('type') ||
        '';
      const isVideoMedia =
        String(mediaType).toLowerCase().includes('video') || isLikelyVideoUrl(mediaUrl);
      const image = isVideoMedia ? '' : (mediaUrl || pickImageFromDescription(descriptionHtml));
      const video = isVideoMedia ? mediaUrl : '';

      return {
        title,
        description,
        date: formatNewsDate(pubDate),
        link,
        image,
        video
      };
    });

    return normalizeItems(items);
  }

  function extractImageFromCard(anchor) {
    const inAnchor = anchor.querySelector('img');
    const card = anchor.closest('article, li, div, section');
    const nearImage = card?.querySelector('img');
    const imageEl = inAnchor || nearImage;

    if (!imageEl) return '';

    return (
      imageEl.getAttribute('src') ||
      imageEl.getAttribute('data-src') ||
      imageEl.getAttribute('data-lazy-src') ||
      imageEl.getAttribute('srcset')?.split(',')[0]?.trim()?.split(' ')[0] ||
      ''
    );
  }

  function extractVideoFromCard(anchor) {
    const inAnchor = anchor.querySelector('video[src], video source[src]');
    const card = anchor.closest('article, li, div, section');
    const nearVideo = card?.querySelector('video[src], video source[src]');
    const videoEl = inAnchor || nearVideo;

    if (!videoEl) return '';
    return (videoEl.getAttribute('src') || '').trim();
  }

  async function fetchHtmlItems(sourcePageUrls) {
    const pageUrls = Array.isArray(sourcePageUrls)
      ? sourcePageUrls.filter(Boolean)
      : [sourcePageUrls || FEED_SOURCES[0].pageUrls?.[0]].filter(Boolean);

    const seenLinks = new Set();
    const items = [];
    const pagePayloads = await runTasksWithConcurrency(pageUrls, 3, async (sourcePageUrl) => {
      const pageUrl = withCacheBuster(sourcePageUrl);
      const endpoints = [
        'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(pageUrl),
        'https://api.allorigins.win/raw?url=' + encodeURIComponent(pageUrl)
      ];

      const htmlText = await fetchFirstValidText(
        endpoints,
        FAST_FETCH_TIMEOUT_MS,
        (payload) => Boolean(payload && payload.includes('<html'))
      );

      return {
        sourcePageUrl,
        htmlText
      };
    });

    const validPayloads = (pagePayloads || []).filter(
      (payload) => payload && payload.htmlText && payload.htmlText.includes('<html')
    );

    if (!validPayloads.length) {
      throw new Error('HTML indisponível no momento');
    }

    for (const payload of validPayloads) {
      const doc = new DOMParser().parseFromString(payload.htmlText, 'text/html');
      const anchors = Array.from(
        doc.querySelectorAll('a[href^="https://g1.globo.com/rs/rio-grande-do-sul/"][href$=".ghtml"]')
      );

      for (const anchor of anchors) {
        const link = normalizeUrl(anchor.getAttribute('href') || '');
        if (!link || seenLinks.has(link)) continue;

        const rawTitle =
          anchor.getAttribute('title') ||
          anchor.querySelector('h2, h3, p')?.textContent ||
          anchor.textContent ||
          '';

        const title = safeText(rawTitle, '');
        if (!title || title.length < 18) continue;

        const card = anchor.closest('article, li, div, section');
        const descriptionRaw = card?.querySelector('p')?.textContent || '';
        const image = extractImageFromCard(anchor);
        const video = extractVideoFromCard(anchor);

        seenLinks.add(link);
        items.push({
          title,
          description: safeText(descriptionRaw, ''),
          date: inferDateFromUrl(link),
          link,
          image,
          video
        });

        if (items.length >= SOURCE_POOL_LIMIT) {
          return normalizeItems(items);
        }
      }
    }

    return normalizeItems(items);
  }

  function mergeSmart(rssItems, htmlItems, limit) {
    const maxItems = Number.isFinite(limit) ? limit : MAX_ITEMS;
    const rssMap = new Map();
    rssItems.forEach((item) => {
      rssMap.set(item.link, item);
    });

    const merged = [];

    htmlItems.forEach((item) => {
      const fromRss = rssMap.get(item.link);
      const mergedItem = {
        title: item.title || fromRss?.title || 'Sem manchete',
        description: fromRss?.description || item.description || 'Atualização em tempo real do RS.',
        date: fromRss?.date || item.date || '',
        link: item.link,
        image: item.image || fromRss?.image || '',
        video: item.video || fromRss?.video || ''
      };

      merged.push(mergedItem);
      rssMap.delete(item.link);
    });

    rssMap.forEach((item) => {
      merged.push({
        title: item.title,
        description: item.description || 'Atualização em tempo real do RS.',
        date: item.date || inferDateFromUrl(item.link),
        link: item.link,
        image: item.image || '',
        video: item.video || ''
      });
    });

    return merged.slice(0, maxItems);
  }

  async function fetchSourceItems(source) {
    const [rssResult, htmlResult] = await Promise.allSettled([
      fetchRssItems(source.rssUrl),
      fetchHtmlItems(source.pageUrls)
    ]);

    const rssItems = rssResult.status === 'fulfilled' ? rssResult.value : [];
    const htmlItems = htmlResult.status === 'fulfilled' ? htmlResult.value : [];
    const items = mergeSmart(rssItems, htmlItems, SOURCE_POOL_LIMIT);

    return {
      sourceId: source.id,
      sourceLabel: source.label,
      sourcePriority: source.priority || 999,
      hasRss: rssItems.length > 0,
      hasHtml: htmlItems.length > 0,
      items
    };
  }

  function mergeBySourcePriority(sourceResults) {
    const ordered = (sourceResults || [])
      .filter((result) => Array.isArray(result.items) && result.items.length)
      .sort((a, b) => (a.sourcePriority || 999) - (b.sourcePriority || 999));

    const seenLinks = new Set();
    const merged = [];

    for (const result of ordered) {
      for (const item of result.items) {
        const link = normalizeUrl(item.link || '');
        if (!link || seenLinks.has(link)) continue;
        seenLinks.add(link);
        merged.push(item);
        if (merged.length >= MAX_ITEMS) {
          return merged;
        }
      }
    }

    return merged.slice(0, MAX_ITEMS);
  }

  function createFeedCard(news, index) {
    const li = document.createElement('li');
    li.className = 'g1-feed-card';
    if (news.isPlaceholder) {
      li.classList.add('g1-feed-card-placeholder');
    }
    li.setAttribute('role', 'article');
    li.setAttribute('aria-label', news.title);
    if (!news.isPlaceholder && news.link && !String(news.link).startsWith('dw2-placeholder-')) {
      li.classList.add('g1-feed-card-clickable');
      li.setAttribute('role', 'link');
      li.setAttribute('tabindex', '0');
      li.setAttribute('data-article-link', news.link);
      li.setAttribute('data-article-title', news.title || '');
      li.setAttribute('data-article-description', news.description || '');
      li.setAttribute('data-article-date', news.date || '');
      li.setAttribute('data-article-image', news.image || '');
      li.setAttribute('data-article-video', news.video || '');
    }

    const imageWrap = document.createElement('div');
    imageWrap.className = 'g1-feed-image-wrap';
    const validVideo = !news.isPlaceholder && !isInvalidVideoUrl(news.video || '') ? news.video : '';
    const validImage = !isLocalOrInvalidImage(news.image || '') ? news.image : '';

    if (validVideo) {
      imageWrap.classList.add('is-video');
      const video = document.createElement('video');
      video.className = 'g1-feed-video';
      video.autoplay = true;
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.controls = false;
      video.disablePictureInPicture = true;
      video.setAttribute('playsinline', 'playsinline');
      video.setAttribute('muted', 'muted');
      video.setAttribute('autoplay', 'autoplay');
      video.setAttribute('loop', 'loop');
      video.setAttribute('controlsList', 'nodownload noplaybackrate noremoteplayback nofullscreen');
      video.src = validVideo;
      if (validImage) {
        video.poster = validImage;
      }
      video.addEventListener('canplay', () => {
        const playing = video.play();
        if (playing && typeof playing.catch === 'function') {
          playing.catch(() => {});
        }
      });
      video.addEventListener('error', () => {
        video.remove();
        if (validImage) {
          const fallbackImage = document.createElement('img');
          fallbackImage.className = 'g1-feed-image';
          fallbackImage.loading = 'lazy';
          fallbackImage.decoding = 'async';
          fallbackImage.alt = news.title;
          fallbackImage.src = validImage;
          imageWrap.appendChild(fallbackImage);
          imageWrap.classList.remove('is-video');
        } else {
          li.classList.add('g1-feed-card-no-media');
        }
      });
      imageWrap.appendChild(video);
    } else if (validImage) {
      const image = document.createElement('img');
      image.className = 'g1-feed-image';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.alt = news.title;
      image.src = validImage;
      image.onerror = function () {
        this.remove();
        li.classList.add('g1-feed-card-no-media');
      };
      imageWrap.appendChild(image);
    } else {
      li.classList.add('g1-feed-card-no-media');
    }

    const body = document.createElement('div');
    body.className = 'g1-feed-body';

    const title = document.createElement('h3');
    title.className = 'g1-feed-title';
    title.textContent = sanitizeHeadline(news.title) || safeText(news.title, 'Sem manchete');

    body.appendChild(title);
    li.appendChild(imageWrap);
    li.appendChild(body);

    return li;
  }

  function renderItems(items) {
    feedList.innerHTML = '';
    const fixedItems = ensurePlaceholderMedia(ensureFixedSlots(items));
    latestRenderedItems = fixedItems.slice();
    const primaryItems = fixedItems.slice(0, FEATURED_ITEMS);
    const additionalItems = isNovidadesPage ? fixedItems.slice(FEATURED_ITEMS, MAX_ITEMS) : [];
    const extraListHost = ensureExtraFeedList();

    primaryItems.forEach((news, index) => {
      feedList.appendChild(createFeedCard(news, index));
    });

    if (extraListHost) {
      extraListHost.innerHTML = '';
      additionalItems.forEach((news, index) => {
        const card = createFeedCard(news, index + FEATURED_ITEMS);
        card.classList.add('g1-feed-card-secondary');
        extraListHost.appendChild(card);
      });
    }
  }

  function findRenderedItemByLink(link) {
    const key = normalizeUrl(link || '');
    if (!key) return null;
    return (latestRenderedItems || []).find((item) => normalizeUrl(item.link || '') === key) || null;
  }

  function openNewsDetailFromCard(cardEl) {
    if (!cardEl) return;
    const articleLink = String(cardEl.getAttribute('data-article-link') || '').trim();
    if (!articleLink) return;

    const renderedItem = findRenderedItemByLink(articleLink);
    const fallbackItem = renderedItem || {
      title: String(cardEl.getAttribute('data-article-title') || ''),
      description: String(cardEl.getAttribute('data-article-description') || ''),
      date: String(cardEl.getAttribute('data-article-date') || ''),
      link: articleLink,
      image: String(cardEl.getAttribute('data-article-image') || ''),
      video: String(cardEl.getAttribute('data-article-video') || '')
    };

    buildWarmArticlePayload(articleLink, fallbackItem);
    warmArticleDetailsForLink(articleLink, { timeoutMs: 9000 }).catch(() => {
      // navegação segue mesmo sem pré-aquecimento completo
    });

    const targetUrl = `noticia/?link=${encodeURIComponent(articleLink)}`;
    window.location.href = targetUrl;
  }

  function renderError() {
    if (hasRenderedItems) {
      return;
    }

    feedList.innerHTML = '';

    const li = document.createElement('li');
    li.className = 'g1-feed-card g1-feed-error';

    const title = document.createElement('h3');
    title.className = 'g1-feed-title';
    title.textContent = 'Não foi possível carregar as manchetes agora.';

    const summary = document.createElement('p');
    summary.className = 'g1-feed-summary';
    summary.textContent = 'O sistema tentará novamente automaticamente em instantes.';

    li.appendChild(title);
    li.appendChild(summary);
    feedList.appendChild(li);
    const extraListHost = ensureExtraFeedList();
    if (extraListHost) {
      extraListHost.innerHTML = '';
    }
  }

  async function loadFeed() {
    if (isLoading) {
      return;
    }

    isLoading = true;
    feedStatus.textContent = 'Atualizando manchetes e fotos de Porto Alegre e RS...';

    try {
      const settledBySource = await Promise.allSettled(FEED_SOURCES.map((source) => fetchSourceItems(source)));
      const sourceResults = settledBySource
        .filter((result) => result.status === 'fulfilled')
        .map((result) => result.value);

      const merged = mergeBySourcePriority(sourceResults);
      if (!merged.length) {
        throw new Error('Sem notícias disponíveis');
      }

      pruneArticleMediaCacheByLinks(merged.map((item) => item.link));
      pruneArticleDetailsCacheByLinks(merged.map((item) => item.link));

      const fastItems = applyBestAvailableMedia(merged);
      renderItems(fastItems);
      hasRenderedItems = true;
      saveFeedCache(fastItems);
      persistFeedIndex(fastItems);
      prefetchArticleDetails(fastItems).catch(() => {
        // mantém fluxo principal mesmo sem prefetch completo
      });
      const poaResult = sourceResults.find((result) => result.sourceId === 'poa');
      const poaLinks = new Set((poaResult?.items || []).map((item) => item.link));
      const usingFallback = merged.some((item) => !poaLinks.has(item.link));
      feedStatus.textContent = usingFallback
        ? `Atualização contínua (Porto Alegre + RS) • atualizado às ${formatClock(new Date())}`
        : `Atualização contínua • atualizado às ${formatClock(new Date())}`;
      scheduleNext(SUCCESS_REFRESH_MS);

      enrichItemsWithArticleMedia(merged)
        .then((refinedItems) => reinforceMissingMedia(refinedItems))
        .then((reinforcedItems) => {
          if (!hasVisualFeedChange(fastItems, reinforcedItems)) return;
          renderItems(reinforcedItems);
          saveFeedCache(reinforcedItems);
          persistFeedIndex(reinforcedItems);
          prefetchArticleDetails(reinforcedItems).catch(() => {
            // prefetch opcional
          });
        })
        .catch(() => {
          // segue com versão rápida já renderizada
        });
    } catch (error) {
      if (!hasRenderedItems) {
        const cachedItems = applyBestAvailableMedia(loadFeedCache());
        if (cachedItems.length) {
          renderItems(cachedItems);
          hasRenderedItems = true;
          persistFeedIndex(cachedItems);
          prefetchArticleDetails(cachedItems).catch(() => {
            // prefetch opcional em fallback
          });
          feedStatus.textContent = `Feed em cache • atualização em andamento às ${formatClock(new Date())}`;
        } else {
          renderError();
          feedStatus.textContent = `Falha temporária no feed • nova tentativa às ${formatClock(new Date(Date.now() + FAILURE_RETRY_MS))}`;
        }
      } else {
        feedStatus.textContent = `Falha temporária no feed • nova tentativa às ${formatClock(new Date(Date.now() + FAILURE_RETRY_MS))}`;
      }

      scheduleNext(FAILURE_RETRY_MS);
    } finally {
      isLoading = false;
    }
  }

  function handleCardPrefetchIntent(event) {
    const card = event.target.closest('.g1-feed-card-clickable');
    if (!card) return;

    const link = String(card.getAttribute('data-article-link') || '').trim();
    if (!link) return;
    if (card.getAttribute('data-prefetch-ready') === '1') return;
    card.setAttribute('data-prefetch-ready', '1');

    warmArticleDetailsForLink(link, { timeoutMs: 9000 }).catch(() => {
      card.removeAttribute('data-prefetch-ready');
    });
  }

  feedList.addEventListener('click', function (event) {
    const card = event.target.closest('.g1-feed-card-clickable');
    if (!card) return;
    event.preventDefault();
    event.stopPropagation();
    openNewsDetailFromCard(card);
  });
  feedList.addEventListener('mouseover', handleCardPrefetchIntent);
  feedList.addEventListener('touchstart', handleCardPrefetchIntent, { passive: true });

  const extraListHost = ensureExtraFeedList();
  if (extraListHost) {
    extraListHost.addEventListener('click', function (event) {
      const card = event.target.closest('.g1-feed-card-clickable');
      if (!card) return;
      event.preventDefault();
      event.stopPropagation();
      openNewsDetailFromCard(card);
    });
    extraListHost.addEventListener('mouseover', handleCardPrefetchIntent);
    extraListHost.addEventListener('touchstart', handleCardPrefetchIntent, { passive: true });
  }

  function handleCardKeydown(event) {
    const isActionKey = event.key === 'Enter' || event.key === ' ';
    if (!isActionKey) return;
    const card = event.target.closest('.g1-feed-card-clickable');
    if (!card) return;
    event.preventDefault();
    openNewsDetailFromCard(card);
  }

  feedList.addEventListener('keydown', handleCardKeydown);
  if (extraListHost) {
    extraListHost.addEventListener('keydown', handleCardKeydown);
  }

  hydrateArticleMediaCache();
  hydrateArticleDetailsCache();
  const cachedBootItems = applyBestAvailableMedia(loadFeedCache());
  if (cachedBootItems.length) {
    renderItems(cachedBootItems);
    hasRenderedItems = true;
    persistFeedIndex(cachedBootItems);
    feedStatus.textContent = `Feed carregado instantaneamente • atualizado às ${formatClock(new Date())}`;
    prefetchArticleDetails(cachedBootItems).catch(() => {
      // mantém experiência instantânea mesmo se prefetch falhar
    });
    reinforceMissingMedia(cachedBootItems)
      .then((reinforcedCached) => {
        if (!hasVisualFeedChange(cachedBootItems, reinforcedCached)) return;
        renderItems(reinforcedCached);
        saveFeedCache(reinforcedCached);
        persistFeedIndex(reinforcedCached);
      })
      .catch(() => {
        // mantém renderização em cache quando reforço falhar
      });
  }

  loadFeed();
})();
