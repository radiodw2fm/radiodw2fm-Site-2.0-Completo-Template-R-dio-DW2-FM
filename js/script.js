/**
 * Top 10 da Rádio - JavaScript do Frontend
 * Gerencia a troca de cards e funcionalidade do player de áudio
 */

jQuery(document).ready(function($) {
    var currentAudio = null;
    
    /**
     * Funcionalidade do Slider com Navegação Suave e Swipe para Mobile
     */
    var slider = $('.radio-top10-slider');
    var prevBtn = $('.radio-slider-prev');
    var nextBtn = $('.radio-slider-next');
    
    // Variáveis para swipe
    var startX = 0;
    var startY = 0;
    var scrollLeft = 0;
    var isDown = false;
    var hasMoved = false;
    
    // Calcular quanto rolar (largura do card + gap)
    function getScrollAmount() {
        var cardWidth = $('.radio-top10-card-small').outerWidth(true);
        return cardWidth;
    }
    
    // Verificar se pode rolar para esquerda ou direita
    function updateNavigationButtons() {
        var scrollLeftPos = slider.scrollLeft();
        var maxScroll = slider[0].scrollWidth - slider[0].clientWidth;
        
        if (scrollLeftPos <= 0) {
            prevBtn.addClass('hidden');
        } else {
            prevBtn.removeClass('hidden');
        }
        
        if (scrollLeftPos >= maxScroll - 5) { // -5 para margem de erro
            nextBtn.addClass('hidden');
        } else {
            nextBtn.removeClass('hidden');
        }
    }
    
    // Botão anterior
    prevBtn.on('click', function() {
        var scrollAmount = getScrollAmount();
        slider.animate({
            scrollLeft: slider.scrollLeft() - scrollAmount
        }, 400, 'swing', function() {
            updateNavigationButtons();
        });
    });
    
    // Botão próximo
    nextBtn.on('click', function() {
        var scrollAmount = getScrollAmount();
        slider.animate({
            scrollLeft: slider.scrollLeft() + scrollAmount
        }, 400, 'swing', function() {
            updateNavigationButtons();
        });
    });
    
    // ==========================================
    // FUNCIONALIDADE DE SWIPE PARA MOBILE/TOUCH
    // ==========================================
    
    // Mouse down / Touch start
    slider.on('mousedown touchstart', function(e) {
        isDown = true;
        hasMoved = false;
        slider.addClass('active-dragging');
        
        var touch = e.type === 'touchstart' ? e.originalEvent.touches[0] : e;
        startX = touch.pageX - slider.offset().left;
        startY = touch.pageY;
        scrollLeft = slider.scrollLeft();
    });
    
    // Mouse leave
    slider.on('mouseleave', function() {
        isDown = false;
        slider.removeClass('active-dragging');
    });
    
    // Mouse up / Touch end
    slider.on('mouseup touchend', function() {
        isDown = false;
        slider.removeClass('active-dragging');
    });
    
    // Mouse move / Touch move
    slider.on('mousemove touchmove', function(e) {
        if (!isDown) return;
        
        var touch = e.type === 'touchmove' ? e.originalEvent.touches[0] : e;
        var x = touch.pageX - slider.offset().left;
        var walk = (x - startX) * 2;
        
        // Se moveu mais de 5px, considera como drag
        if (Math.abs(walk) > 5) {
            e.preventDefault();
            hasMoved = true;
            slider.scrollLeft(scrollLeft - walk);
        }
    });
    
    // Atualizar botões ao carregar
    setTimeout(function() {
        updateNavigationButtons();
    }, 100);
    
    // Atualizar botões ao redimensionar janela
    $(window).on('resize', function() {
        updateNavigationButtons();
    });
    
    // Atualizar botões ao rolar manualmente (touch/swipe)
    slider.on('scroll', function() {
        updateNavigationButtons();
    });
    
    /**
     * Gerencia cliques nos cards do slider
     * Troca o card principal quando um card do slider é clicado
     */
    $('.radio-top10-card-small').on('click', function(e) {
        // Se estava arrastando, não considera como clique
        if (hasMoved) {
            hasMoved = false;
            return;
        }
        
        var songId = $(this).data('song-id');
        
        // Para qualquer áudio que esteja tocando
        if (currentAudio) {
            currentAudio.pause();
            currentAudio.currentTime = 0;
            $('.radio-play-btn').find('.play-icon').show();
            $('.radio-play-btn').find('.pause-icon').hide();
        }
        
        // Esconde todos os cards principais com efeito de fade
        $('.radio-top10-card-main').removeClass('active');
        
        // Mostra o card selecionado com efeito de fade
        $('.radio-top10-card-main[data-song-id="' + songId + '"]').addClass('active');
        
        // Rolagem suave até o topo do card principal
        $('html, body').animate({
            scrollTop: $('.radio-top10-main').offset().top - 20
        }, 300);
    });
    
    /**
     * Gerencia cliques no botão play/pause
     * Apenas um áudio pode tocar por vez
     */
    $(document).on('click', '.radio-play-btn', function(e) {
        e.stopPropagation(); // Previne que o clique do botão dispare o clique do card
        
        var btn = $(this);
        var audio = btn.siblings('.radio-audio-element')[0];
        
        // Se clicar no áudio que está tocando - pausar
        if (currentAudio === audio && !audio.paused) {
            audio.pause();
            btn.find('.play-icon').show();
            btn.find('.pause-icon').hide();
        } else {
            // Para qualquer áudio que esteja tocando primeiro
            if (currentAudio && !currentAudio.paused) {
                currentAudio.pause();
                currentAudio.currentTime = 0;
                $('.radio-play-btn').find('.play-icon').show();
                $('.radio-play-btn').find('.pause-icon').hide();
            }
            
            // Toca o novo áudio
            audio.play();
            btn.find('.play-icon').hide();
            btn.find('.pause-icon').show();
            currentAudio = audio;
        }
    });
    
    /**
     * Reseta o botão play quando o áudio termina naturalmente
     */
    $('.radio-audio-element').on('ended', function() {
        var btn = $(this).siblings('.radio-play-btn');
        btn.find('.play-icon').show();
        btn.find('.pause-icon').hide();
    });
    
    /**
     * Opcional: Adiciona navegação por teclado para acessibilidade
     */
    $('.radio-top10-card-small').on('keypress', function(e) {
        if (e.which === 13 || e.which === 32) { // Tecla Enter ou Espaço
            e.preventDefault();
            $(this).click();
        }
    });
    
    /**
     * Opcional: Torna os cards do slider focáveis para navegação por teclado
     */
    $('.radio-top10-card-small').attr('tabindex', '0');
});