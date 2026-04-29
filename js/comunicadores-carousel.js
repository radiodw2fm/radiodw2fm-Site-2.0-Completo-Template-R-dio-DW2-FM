(function ($) {
  $(function () {
    var wrappers = $('.radio-speakers-carousel-wrapper');

    wrappers.each(function () {
      var wrapper = $(this);
      var track = wrapper.find('.radio-speakers-track');
      var prevBtn = wrapper.find('.radio-speakers-prev');
      var nextBtn = wrapper.find('.radio-speakers-next');
      var cards = track.find('.speaker-item');

      if (!track.length || !prevBtn.length || !nextBtn.length || cards.length < 2) {
        return;
      }

      var startX = 0;
      var scrollLeft = 0;
      var isDown = false;
      var hasMoved = false;
      var snapTimer = null;

      function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
      }

      function lerp(from, to, amount) {
        return from + (to - from) * amount;
      }

      function getGap() {
        var cssGap = parseFloat(track.css('gap'));
        return Number.isFinite(cssGap) ? cssGap : 0;
      }

      function getScrollAmount() {
        var card = cards.first();
        if (!card.length) return 320;
        var cardWidth = card.outerWidth();
        return cardWidth + getGap();
      }

      function getMetrics() {
        var card = cards.first();
        var cardWidth = card.outerWidth() || 320;
        var gap = getGap();
        var step = cardWidth + gap;
        var leftCenter = cardWidth / 2;

        return {
          cardWidth: cardWidth,
          step: step,
          leftCenter: leftCenter
        };
      }

      function getSpeakerCornerRadius() {
        return window.matchMedia('(max-width: 767px)').matches ? 80 : 150;
      }

      function getMaxScroll() {
        return Math.max(0, track[0].scrollWidth - track[0].clientWidth);
      }

      function applyShapeSync() {
        var metrics = getMetrics();
        var currentScroll = track.scrollLeft();
        var cornerRadius = getSpeakerCornerRadius();

        cards.each(function (index) {
          var cardEl = this;
          var imageEl = $(cardEl).find('.speaker-image img').get(0);
          var nameEl = $(cardEl).find('.speaker-name').get(0);
          if (!imageEl) return;

          var center = index * metrics.step + metrics.cardWidth / 2 - currentScroll;
          var t = clamp((center - metrics.leftCenter) / metrics.step, 0, 1);

          // Esquerda: 150 0 150 0 | Direita: 0 150 0 150
          var tl = Math.round(lerp(cornerRadius, 0, t));
          var tr = Math.round(lerp(0, cornerRadius, t));
          var br = Math.round(lerp(cornerRadius, 0, t));
          var bl = Math.round(lerp(0, cornerRadius, t));
          var radius = tl + 'px ' + tr + 'px ' + br + 'px ' + bl + 'px';

          cardEl.style.borderRadius = radius;
          imageEl.style.borderRadius = radius;

          if (nameEl) {
            var isRightSide = t >= 0.5;
            nameEl.classList.toggle('pos-left', !isRightSide);
            nameEl.classList.toggle('pos-right', isRightSide);

            // Card do nome: Esquerda = 0 0 150 0 | Direita = 0 0 0 150
            var nameBr = Math.round(lerp(cornerRadius, 0, t));
            var nameBl = Math.round(lerp(0, cornerRadius, t));
            nameEl.style.borderRadius = '0 0 ' + nameBr + 'px ' + nameBl + 'px';
          }
        });
      }

      function updateButtons() {
        var maxScroll = getMaxScroll();
        var current = track.scrollLeft();

        if (maxScroll <= 2) {
          prevBtn.addClass('hidden');
          nextBtn.addClass('hidden');
          return;
        }

        if (current <= 2) {
          prevBtn.addClass('hidden');
        } else {
          prevBtn.removeClass('hidden');
        }

        if (current >= maxScroll - 2) {
          nextBtn.addClass('hidden');
        } else {
          nextBtn.removeClass('hidden');
        }
      }

      function getNearestSnapPosition() {
        var step = getScrollAmount();
        if (!step) return 0;

        var target = Math.round(track.scrollLeft() / step) * step;
        return clamp(target, 0, getMaxScroll());
      }

      function snapToNearest() {
        var target = getNearestSnapPosition();
        var distance = Math.abs(target - track.scrollLeft());

        if (distance < 1) {
          updateButtons();
          applyShapeSync();
          return;
        }

        track.stop(true).animate(
          {
            scrollLeft: target
          },
          320,
          'swing',
          function () {
            updateButtons();
            applyShapeSync();
          }
        );
      }

      prevBtn.on('click', function () {
        track.animate(
          {
            scrollLeft: track.scrollLeft() - getScrollAmount()
          },
          400,
          'swing',
          function () {
            updateButtons();
            applyShapeSync();
          }
        );
      });

      nextBtn.on('click', function () {
        track.animate(
          {
            scrollLeft: track.scrollLeft() + getScrollAmount()
          },
          400,
          'swing',
          function () {
            updateButtons();
            applyShapeSync();
          }
        );
      });

      track.on('mousedown touchstart', function (event) {
        var point = event.type === 'touchstart' ? event.originalEvent.touches[0] : event;
        isDown = true;
        hasMoved = false;
        startX = point.pageX - track.offset().left;
        scrollLeft = track.scrollLeft();
        track.addClass('active-dragging');
      });

      track.on('mousemove touchmove', function (event) {
        if (!isDown) return;

        var point = event.type === 'touchmove' ? event.originalEvent.touches[0] : event;
        var x = point.pageX - track.offset().left;
        var walk = (x - startX) * 2;

        if (Math.abs(walk) > 5) {
          hasMoved = true;
          event.preventDefault();
          track.scrollLeft(scrollLeft - walk);
        }
      });

      track.on('mouseup touchend mouseleave', function () {
        if (!isDown) return;
        isDown = false;
        track.removeClass('active-dragging');
        snapToNearest();
      });

      track.on('scroll', function () {
        updateButtons();
        applyShapeSync();

        if (snapTimer) {
          clearTimeout(snapTimer);
        }

        snapTimer = setTimeout(function () {
          if (!isDown) {
            snapToNearest();
          }
        }, 140);
      });

      wrapper.find('.speaker-item').on('click', function (event) {
        if (hasMoved) {
          event.preventDefault();
          event.stopPropagation();
          hasMoved = false;
        }
      });

      $(window).on('resize', function () {
        updateButtons();
        applyShapeSync();
        snapToNearest();
      });

      setTimeout(function () {
        updateButtons();
        applyShapeSync();
      }, 120);
    });
  });
})(jQuery);
