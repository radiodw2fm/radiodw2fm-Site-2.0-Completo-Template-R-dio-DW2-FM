(function () {
  const container = document.getElementById('programasCarousel');
  const track = document.getElementById('programasDayTrack');
  const btnUp = document.getElementById('programasNavUp');
  const btnDown = document.getElementById('programasNavDown');
  const badge = document.getElementById('programaBadgeNoAr');
  const currentImage = document.getElementById('programaImagemAtual');
  const currentTitle = document.getElementById('programaTituloAtual');
  const currentMeta = document.getElementById('programaMetaAtual');

  if (!container || !track || !btnUp || !btnDown || !currentImage || !currentTitle || !currentMeta) {
    return;
  }

  const DAY_LABELS = {
    0: 'Domingo',
    1: 'Segunda-feira',
    2: 'Terça-feira',
    3: 'Quarta-feira',
    4: 'Quinta-feira',
    5: 'Sexta-feira',
    6: 'Sábado'
  };

  const PROGRAM_IMAGES = {
    louvar_adorar: 'images/programa-louvar-adorar.png',
    horanejo: 'images/programa-horanejo.png',
    dwvintage: 'images/programa-dwvintage.png',
    dw2_fmix: 'images/programa-dw2-fmix.png',
    pagodear: 'images/programa-pagodear.png',
    dw2_funmix: 'images/programa-dw2-funmix.png',
    dwtche: 'images/programa-dwtche.png',
    ghetto_hits: 'images/programa-ghetto-hits.png',
    conexao_charme: 'images/programa-conexao-charme.png',
    comunidade_em_acao: 'images/programa-comunidade-em-acao.png',
    dw2_fmax: 'images/programa-dw2-fmax.png'
  };

  const SCHEDULE_BY_DAY = {
    1: [
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '07:00', end: '09:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '09:00', end: '11:00' },
      { key: 'dwvintage', name: 'DWVINTAGE', start: '11:00', end: '13:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '13:00', end: '15:00' },
      { key: 'pagodear', name: 'PAGODEAR', start: '15:00', end: '17:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '17:00', end: '19:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '19:00', end: '21:00' },
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '21:00', end: '23:00' },
      { key: 'dw2_fmax', name: 'DW2 FMax', start: '23:00', end: '24:00' }
    ],
    2: [
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '07:00', end: '09:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '09:00', end: '11:00' },
      { key: 'dwvintage', name: 'DWVINTAGE', start: '11:00', end: '13:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '13:00', end: '15:00' },
      { key: 'pagodear', name: 'PAGODEAR', start: '15:00', end: '17:00' },
      { key: 'ghetto_hits', name: 'GHETTO HITS', start: '17:00', end: '19:00' },
      { key: 'conexao_charme', name: 'CONEXÃO CHARME', start: '19:00', end: '21:00' },
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '21:00', end: '23:00' },
      { key: 'dw2_fmax', name: 'DW2 FMax', start: '23:00', end: '24:00' }
    ],
    3: [
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '07:00', end: '09:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '09:00', end: '11:00' },
      { key: 'dwvintage', name: 'DWVINTAGE', start: '11:00', end: '12:00' },
      { key: 'dw2_funmix', name: 'DW2 FUNMIX', start: '12:00', end: '14:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '14:00', end: '15:00' },
      { key: 'dwtche', name: 'DWTCHÊ', start: '15:00', end: '17:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '17:00', end: '19:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '19:00', end: '21:00' },
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '21:00', end: '23:00' },
      { key: 'dw2_fmax', name: 'DW2 FMax', start: '23:00', end: '24:00' }
    ],
    4: [
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '07:00', end: '09:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '09:00', end: '11:00' },
      { key: 'dwvintage', name: 'DWVINTAGE', start: '11:00', end: '13:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '13:00', end: '15:00' },
      { key: 'pagodear', name: 'PAGODEAR', start: '15:00', end: '17:00' },
      { key: 'ghetto_hits', name: 'GHETTO HITS', start: '17:00', end: '19:00' },
      { key: 'conexao_charme', name: 'CONEXÃO CHARME', start: '19:00', end: '21:00' },
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '21:00', end: '23:00' },
      { key: 'dw2_fmax', name: 'DW2 FMax', start: '23:00', end: '24:00' }
    ],
    5: [
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '07:00', end: '09:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '09:00', end: '11:00' },
      { key: 'dwvintage', name: 'DWVINTAGE', start: '11:00', end: '12:00' },
      { key: 'dw2_funmix', name: 'DW2 FUNMIX', start: '12:00', end: '14:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '14:00', end: '15:00' },
      { key: 'pagodear', name: 'PAGODEAR', start: '15:00', end: '17:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '17:00', end: '19:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '19:00', end: '21:00' },
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '21:00', end: '23:00' },
      { key: 'dw2_fmax', name: 'DW2 FMax', start: '23:00', end: '24:00' }
    ],
    6: [
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '07:00', end: '09:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '09:00', end: '11:00' },
      { key: 'dwvintage', name: 'DWVINTAGE', start: '11:00', end: '13:00' },
      { key: 'dwtche', name: 'DWTCHÊ', start: '13:00', end: '15:00' },
      { key: 'comunidade_em_acao', name: 'COMUNIDADE EM AÇÃO', start: '15:00', end: '17:00' },
      { key: 'ghetto_hits', name: 'GHETTO HITS', start: '17:00', end: '19:00' },
      { key: 'conexao_charme', name: 'CONEXÃO CHARME', start: '19:00', end: '21:00' },
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '21:00', end: '23:00' },
      { key: 'dw2_fmax', name: 'DW2 FMax', start: '23:00', end: '24:00' }
    ],
    0: [
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '07:00', end: '09:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '09:00', end: '11:00' },
      { key: 'dwvintage', name: 'DWVINTAGE', start: '11:00', end: '13:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '13:00', end: '15:00' },
      { key: 'dwtche', name: 'DWTCHÊ', start: '15:00', end: '17:00' },
      { key: 'horanejo', name: 'HORANEJO', start: '17:00', end: '19:00' },
      { key: 'dw2_fmix', name: 'DW2 FMix', start: '19:00', end: '21:00' },
      { key: 'louvar_adorar', name: 'LOUVAR ADORAR', start: '21:00', end: '23:00' },
      { key: 'dw2_fmax', name: 'DW2 FMax', start: '23:00', end: '24:00' }
    ]
  };

  const VISIBLE_LIMIT = 5;
  let currentDay = new Date().getDay();
  let daySlots = SCHEDULE_BY_DAY[currentDay] || [];
  let startIndex = 0;
  let activeIndex = -1;

  function toMinutes(hhmm) {
    const parts = hhmm.split(':').map(Number);
    if (parts[0] === 24) return 1440;
    return parts[0] * 60 + parts[1];
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function validateScheduleContinuity() {
    Object.keys(SCHEDULE_BY_DAY).forEach((dayKey) => {
      const list = SCHEDULE_BY_DAY[dayKey];
      for (let i = 0; i < list.length - 1; i += 1) {
        if (list[i].end !== list[i + 1].start) {
          console.warn('Programação sem continuidade no dia', dayKey, list[i], list[i + 1]);
        }
      }
    });
  }

  function getProgramImage(programKey) {
    if (PROGRAM_IMAGES[programKey]) return PROGRAM_IMAGES[programKey];
    return 'images/logo_1.png';
  }

  function getActiveProgramIndex() {
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    return daySlots.findIndex((slot) => nowMinutes >= toMinutes(slot.start) && nowMinutes < toMinutes(slot.end));
  }

  function getSlotState(slot, nowMinutes) {
    const slotStart = toMinutes(slot.start);
    const slotEnd = toMinutes(slot.end);
    if (nowMinutes >= slotEnd) return { label: 'Concluído', className: 'is-concluded' };
    if (nowMinutes >= slotStart && nowMinutes < slotEnd) return { label: 'No Ar', className: 'is-live' };
    return { label: 'A Seguir', className: 'is-upcoming' };
  }

  function renderDayList() {
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    track.innerHTML = daySlots
      .map((slot, index) => {
        const status = getSlotState(slot, nowMinutes);
        const activeClass = index === activeIndex ? ' is-active' : '';
        return `
          <article class="programa-item${activeClass}" data-index="${index}">
            <div class="programa-item-text">
              <h3>${slot.name}</h3>
              <p>${slot.start} às ${slot.end}</p>
            </div>
            <span class="programa-item-status ${status.className}" aria-label="Status ${status.label}">${status.label}</span>
          </article>
        `;
      })
      .join('');
  }

  function updateTrackPosition() {
    const carouselStyles = getComputedStyle(container);
    const itemHeight = parseFloat(carouselStyles.getPropertyValue('--programa-item-height')) || 84;
    const itemGap = parseFloat(carouselStyles.getPropertyValue('--programa-gap')) || 12;
    const offset = startIndex * (itemHeight + itemGap);
    track.style.transform = `translateY(-${offset}px)`;
  }

  function updateNavButtons() {
    const maxStart = Math.max(0, daySlots.length - VISIBLE_LIMIT);
    btnUp.disabled = startIndex <= 0;
    btnDown.disabled = startIndex >= maxStart;
    btnUp.classList.toggle('is-disabled', btnUp.disabled);
    btnDown.classList.toggle('is-disabled', btnDown.disabled);
  }

  function updateCurrentProgramHighlight() {
    if (!daySlots.length) {
      badge.style.display = 'none';
      currentTitle.textContent = 'Sem programação para hoje';
      currentMeta.textContent = '--:-- às --:--';
      currentImage.src = 'images/logo_1.png';
      currentImage.alt = 'Sem programação';
      return;
    }

    if (activeIndex >= 0) {
      const slot = daySlots[activeIndex];
      badge.style.display = 'inline-block';
      badge.textContent = 'NO AR';
      currentTitle.textContent = slot.name;
      currentMeta.textContent = `${DAY_LABELS[currentDay]} • ${slot.start} às ${slot.end}`;
      currentImage.src = getProgramImage(slot.key);
      currentImage.alt = slot.name;
      return;
    }

    const firstSlot = daySlots[0];
    badge.style.display = 'inline-block';
    badge.textContent = 'PRÓXIMO';
    currentTitle.textContent = firstSlot.name;
    currentMeta.textContent = `${DAY_LABELS[currentDay]} • ${firstSlot.start} às ${firstSlot.end}`;
    currentImage.src = getProgramImage(firstSlot.key);
    currentImage.alt = firstSlot.name;
  }

  function publishCurrentProgram() {
    const activeProgram = activeIndex >= 0 ? daySlots[activeIndex] : null;
    const nextProgram = activeIndex >= 0 ? daySlots[activeIndex + 1] || null : daySlots[0] || null;
    const payload = {
      day: currentDay,
      dayLabel: DAY_LABELS[currentDay] || '',
      activeIndex,
      activeProgram,
      nextProgram,
      updatedAt: new Date().toISOString()
    };

    window.__dw2CurrentProgram = payload;
    window.dispatchEvent(new CustomEvent('dw2:programa-atual', { detail: payload }));
  }

  function ensureActiveVisible() {
    if (activeIndex < 0) return;
    if (activeIndex < startIndex) {
      startIndex = activeIndex;
    } else if (activeIndex >= startIndex + VISIBLE_LIMIT) {
      startIndex = activeIndex - VISIBLE_LIMIT + 1;
    }
    startIndex = clamp(startIndex, 0, Math.max(0, daySlots.length - VISIBLE_LIMIT));
  }

  function refreshSchedule(forceDayRefresh) {
    const nowDay = new Date().getDay();
    if (forceDayRefresh || nowDay !== currentDay) {
      currentDay = nowDay;
      daySlots = SCHEDULE_BY_DAY[currentDay] || [];
      startIndex = 0;
    }

    activeIndex = getActiveProgramIndex();
    ensureActiveVisible();
    renderDayList();
    updateTrackPosition();
    updateNavButtons();
    updateCurrentProgramHighlight();
    publishCurrentProgram();
  }

  btnUp.addEventListener('click', () => {
    startIndex = clamp(startIndex - 1, 0, Math.max(0, daySlots.length - VISIBLE_LIMIT));
    updateTrackPosition();
    updateNavButtons();
  });

  btnDown.addEventListener('click', () => {
    startIndex = clamp(startIndex + 1, 0, Math.max(0, daySlots.length - VISIBLE_LIMIT));
    updateTrackPosition();
    updateNavButtons();
  });

  validateScheduleContinuity();
  refreshSchedule(true);
  setInterval(() => refreshSchedule(false), 60000);
})();
