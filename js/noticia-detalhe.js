(function () {
  const titleEl = document.getElementById('newsArticleTitle');
  const heroEl = document.getElementById('newsArticleHero');
  const contentEl = document.getElementById('newsArticleContent');
  const latestListEl = document.getElementById('newsLatestList');
  const adjacentNavEl = document.getElementById('newsAdjacentNav');

  if (!titleEl || !heroEl || !contentEl || !latestListEl) {
    return;
  }

  const INDEX_KEYS = [
    'dw2_novidades_news_index_v1',
    'dw2_g1_feed_cache_v7',
    'dw2_g1_feed_cache_v6',
    'dw2_g1_feed_cache_v5'
  ];
  const ALLOWED_MEDIA_HOSTS = ['globo.com', 'glbimg.com', 'globoimg.com'];
  const ARTICLE_DETAILS_CACHE_KEY = 'dw2_g1_article_details_cache_v1';
  const ARTICLE_DETAILS_SESSION_KEY = 'dw2_current_article_payload_v1';
  const ARTICLE_DETAILS_CACHE_MAX_ITEMS = 24;
  const ARTICLE_DETAILS_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;
  const FETCH_TIMEOUT_FAST_MS = 7000;
  const FETCH_TIMEOUT_RETRY_MS = 12000;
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
  const ARTICLE_DETAILS_CACHE = new Map();

  function readJson(key) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      // ignora indisponibilidade de storage
    }
  }

  function readSessionJson(key) {
    try {
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  function clearSessionKey(key) {
    try {
      window.sessionStorage.removeItem(key);
    } catch (error) {
      // ignora indisponibilidade de storage
    }
  }

  function isStorableArticleHtml(htmlText) {
    const html = String(htmlText || '');
    return html.includes('<html') && html.length > 600;
  }

  function ensureArticleCacheLimit() {
    if (ARTICLE_DETAILS_CACHE.size <= ARTICLE_DETAILS_CACHE_MAX_ITEMS) return;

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

  function persistArticleDetailsCache() {
    const entries = Array.from(ARTICLE_DETAILS_CACHE.entries())
      .filter(([link, entry]) => link && entry && isStorableArticleHtml(entry.html))
      .sort((a, b) => {
        const aWeight = Number(a?.[1]?.lastAccessedAt || a?.[1]?.savedAt || 0);
        const bWeight = Number(b?.[1]?.lastAccessedAt || b?.[1]?.savedAt || 0);
        return aWeight - bWeight;
      })
      .slice(-ARTICLE_DETAILS_CACHE_MAX_ITEMS)
      .map(([link, entry]) => [
        link,
        {
          html: entry.html,
          savedAt: Number(entry.savedAt || Date.now()),
          lastAccessedAt: Number(entry.lastAccessedAt || entry.savedAt || Date.now())
        }
      ]);

    writeJson(ARTICLE_DETAILS_CACHE_KEY, {
      savedAt: Date.now(),
      entries
    });
  }

  function hydrateArticleDetailsCache() {
    const payload = readJson(ARTICLE_DETAILS_CACHE_KEY);
    if (!payload || !Array.isArray(payload.entries)) return;

    payload.entries.forEach((entry) => {
      if (!Array.isArray(entry) || entry.length < 2) return;
      const link = normalizeUrl(entry[0] || '');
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

    ensureArticleCacheLimit();
  }

  function getCachedArticleHtml(link, maxAgeMs) {
    const key = normalizeUrl(link || '');
    if (!key) return '';
    const entry = ARTICLE_DETAILS_CACHE.get(key);
    if (!entry || !isStorableArticleHtml(entry.html)) return '';

    const ageMs = Date.now() - Number(entry.savedAt || 0);
    const ttl = Number.isFinite(maxAgeMs) ? Number(maxAgeMs) : ARTICLE_DETAILS_CACHE_MAX_AGE_MS;
    if (ageMs > ttl) return '';

    entry.lastAccessedAt = Date.now();
    ARTICLE_DETAILS_CACHE.set(key, entry);
    return entry.html;
  }

  function setCachedArticleHtml(link, htmlText) {
    const key = normalizeUrl(link || '');
    if (!key || !isStorableArticleHtml(htmlText)) return;

    const now = Date.now();
    ARTICLE_DETAILS_CACHE.set(key, {
      html: htmlText,
      savedAt: now,
      lastAccessedAt: now
    });
    ensureArticleCacheLimit();
    persistArticleDetailsCache();
  }

  function normalizeText(text) {
    return String(text || '')
      .replace(/\bG1\b/gi, '')
      .replace(/g1\.globo\.com/gi, '')
      .replace(/globo\.com/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeUrl(url) {
    return String(url || '').replace(/#.*/, '').replace(/\?.*/, '').trim();
  }

  function withCacheBuster(url) {
    if (!url) return '';
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}dw2cb=${Date.now()}`;
  }

  function toAbsolute(url, baseUrl) {
    try {
      return new URL(String(url || '').trim(), baseUrl || window.location.origin);
    } catch (error) {
      return null;
    }
  }

  function isAllowedHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    if (!host) return false;
    return ALLOWED_MEDIA_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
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

  function isGenericMediaUrl(url) {
    const lower = String(url || '').toLowerCase();
    return GENERIC_MEDIA_TOKENS.some((token) => lower.includes(token));
  }

  function normalizeMediaUrl(url, baseUrl) {
    if (!url) return '';
    const absolute = toAbsolute(url, baseUrl);
    if (!absolute) return '';
    if (!/^https?:$/.test(absolute.protocol)) return '';
    if (!isAllowedHost(absolute.hostname)) return '';
    return absolute.href;
  }

  function isValidImage(url, baseUrl) {
    const mediaUrl = normalizeMediaUrl(url, baseUrl);
    if (!mediaUrl) return false;
    if (isGenericMediaUrl(mediaUrl)) return false;
    const lower = mediaUrl.toLowerCase();
    if (isLikelyVideoUrl(lower)) return false;
    return true;
  }

  function isValidVideo(url, baseUrl) {
    const mediaUrl = normalizeMediaUrl(url, baseUrl);
    if (!mediaUrl) return false;
    return isLikelyVideoUrl(mediaUrl);
  }

  function uniqueByLink(items) {
    const seen = new Set();
    return (items || []).filter((item) => {
      const key = normalizeUrl(item.link || '');
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function loadNewsIndex() {
    const merged = [];
    INDEX_KEYS.forEach((key) => {
      const payload = readJson(key);
      if (!payload) return;
      const sourceItems = Array.isArray(payload) ? payload : payload.items;
      if (!Array.isArray(sourceItems)) return;
      sourceItems.forEach((item) => {
        if (!item || !item.link) return;
        merged.push({
          title: normalizeText(item.title || ''),
          description: normalizeText(item.description || ''),
          date: String(item.date || ''),
          link: normalizeUrl(item.link || ''),
          image: String(item.image || ''),
          video: String(item.video || '')
        });
      });
    });
    return uniqueByLink(merged);
  }

  async function fetchTextWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) throw new Error('Falha ao obter html');
      return response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  function fetchFirstValidText(endpoints, timeoutMs, validator) {
    const urls = Array.isArray(endpoints) ? endpoints.filter(Boolean) : [];
    if (!urls.length) return Promise.reject(new Error('Sem endpoints'));

    return new Promise((resolve, reject) => {
      let pending = urls.length;
      let settled = false;
      let lastError = null;

      urls.forEach((endpoint) => {
        fetchTextWithTimeout(endpoint, timeoutMs)
          .then((text) => {
            if (settled) return;
            if (validator && !validator(text)) {
              pending -= 1;
              if (pending <= 0) {
                reject(lastError || new Error('Nenhum endpoint retornou conteúdo válido'));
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
              reject(lastError || new Error('Falha ao obter conteúdo'));
            }
          });
      });
    });
  }

  async function fetchFallbackIndex() {
    const urls = [
      'https://g1.globo.com/rs/rio-grande-do-sul/cidade/porto-alegre/',
      'https://g1.globo.com/rs/rio-grande-do-sul/'
    ];
    const endpoints = [];
    urls.forEach((u) => {
      const target = withCacheBuster(u);
      endpoints.push('https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(target));
      endpoints.push('https://api.allorigins.win/raw?url=' + encodeURIComponent(target));
    });

    const list = [];
    const seen = new Set();
    for (const endpoint of endpoints) {
      try {
        const html = await fetchTextWithTimeout(endpoint, FETCH_TIMEOUT_FAST_MS);
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const anchors = Array.from(
          doc.querySelectorAll('a[href^="https://g1.globo.com/rs/rio-grande-do-sul/"][href$=".ghtml"]')
        );

        anchors.forEach((anchor) => {
          const link = normalizeUrl(anchor.getAttribute('href') || '');
          const title = normalizeText(
            anchor.getAttribute('title') ||
            anchor.querySelector('h2, h3, p')?.textContent ||
            anchor.textContent ||
            ''
          );
          if (!link || !title || seen.has(link)) return;
          seen.add(link);

          const img = anchor.querySelector('img') || anchor.closest('article,li,section,div')?.querySelector('img');
          const image = normalizeUrl(
            img?.getAttribute('src') ||
            img?.getAttribute('data-src') ||
            ''
          );

          list.push({
            title,
            description: '',
            date: '',
            link,
            image,
            video: ''
          });
        });

        if (list.length >= 30) break;
      } catch (error) {
        // tenta próximo endpoint
      }
    }

    return uniqueByLink(list).slice(0, 60);
  }

  function getRequestedLink() {
    const params = new URLSearchParams(window.location.search);
    const encoded = params.get('link') || '';
    return normalizeUrl(encoded ? decodeURIComponent(encoded) : '');
  }

  function consumeWarmArticlePayload(expectedLink) {
    const payload = readSessionJson(ARTICLE_DETAILS_SESSION_KEY);
    if (!payload || typeof payload !== 'object') return null;

    const payloadLink = normalizeUrl(payload.link || '');
    const targetLink = normalizeUrl(expectedLink || '');
    if (!payloadLink || !targetLink || payloadLink !== targetLink) return null;

    clearSessionKey(ARTICLE_DETAILS_SESSION_KEY);
    return payload;
  }

  function findCurrentItem(items, link) {
    if (!link) return items[0] || null;
    return items.find((item) => normalizeUrl(item.link) === link) || null;
  }

  function createVideoElement(src, poster) {
    const video = document.createElement('video');
    video.className = 'newsMediaVideo';
    video.autoplay = true;
    video.loop = true;
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.controls = false;
    video.disablePictureInPicture = true;
    video.setAttribute('autoplay', 'autoplay');
    video.setAttribute('muted', 'muted');
    video.setAttribute('loop', 'loop');
    video.setAttribute('playsinline', 'playsinline');
    video.setAttribute('controlsList', 'nodownload noplaybackrate noremoteplayback nofullscreen');
    video.src = src;
    if (poster) {
      video.poster = poster;
    }
    video.addEventListener('canplay', function () {
      const p = video.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    });
    return video;
  }

  function appendHeroMedia(heroMedia) {
    heroEl.innerHTML = '';
    if (!heroMedia) return;
    if (heroMedia.video) {
      heroEl.appendChild(createVideoElement(heroMedia.video, heroMedia.image || ''));
      return;
    }
    if (heroMedia.image) {
      const img = document.createElement('img');
      img.className = 'newsMediaImage';
      img.src = heroMedia.image;
      img.alt = titleEl.textContent;
      img.loading = 'eager';
      img.decoding = 'async';
      heroEl.appendChild(img);
    }
  }

  function appendMediaBlock(container, media) {
    const block = document.createElement('figure');
    block.className = 'newsInlineMedia';
    if (media.video) {
      block.appendChild(createVideoElement(media.video, media.image || ''));
    } else if (media.image) {
      const img = document.createElement('img');
      img.className = 'newsMediaImage';
      img.src = media.image;
      img.alt = titleEl.textContent;
      img.loading = 'lazy';
      img.decoding = 'async';
      block.appendChild(img);
    } else {
      return;
    }
    if (media.caption) {
      const cap = document.createElement('figcaption');
      cap.textContent = normalizeText(media.caption);
      block.appendChild(cap);
    }
    container.appendChild(block);
  }

  function pickContentRoot(doc) {
    const options = [
      doc.querySelector('main article'),
      doc.querySelector('article[itemprop="articleBody"]'),
      doc.querySelector('.mc-article-body'),
      doc.querySelector('.content-text'),
      doc.querySelector('article'),
      doc.querySelector('main')
    ];
    return options.find(Boolean) || doc.body;
  }

  function extractMediaFromNode(node, baseUrl) {
    if (!node) return null;
    const imageCandidates = [];
    const videoCandidates = [];

    function addImage(value) {
      if (!value) return;
      const normalized = normalizeMediaUrl(value, baseUrl);
      if (normalized && isValidImage(normalized, baseUrl)) imageCandidates.push(normalized);
    }

    function addVideo(value) {
      if (!value) return;
      const normalized = normalizeMediaUrl(value, baseUrl);
      if (normalized && isValidVideo(normalized, baseUrl)) videoCandidates.push(normalized);
    }

    addImage(node.getAttribute('src'));
    addImage(node.getAttribute('data-src'));
    addImage(node.getAttribute('data-original'));
    addVideo(node.getAttribute('src'));

    const img = node.querySelector('img');
    const video = node.querySelector('video, source');
    if (img) {
      addImage(img.getAttribute('src'));
      addImage(img.getAttribute('data-src'));
      addImage(img.getAttribute('data-original'));
      const srcset = img.getAttribute('srcset') || '';
      addImage(srcset.split(',')[0]?.trim().split(' ')[0] || '');
    }
    if (video) {
      addVideo(video.getAttribute('src'));
    }

    const caption = normalizeText(node.querySelector('figcaption')?.textContent || '');
    if (videoCandidates[0]) return { video: videoCandidates[0], image: imageCandidates[0] || '', caption };
    if (imageCandidates[0]) return { image: imageCandidates[0], video: '', caption };
    return null;
  }

  function shouldSkipHeading(text) {
    const normalized = String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .trim();

    return normalized.startsWith('VIDEOS:') || normalized.startsWith('VIDEO:');
  }

  function extractArticleData(htmlText, baseUrl, fallbackItem) {
    const doc = new DOMParser().parseFromString(htmlText, 'text/html');
    const title =
      normalizeText(
        doc.querySelector('meta[property="og:title"]')?.getAttribute('content') ||
        doc.querySelector('h1')?.textContent ||
        fallbackItem?.title ||
        'Notícia'
      ) || 'Notícia';

    const heroCandidates = [];
    const heroVideoCandidates = [];
    const ogImage = doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
    const ogVideo = doc.querySelector('meta[property="og:video"]')?.getAttribute('content') || '';
    if (isValidImage(ogImage, baseUrl)) heroCandidates.push(normalizeMediaUrl(ogImage, baseUrl));
    if (isValidVideo(ogVideo, baseUrl)) heroVideoCandidates.push(normalizeMediaUrl(ogVideo, baseUrl));

    const root = pickContentRoot(doc);
    const blocks = [];
    const usedMedia = new Set();

    const rootNodes = Array.from(root.querySelectorAll('h2, h3, p, ul, ol, blockquote, figure, img, video'));
    rootNodes.forEach((node) => {
      const tag = node.tagName.toLowerCase();
      if (tag === 'h2' || tag === 'h3') {
        const text = normalizeText(node.textContent || '');
        if (text && !shouldSkipHeading(text)) blocks.push({ type: 'heading', tag, text });
        return;
      }

      if (tag === 'p' || tag === 'blockquote') {
        const text = normalizeText(node.textContent || '');
        if (text.length >= 2) blocks.push({ type: 'text', text, quote: tag === 'blockquote' });
        return;
      }

      if (tag === 'ul' || tag === 'ol') {
        const listItems = Array.from(node.querySelectorAll('li'))
          .map((li) => normalizeText(li.textContent || ''))
          .filter(Boolean);
        if (listItems.length) {
          blocks.push({ type: 'list', ordered: tag === 'ol', items: listItems });
        }
        return;
      }

      if (tag === 'figure' || tag === 'img' || tag === 'video') {
        const media = extractMediaFromNode(node, baseUrl);
        if (!media) return;
        const mediaKey = `${media.image || ''}|${media.video || ''}`;
        if (!mediaKey || usedMedia.has(mediaKey)) return;
        usedMedia.add(mediaKey);
        blocks.push({ type: 'media', media });
      }
    });

    const heroMedia =
      (heroVideoCandidates[0] && { video: heroVideoCandidates[0], image: heroCandidates[0] || '' }) ||
      (heroCandidates[0] && { image: heroCandidates[0], video: '' }) ||
      (blocks.find((b) => b.type === 'media')?.media || null);

    if (heroMedia) {
      usedMedia.add(`${heroMedia.image || ''}|${heroMedia.video || ''}`);
    }

    const filteredBlocks = blocks.filter((block) => {
      if (block.type !== 'media') return true;
      const key = `${block.media.image || ''}|${block.media.video || ''}`;
      return heroMedia ? key !== `${heroMedia.image || ''}|${heroMedia.video || ''}` : true;
    });

    return { title, heroMedia, blocks: filteredBlocks };
  }

  async function fetchArticleHtml(link) {
    const pageUrl = withCacheBuster(link);
    const endpoints = [
      'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(pageUrl),
      'https://api.allorigins.win/raw?url=' + encodeURIComponent(pageUrl)
    ];

    try {
      return await fetchFirstValidText(
        endpoints,
        FETCH_TIMEOUT_FAST_MS,
        (payload) => Boolean(payload && payload.includes('<html'))
      );
    } catch (fastError) {
      return fetchFirstValidText(
        endpoints,
        FETCH_TIMEOUT_RETRY_MS,
        (payload) => Boolean(payload && payload.includes('<html'))
      );
    }
  }

  function renderArticleContent(blocks) {
    contentEl.innerHTML = '';
    if (!Array.isArray(blocks) || !blocks.length) {
      const p = document.createElement('p');
      p.className = 'newsFallbackText';
      p.textContent = 'Conteudo completo indisponivel no momento para esta manchete.';
      contentEl.appendChild(p);
      return;
    }

    blocks.forEach((block) => {
      if (block.type === 'heading') {
        const heading = document.createElement(block.tag === 'h2' ? 'h2' : 'h3');
        heading.className = 'newsBodyHeading';
        heading.textContent = block.text;
        contentEl.appendChild(heading);
        return;
      }

      if (block.type === 'text') {
        const p = document.createElement('p');
        p.className = block.quote ? 'newsBodyQuote' : 'newsBodyParagraph';
        p.textContent = block.text;
        contentEl.appendChild(p);
        return;
      }

      if (block.type === 'list') {
        const list = document.createElement(block.ordered ? 'ol' : 'ul');
        list.className = 'newsBodyList';
        block.items.forEach((item) => {
          const li = document.createElement('li');
          li.textContent = item;
          list.appendChild(li);
        });
        contentEl.appendChild(list);
        return;
      }

      if (block.type === 'media' && block.media) {
        appendMediaBlock(contentEl, block.media);
      }
    });
  }

  function createLatestMediaNode(item) {
    const mediaWrap = document.createElement('div');
    mediaWrap.className = 'newsLatestMedia';

    const video = normalizeMediaUrl(item.video || '', item.link);
    const image = normalizeMediaUrl(item.image || '', item.link);

    if (video && isValidVideo(video, item.link)) {
      mediaWrap.appendChild(createVideoElement(video, image && isValidImage(image, item.link) ? image : ''));
      return mediaWrap;
    }

    if (image && isValidImage(image, item.link)) {
      const img = document.createElement('img');
      img.src = image;
      img.alt = item.title;
      img.loading = 'lazy';
      img.decoding = 'async';
      mediaWrap.appendChild(img);
      return mediaWrap;
    }

    const fallback = document.createElement('div');
    fallback.className = 'newsLatestMediaFallback';
    fallback.textContent = 'NOVIDADES';
    mediaWrap.appendChild(fallback);
    return mediaWrap;
  }

  function renderLatestList(items, currentLink) {
    latestListEl.innerHTML = '';
    const latest = (items || [])
      .filter((item) => normalizeUrl(item.link) !== normalizeUrl(currentLink))
      .slice(0, 10);

    latest.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'newsLatestItem';

      const anchor = document.createElement('a');
      anchor.className = 'newsLatestLink';
      anchor.href = `noticia/?link=${encodeURIComponent(item.link)}`;

      anchor.appendChild(createLatestMediaNode(item));

      const info = document.createElement('div');
      info.className = 'newsLatestInfo';

      const badge = document.createElement('span');
      badge.className = 'newsLatestBadge';
      badge.textContent = 'NOVIDADES';
      info.appendChild(badge);

      const title = document.createElement('p');
      title.className = 'newsLatestHeadline';
      title.textContent = normalizeText(item.title || '');
      info.appendChild(title);

      anchor.appendChild(info);
      li.appendChild(anchor);
      latestListEl.appendChild(li);
    });
  }

  function createAdjacentMediaNode(item) {
    const mediaWrap = document.createElement('div');
    mediaWrap.className = 'newsAdjacentMedia';

    const image = normalizeMediaUrl(item.image || '', item.link);
    const video = normalizeMediaUrl(item.video || '', item.link);

    if (image && isValidImage(image, item.link)) {
      const img = document.createElement('img');
      img.src = image;
      img.alt = normalizeText(item.title || 'Notícia');
      img.loading = 'lazy';
      img.decoding = 'async';
      mediaWrap.appendChild(img);
      return mediaWrap;
    }

    if (video && isValidVideo(video, item.link)) {
      mediaWrap.appendChild(createVideoElement(video, ''));
      return mediaWrap;
    }

    const fallback = document.createElement('div');
    fallback.className = 'newsAdjacentMediaFallback';
    fallback.textContent = 'NOVIDADES';
    mediaWrap.appendChild(fallback);
    return mediaWrap;
  }

  function createAdjacentBlock(item, type) {
    if (!item || !item.link) return null;

    const isPrev = type === 'prev';
    const block = document.createElement('article');
    block.className = `newsAdjacentBlock newsAdjacentBlock--${isPrev ? 'prev' : 'next'}`;

    const heading = document.createElement('h3');
    heading.className = 'newsAdjacentBlockTitle';
    heading.textContent = isPrev ? '◄ NOTÍCIA ANTERIOR' : 'PRÓXIMA NOTÍCIA ►';
    block.appendChild(heading);

    const divider = document.createElement('span');
    divider.className = 'newsAdjacentDivider';
    block.appendChild(divider);

    const link = document.createElement('a');
    link.className = `newsAdjacentCard newsAdjacentCard--${isPrev ? 'prev' : 'next'}`;
    link.href = `noticia/?link=${encodeURIComponent(item.link)}`;
    link.setAttribute('aria-label', normalizeText(item.title || 'Abrir notícia'));

    const media = createAdjacentMediaNode(item);
    const headline = document.createElement('p');
    headline.className = 'newsAdjacentHeadline';
    headline.textContent = normalizeText(item.title || '');

    if (isPrev) {
      link.appendChild(media);
      link.appendChild(headline);
    } else {
      link.appendChild(headline);
      link.appendChild(media);
    }

    block.appendChild(link);
    return block;
  }

  function renderAdjacentNav(items, currentLink) {
    if (!adjacentNavEl) return;

    adjacentNavEl.innerHTML = '';
    adjacentNavEl.classList.remove('only-next', 'only-prev');

    if (!Array.isArray(items) || items.length < 2) return;

    const currentIndex = items.findIndex((item) => normalizeUrl(item.link) === normalizeUrl(currentLink));
    if (currentIndex < 0) return;

    let previousItem = currentIndex > 0 ? items[currentIndex - 1] : null;
    const nextItem = currentIndex < items.length - 1 ? items[currentIndex + 1] : null;

    // Se for a notícia destaque (primeira da lista), exibe apenas a próxima à direita.
    if (currentIndex === 0) {
      previousItem = null;
    }

    const prevBlock = createAdjacentBlock(previousItem, 'prev');
    const nextBlock = createAdjacentBlock(nextItem, 'next');

    if (prevBlock) adjacentNavEl.appendChild(prevBlock);
    if (nextBlock) adjacentNavEl.appendChild(nextBlock);

    if (!prevBlock && nextBlock) {
      adjacentNavEl.classList.add('only-next');
    }
    if (prevBlock && !nextBlock) {
      adjacentNavEl.classList.add('only-prev');
    }
  }

  function updateShareLinks(title, currentUrl) {
    const finalTitle = normalizeText(title || 'Notícia');
    const shareText = `${finalTitle} | DW2 FM`;
    const fullShareText = `${shareText}\n${currentUrl}`;

    const wa = document.getElementById('shareWhatsApp');
    const fb = document.getElementById('shareFacebook');
    const ig = document.getElementById('shareInstagram');
    const x = document.getElementById('shareX');

    if (wa) {
      wa.href = `https://wa.me/?text=${encodeURIComponent(fullShareText)}`;
    }
    if (fb) {
      fb.href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(currentUrl)}&quote=${encodeURIComponent(shareText)}`;
    }
    if (x) {
      x.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(currentUrl)}`;
    }
    if (ig) {
      ig.href = 'https://www.instagram.com/';
      ig.onclick = async function (event) {
        if (navigator.share) {
          event.preventDefault();
          try {
            await navigator.share({
              title: shareText,
              text: shareText,
              url: currentUrl
            });
          } catch (error) {
            window.open('https://www.instagram.com/', '_blank', 'noopener');
          }
        }
      };
    }
  }

  function buildFallbackHero(item) {
    return {
      image: isValidImage(item?.image, item?.link) ? normalizeMediaUrl(item.image, item.link) : '',
      video: isValidVideo(item?.video, item?.link) ? normalizeMediaUrl(item.video, item.link) : ''
    };
  }

  function renderArticleFromParsed(parsed, fallbackItem) {
    const parsedTitle = normalizeText(parsed?.title || fallbackItem?.title || 'Notícia');
    titleEl.textContent = parsedTitle;
    appendHeroMedia(parsed?.heroMedia || buildFallbackHero(fallbackItem));
    renderArticleContent(parsed?.blocks || []);
    updateShareLinks(parsedTitle, window.location.href);
  }

  function tryRenderFromHtml(html, currentItem) {
    if (!isStorableArticleHtml(html)) return false;
    try {
      const parsed = extractArticleData(html, currentItem.link, currentItem);
      renderArticleFromParsed(parsed, currentItem);
      return true;
    } catch (error) {
      return false;
    }
  }

  async function init() {
    hydrateArticleDetailsCache();
    let items = loadNewsIndex();
    const requestedLink = getRequestedLink();
    if (!items.length) {
      items = await fetchFallbackIndex();
    }

    let currentItem = findCurrentItem(items, requestedLink);
    if (!currentItem && requestedLink) {
      currentItem = {
        title: 'Notícia',
        description: '',
        date: '',
        link: requestedLink,
        image: '',
        video: ''
      };
      items = uniqueByLink([currentItem].concat(items));
    }

    if (!currentItem) {
      titleEl.textContent = 'Notícia não encontrada';
      renderLatestList(items, '');
      renderAdjacentNav(items, '');
      updateShareLinks('Notícia', window.location.href);
      return;
    }

    const warmPayload = consumeWarmArticlePayload(currentItem.link);
    if (warmPayload?.item && typeof warmPayload.item === 'object') {
      currentItem = {
        ...currentItem,
        ...warmPayload.item,
        link: currentItem.link
      };
      items = uniqueByLink([currentItem].concat(items));
    }

    titleEl.textContent = normalizeText(currentItem.title || 'Notícia');
    renderLatestList(items, currentItem.link);
    renderAdjacentNav(items, currentItem.link);

    let renderedInstantly = false;
    const warmHtml = String(warmPayload?.html || '');
    if (warmHtml) {
      renderedInstantly = tryRenderFromHtml(warmHtml, currentItem);
      if (renderedInstantly) {
        setCachedArticleHtml(currentItem.link, warmHtml);
      }
    }

    if (!renderedInstantly) {
      const cachedHtml = getCachedArticleHtml(currentItem.link, ARTICLE_DETAILS_CACHE_MAX_AGE_MS);
      if (cachedHtml) {
        renderedInstantly = tryRenderFromHtml(cachedHtml, currentItem);
      }
    }

    if (!renderedInstantly) {
      appendHeroMedia(buildFallbackHero(currentItem));
      if (currentItem.description) {
        renderArticleContent([
          {
            type: 'text',
            text: normalizeText(currentItem.description),
            quote: false
          }
        ]);
      } else {
        renderArticleContent([]);
      }
      updateShareLinks(titleEl.textContent, window.location.href);
    }

    try {
      const html = await fetchArticleHtml(currentItem.link);
      setCachedArticleHtml(currentItem.link, html);
      tryRenderFromHtml(html, currentItem);
    } catch (error) {
      if (!renderedInstantly) {
        appendHeroMedia(buildFallbackHero(currentItem));
        renderArticleContent([]);
        updateShareLinks(titleEl.textContent, window.location.href);
      }
    }
  }

  init();
})();
